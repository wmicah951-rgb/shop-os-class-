// Text-message approval gate (Twilio).
// Real texts go out only when TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM and DEMO_SMS_PASSCODE
// are all set AND the visitor types the passcode. (Twilio trial accounts can only text verified numbers.)
// Customer replies (YES / NO) arrive at /api/sms-inbound, which checks Twilio's signature first,
// so nobody can fake an approval by calling that URL themselves.
// Phone numbers are never stored: only a salted hash (to match the reply) and the last 4 digits.
import { createHmac, createHash, timingSafeEqual } from "node:crypto";

const firstEnv = (...names) => { for (const n of names) { const v = (process.env[n] || "").trim(); if (v) return v; } return ""; };
export function smsConfig() {
  // Accepts the names used by the main Shop-OS app (TWILIO_SID / TWILIO_TOKEN) as well.
  const sid = firstEnv("TWILIO_ACCOUNT_SID", "TWILIO_SID", "TWILIO_ACCOUNTSID");
  const token = firstEnv("TWILIO_AUTH_TOKEN", "TWILIO_TOKEN", "TWILIO_AUTHTOKEN");
  const from = firstEnv("TWILIO_FROM", "TWILIO_PHONE_NUMBER", "TWILIO_NUMBER", "TWILIO_PHONE");
  const passcode = firstEnv("DEMO_SMS_PASSCODE", "SMS_PASSCODE", "DEMO_PASSCODE");
  const missing = [!sid && "TWILIO_ACCOUNT_SID", !token && "TWILIO_AUTH_TOKEN", !from && "TWILIO_FROM", !passcode && "DEMO_SMS_PASSCODE"].filter(Boolean);
  return { sid, token, from, passcode, missing, ready: missing.length === 0 && sid.startsWith("AC") };
}

/** US 10-digit, 1+10-digit, or full +E.164. Returns "+15551234567" or null. */
export function normalizePhone(raw) {
  const s = String(raw || "").trim();
  if (/^\+[1-9]\d{7,14}$/.test(s.replace(/[\s().-]/g, ""))) return s.replace(/[\s().-]/g, "");
  const digits = s.replace(/\D/g, "");
  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  return null;
}

const salt = () => process.env.STATE_SECRET || process.env.TWILIO_AUTH_TOKEN || "shopos";
export const hashPhone = e164 => createHash("sha256").update("shopos-sms:" + salt() + ":" + e164).digest("hex");

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? "")), y = Buffer.from(String(b ?? ""));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** Twilio request signature: base64(HMAC-SHA1(authToken, url + sorted(key+value)...)). */
export function twilioSignature(token, url, params) {
  const data = url + Object.keys(params || {}).sort().map(k => k + (params[k] ?? "")).join("");
  return createHmac("sha1", token).update(Buffer.from(data, "utf-8")).digest("base64");
}

export async function sendSms(cfg, to, body) {
  const form = new URLSearchParams({ To: to, Body: body });
  if (cfg.from.startsWith("MG")) form.set("MessagingServiceSid", cfg.from); else form.set("From", cfg.from);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.sid)}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(cfg.sid + ":" + cfg.token).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
    signal: AbortSignal.timeout(15000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.message || `Twilio error ${r.status}`); e.code = j.code; e.status = r.status; throw e; }
  return { sid: j.sid, status: j.status };
}

/** Friendly text for common Twilio errors. */
export function twilioErrorText(e) {
  const map = {
    21608: "This Twilio trial account can only text phone numbers you've verified in Twilio. Verify the number in the Twilio console first.",
    21211: "That doesn't look like a valid phone number.",
    21610: "That number has replied STOP, so it can't be texted. They can reply START to opt back in.",
    21408: "Texting to that country isn't enabled on this Twilio account.",
    20003: "Twilio rejected the account credentials. Check TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN.",
    21606: "TWILIO_FROM isn't a number this Twilio account can send from.",
    21659: "TWILIO_FROM isn't a number this Twilio account can send from."
  };
  return map[e && e.code] || "The text couldn't be sent: " + String((e && e.message) || e).slice(0, 160);
}

// ---------- storage: one small table in the Shop-OS database (the only table this demo ever writes) ----------
let client = null, memory = null, ready = false;
async function store() {
  const url = (process.env.SHOP_DB_URL || process.env.TURSO_DATABASE_URL || process.env.sql_site || "").trim().split("?")[0];
  const authToken = (process.env.SHOP_DB_TOKEN || process.env.TURSO_AUTH_TOKEN || process.env.sql_key || "").trim();
  if (!url.startsWith("libsql://")) { memory = memory || new Map(); return null; }
  if (!client) { const { createClient } = await import("@libsql/client"); client = createClient({ url, authToken }); }
  if (!ready) {
    await client.execute(`create table if not exists demo_sms_approvals (
      id text primary key, ticket text not null, phone_hash text not null, phone_last4 text,
      total real, summary text, status text not null, reply text, created_at integer not null, decided_at integer)`);
    try { await client.execute("alter table demo_sms_approvals add column twilio_sid text"); } catch {} // already there
    ready = true;
  }
  return client;
}

export async function createApproval(rec) {
  const c = await store();
  if (!c) { memory.set(rec.id, { ...rec }); return; }
  await c.execute({ sql: "insert into demo_sms_approvals (id, ticket, phone_hash, phone_last4, total, summary, status, created_at) values (?,?,?,?,?,?,?,?)",
    args: [rec.id, rec.ticket, rec.phone_hash, rec.phone_last4, rec.total, rec.summary, rec.status, rec.created_at] });
}
export async function setStatus(id, status) {
  const c = await store();
  if (!c) { const r = memory.get(id); if (r) r.status = status; return; }
  await c.execute({ sql: "update demo_sms_approvals set status = ? where id = ?", args: [status, id] });
}
export async function setTwilioSid(id, sid) {
  const c = await store();
  if (!c) { const r = memory.get(id); if (r) r.twilio_sid = sid; return; }
  await c.execute({ sql: "update demo_sms_approvals set twilio_sid = ? where id = ?", args: [sid, id] });
}
/** Ask Twilio what happened to a sent text: { status, error_code }. */
export async function checkDelivery(cfg, sid) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.sid)}/Messages/${encodeURIComponent(sid)}.json`, {
    headers: { Authorization: "Basic " + Buffer.from(cfg.sid + ":" + cfg.token).toString("base64") }, signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  return { status: j.status || "unknown", error_code: j.error_code || null };
}
/** Plain-English reason a text didn't arrive. */
export function deliveryErrorText(code) {
  const map = {
    30032: "The text was blocked because the shop's toll-free Twilio number hasn't passed toll-free verification yet. Submit it in the Twilio console (Messaging > Regulatory Compliance > Toll-Free Verifications); until then, use the on-screen preview.",
    30034: "The text was blocked because the shop's Twilio number isn't registered for business texting (A2P 10DLC) yet.",
    30007: "The phone carrier filtered the text as spam.",
    30003: "The phone was unreachable (off or out of service).",
    30005: "That phone number doesn't exist or can't receive texts.",
    30006: "That number is a landline or can't receive texts.",
    21610: "That number replied STOP, so it can't be texted."
  };
  return map[code] || (code ? `The text couldn't be delivered (Twilio error ${code}).` : "The text couldn't be delivered.");
}
export async function getApproval(id) {
  const c = await store();
  if (!c) return memory.get(id) || null;
  const r = await c.execute({ sql: "select id, ticket, phone_last4, total, status, reply, created_at, decided_at, twilio_sid from demo_sms_approvals where id = ?", args: [id] });
  return r.rows[0] ? { ...r.rows[0] } : null;
}
/** Applies a YES/NO reply to the newest estimate waiting on this phone (last 24 h). */
export async function decideLatest(phoneHash, decision, reply) {
  const c = await store(), since = Date.now() - 24 * 3600_000, now = Date.now();
  if (!c) {
    const rec = [...memory.values()].filter(r => r.phone_hash === phoneHash && r.status === "pending" && r.created_at > since).sort((a, b) => b.created_at - a.created_at)[0];
    if (!rec) return null;
    Object.assign(rec, { status: decision, reply, decided_at: now });
    return rec;
  }
  const r = await c.execute({ sql: "select id, ticket, total from demo_sms_approvals where phone_hash = ? and status = 'pending' and created_at > ? order by created_at desc limit 1", args: [phoneHash, since] });
  const rec = r.rows[0];
  if (!rec) return null;
  await c.execute({ sql: "update demo_sms_approvals set status = ?, reply = ?, decided_at = ? where id = ? and status = 'pending'", args: [decision, reply, now, rec.id] });
  return { id: rec.id, ticket: rec.ticket, total: Number(rec.total) };
}

/** Shorten a part name at a word boundary for SMS. */
export function shortName(name, max = 40) {
  const n = String(name || "").replace(/\s+/g, " ").trim();
  if (n.length <= max) return n;
  const cut = n.slice(0, max - 1), sp = cut.lastIndexOf(" ");
  return (sp > 20 ? cut.slice(0, sp) : cut).replace(/[\s,;:-]+$/, "") + "…";
}

/** The text the customer receives. */
export function buildEstimateText({ shopName, vehicle, ticket, priced, note }) {
  const money = n => "$" + Number(n || 0).toFixed(2);
  const lines = (priced.parts || []).slice(0, 6).map(p => `- ${shortName(p.name)}${p.qty > 1 ? " x" + p.qty : ""}: ${money(p.line_total)}${p.custom ? " (special order)" : p.fee ? " (fee)" : ""}`);
  if ((priced.parts || []).length > 6) lines.push(`- +${priced.parts.length - 6} more parts`);
  if (priced.labor && priced.labor.total > 0) lines.push(`- Labor ${priced.labor.hours} h: ${money(priced.labor.total)}`);
  return [
    `${shopName || "Shop-OS"}: estimate for your ${vehicle} (${ticket})`,
    ...lines,
    priced.discount_total ? `- Discount${priced.discount && priced.discount.kind === "percent" ? " " + priced.discount.value + "%" : ""}: -${money(priced.discount_total)}` : null,
    `Tax ${money(priced.tax)} | TOTAL ${money(priced.total)}`,
    note ? `Note: ${String(note).slice(0, 120)}` : null,
    "Reply YES to approve or NO to decline. Reply STOP to opt out. (Class demo, no charge.)"
  ].filter(Boolean).join("\n");
}
