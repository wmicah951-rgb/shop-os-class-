// SMS gate tests: phone parsing, Twilio signature (checked against Twilio's official library),
// the send endpoint's protections, the inbound YES/NO webhook, and server-side pricing of texted estimates.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { normalizePhone, twilioSignature, hashPhone, buildEstimateText } from "../lib/sms.js";
import { price, cleanEstimateInput } from "../lib/tools.js";
import { SNAPSHOT } from "../lib/shopdata.js";

const TWILIO_LIB = process.env.TWILIO_LIB; // optional path to an installed `twilio` package for cross-checking

// 1. phone numbers
assert.equal(normalizePhone("(555) 123-4567"), "+15551234567");
assert.equal(normalizePhone("1 555 123 4567"), "+15551234567");
assert.equal(normalizePhone("+44 7700 900123"), "+447700900123");
assert.equal(normalizePhone("12345"), null);
assert.equal(normalizePhone(""), null);
console.log("phone parsing ok");

// 2. signature matches Twilio's official validator
const url = "https://shop-os-class.vercel.app/api/sms-inbound";
const params = { From: "+15551234567", To: "+15557654321", Body: "YES", MessageSid: "SM123", AccountSid: "AC123" };
const sig = twilioSignature("test-auth-token", url, params);
if (TWILIO_LIB) {
  const twilio = createRequire(TWILIO_LIB + "/")("twilio");
  assert.equal(twilio.validateRequest("test-auth-token", sig, url, params), true, "official twilio.validateRequest accepts our signature");
  assert.equal(twilio.validateRequest("test-auth-token", sig, url, { ...params, Body: "NO" }), false);
  console.log("signature verified against official twilio library");
} else console.log("signature computed (set TWILIO_LIB to cross-check with the official library)");

// 3. pricing: agent path ignores web lines; ticket path includes them; totals come from the server
const input = cleanEstimateInput({ labor_hours: 1, parts: [{ part_id: 35, qty: 1 }], custom: [{ name: "EBC FA380HH R6 front pads", qty: 2, unit_price: 52.99, url: "https://www.revzilla.com/x", store: "RevZilla" }, { name: "bad", unit_price: -5 }, { name: "x", qty: 1, unit_price: 9, url: "javascript:alert(1)" }], total: 1 });
assert.equal(input.custom.length, 2, "negative price dropped");
assert.equal(input.custom[1].url, "", "non-https link stripped");
const agentView = price(SNAPSHOT, input);
const ticketView = price(SNAPSHOT, input, { allowCustom: true });
assert.equal(agentView.parts.some(p => p.custom), false, "agent pricing never accepts web prices");
assert.equal(ticketView.parts.filter(p => p.custom).length, 2);
assert.equal(ticketView.parts_total, 162.98);
console.log("pricing ok: ticket total", ticketView.total, "| agent total", agentView.total);

// 4. send endpoint protections (Twilio call mocked)
const { default: smsApi } = await import("../api/sms.js");
const call = async (body, env = {}) => {
  const keep = { ...process.env }; Object.assign(process.env, env);
  let out = {}; const res = { setHeader() {}, status(c) { out.code = c; return this; }, json(o) { out.body = o; return this; } };
  await smsApi({ method: "POST", body, headers: { "x-forwarded-for": "10.0.0." + Math.floor(Math.random() * 200) }, url: "/api/sms" }, res);
  process.env = keep; return out;
};
const CFG = { TWILIO_ACCOUNT_SID: "AC_test", TWILIO_AUTH_TOKEN: "tok", TWILIO_FROM: "+15550000000", DEMO_SMS_PASSCODE: "garage42" };
for (const k of Object.keys(CFG)) delete process.env[k];
let sent = null;
globalThis.fetch = async (u, opts) => { sent = { u, body: String(opts.body) }; return { ok: true, json: async () => ({ sid: "SMfake", status: "queued" }) }; };
const est = { ticket: "WO-100488", vehicle: "2020 Can-Am Outlander 650", phone: "555-123-4567", lines: { labor_hours: 1.5, mechanic_id: 11, parts: [{ part_id: 35, qty: 1 }, { part_id: 40, qty: 1 }] }, total: 0.01 };
assert.equal((await call(est)).code, 503, "not configured -> preview only");
assert.equal((await call({ ...est, passcode: "wrong" }, CFG)).code, 403, "wrong passcode refused");
assert.equal((await call({ ...est, passcode: "garage42", phone: "123" }, CFG)).code, 400, "bad phone refused");
const ok = await call({ ...est, passcode: "garage42" }, CFG);
assert.equal(ok.code, 200, JSON.stringify(ok.body));
assert.equal(ok.body.total, 243.47, "texted total is the server's price, not the browser's");
assert.match(sent.body, /To=%2B15551234567/);
assert.match(decodeURIComponent(sent.body.replace(/\+/g, " ")), /TOTAL \$243\.47/);
assert.match(ok.body.text, /Reply YES to approve or NO to decline/);
console.log("send ok:\n" + ok.body.text.split("\n").map(l => "    " + l).join("\n"));

// 5. inbound webhook: forged request refused, real YES approves, status endpoint reports it
const { default: inbound } = await import("../api/sms-inbound.js");
const hit = async (p, signature, env = CFG) => {
  const keep = { ...process.env }; Object.assign(process.env, env);
  let out = {}; const res = { setHeader() {}, status(c) { out.code = c; return this; }, send(t) { out.text = t; return this; } };
  await inbound({ method: "POST", url: "/api/sms-inbound", headers: { host: "shop-os-class.vercel.app", "x-forwarded-proto": "https", "x-twilio-signature": signature }, body: p }, res);
  process.env = keep; return out;
};
const inUrl = "https://shop-os-class.vercel.app/api/sms-inbound";
const yes = { From: "+15551234567", Body: "Yes please" };
assert.equal((await hit(yes, "forged==")).code, 403, "forged webhook refused");
const r1 = await hit(yes, twilioSignature("tok", inUrl, yes));
assert.equal(r1.code, 200); assert.match(r1.text, /approved/);
const keep = { ...process.env }; Object.assign(process.env, CFG);
let st = {}; await smsApi({ method: "GET", url: "/api/sms?id=" + ok.body.id, headers: {} }, { setHeader() {}, status(c) { st.code = c; return this; }, json(o) { st.body = o; return this; } });
process.env = keep;
assert.equal(st.body.status, "approved", "status endpoint shows the approval");
const r2 = await hit(yes, twilioSignature("tok", inUrl, yes));
assert.match(r2.text, /couldn(?:'|&apos;)t find an estimate/, "a second YES doesn't re-approve anything");
const maybe = { From: "+15551234567", Body: "maybe tomorrow" };
assert.match((await hit(maybe, twilioSignature("tok", inUrl, maybe))).text, /Reply YES/);
console.log("inbound ok: forged refused, YES approved once, unclear reply gets help text");
console.log("ALL SMS TESTS PASSED");
