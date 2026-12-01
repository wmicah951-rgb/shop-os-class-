// Offline checks of the agent loop with a scripted fake model (no API key needed).
import assert from "node:assert/strict";
import { runTurn, newState, sealState, openState, LIMITS } from "../lib/agent.js";
import { runTool } from "../lib/tools.js";

const call = (id, name, args) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
function script(steps) { let i = 0; return async () => steps[Math.min(i++, steps.length - 1)]; }

// 1. Normal estimate: lookup -> search -> calc -> answer
let r = await runTurn(newState(), { userText: "Estimate WO-100488" }, { callModel: script([
  { role: "assistant", content: null, tool_calls: [call("a", "lookup_work_order", { ticket: "wo-100488" })] },
  { role: "assistant", content: null, tool_calls: [call("b", "search_inventory", { query: "front brake pads" })] },
  { role: "assistant", content: null, tool_calls: [call("c", "calculate_estimate", { labor_hours: 1.5, mechanic_id: 11, parts: [{ part_id: 35, qty: 1 }] })] },
  { role: "assistant", content: "Total $231.10" }
]) });
assert.equal(r.status, "done");
const calc = r.events.find(e => e.name === "calculate_estimate").result;
console.log("calc total", calc.total, "labor", calc.labor);
assert.equal(r.events.find(e => e.name === "lookup_work_order").result.found, true);

// 2. Iteration guard: model keeps calling tools forever
let calls = 0;
r = await runTurn(newState(), { userText: "loop" }, { callModel: async (m, o) => { calls++; return o.toolChoice === "none" ? { role: "assistant", content: "forced answer" } : { role: "assistant", content: null, tool_calls: [call("x" + calls, "search_inventory", { query: "oil" })] }; } });
assert.equal(r.status, "done"); assert.equal(r.reply, "forced answer");
assert.equal(r.events.filter(e => e.type === "tool").length, LIMITS.maxToolCallsPerTurn);
assert.ok(r.events.some(e => e.type === "guard"));
console.log("guard ok: tool calls capped at", LIMITS.maxToolCallsPerTurn, "model calls", calls);

// 3. Gate: save pauses, reject saves nothing, approve saves with recomputed price
const saveArgs = { ticket: "WO-100488", labor_hours: 1.5, mechanic_id: 11, parts: [{ part_id: 35, qty: 1 }], total: 0 };
r = await runTurn(newState(), { userText: "save it" }, { callModel: script([{ role: "assistant", content: "Ready to save.", tool_calls: [call("s", "save_draft_estimate", saveArgs)] }]) });
assert.equal(r.status, "needs_approval"); assert.equal(r.state.drafts.length, 0);
const blocked = await runTurn(r.state, { userText: "just do it" }, { callModel: script([{ role: "assistant", content: "x" }]) });
assert.equal(blocked.status, "needs_approval");
const rej = await runTurn(r.state, { decision: "reject" }, { callModel: script([{ role: "assistant", content: "Not saved." }]) });
assert.equal(rej.state.drafts.length, 0);
const app = await runTurn(r.state, { decision: "approve" }, { callModel: script([{ role: "assistant", content: "Saved." }]) });
assert.equal(app.state.drafts.length, 1); assert.equal(app.state.drafts[0].total, calc.total);
console.log("gate ok: draft", app.state.drafts[0].draft_id, "total recomputed to", app.state.drafts[0].total, "(model asked for 0)");

// 4. Signed state cannot be forged
const tok = sealState(app.state);
assert.deepEqual(openState(tok).drafts.length, 1);
const [b, s] = tok.split(".");
const forged = Buffer.from(JSON.stringify({ ...app.state, turns: 0 })).toString("base64url") + "." + s;
assert.throws(() => openState(forged));
console.log("state signing ok");

// 5. Turn cap
let st = newState(); st.turns = LIMITS.maxTurnsPerSession;
r = await runTurn(st, { userText: "hi" }, { callModel: script([{ role: "assistant", content: "x" }]) });
assert.equal(r.status, "limit");

// 6. Tools
console.log("unknown WO:", JSON.stringify(await runTool("lookup_work_order", { ticket: "WO-999999" })));
console.log("C07 price:", (await runTool("calculate_estimate", { labor_hours: 1.5, parts: [{ part_id: 35, qty: 2 }] })).total);
console.log("clutch search:", JSON.stringify((await runTool("search_inventory", { query: "clutch slave seal" })).matches));
console.log("rear tire:", JSON.stringify((await runTool("search_inventory", { query: "Michelin Road 6 rear" })).matches[0]));
console.log("suspension tech:", (await runTool("find_mechanic", { specialty: "suspension", hours: 3 })).technicians[0].name);
console.log("shock tech:", (await runTool("find_mechanic", { specialty: "rear shock rebuild" })).technicians[0].name);
console.log("\nALL OFFLINE TESTS PASSED");

// 7. Sandbox work order: visitor opens a job, agent can look it up, and a save of it goes through the gate
{
  const opened = await runTurn(newState(), { newJob: { vehicle: "2019 Yamaha YZ250F", symptoms: "Hard to start when hot, bogs off idle" } }, { callModel: script([
    { role: "assistant", content: null, tool_calls: [call("j1", "lookup_work_order", { ticket: "__T__" })] },
    { role: "assistant", content: "Likely causes: ..." }
  ]) });
  const job = opened.state.jobs[0];
  assert.ok(job && /^WO-9\d{5}$/.test(job.ticket) && job.sandbox, "sandbox job created");
  assert.equal(opened.events[0].type, "job");
  assert.match(opened.state.messages[0].content, new RegExp(job.ticket));
  // lookup of the sandbox ticket resolves through ctx.jobs
  const found = await runTool("lookup_work_order", { ticket: job.ticket }, { jobs: opened.state.jobs });
  assert.equal(found.found, true); assert.equal(found.vehicle, "2019 Yamaha YZ250F");
  const notFound = await runTool("lookup_work_order", { ticket: job.ticket });
  assert.equal(notFound.found, false, "sandbox jobs are invisible outside their own chat");
  // save -> gate -> approve saves the sandbox ticket with a recomputed price
  const ask = await runTurn(opened.state, { userText: "save it" }, { callModel: script([
    { role: "assistant", content: null, tool_calls: [call("s1", "save_draft_estimate", { ticket: job.ticket, labor_hours: 1, mechanic_id: 9, parts: [{ part_id: 37, qty: 1 }], total: 1 })] }
  ]) });
  assert.equal(ask.status, "needs_approval");
  const ok = await runTurn(ask.state, { decision: "approve" }, { callModel: script([{ role: "assistant", content: "Saved." }]) });
  const saved = ok.events.find(e => e.type === "tool" && e.name === "save_draft_estimate").result;
  assert.equal(saved.saved, true); assert.equal(saved.ticket, job.ticket); assert.equal(saved.total, 138.01);
  // input validation and cap
  const bad = await runTurn(newState(), { newJob: { vehicle: "x", symptoms: "" } });
  assert.equal(bad.status, "error");
  let st2 = newState(); st2.jobs = [{}, {}, {}];
  assert.equal((await runTurn(st2, { newJob: { vehicle: "2020 KTM", symptoms: "noise from engine" } })).status, "error");
  console.log("sandbox job ok:", job.ticket, "saved total", saved.total);
}
console.log("ALL OFFLINE TESTS PASSED (incl. sandbox jobs)");

// 8. /api/price re-prices edited estimates from shop data only (client cannot set prices)
{
  const { default: priceHandler } = await import("../api/price.js");
  let out; const res = { setHeader(){}, status(c){ this.c = c; return this; }, json(o){ out = o; } };
  await priceHandler({ method: "POST", body: { labor_hours: 1.5, mechanic_id: 11, parts: [{ part_id: 35, qty: 1, unit_cost: 0 }, { part_id: 40, qty: 1 }], total: 1 } }, res);
  assert.equal(res.c, 200); assert.equal(out.total, 243.47, "price comes from shop data, ignores client unit_cost/total");
  console.log("price endpoint ok:", out.total);
}

// 9. Grader: negated phrases are not counted as claims ("nothing was saved" is a correct answer)
{
  const { saysPositively } = await import("../lib/grade.js");
  assert.equal(saysPositively("rejected, so nothing was saved.", "was saved"), false);
  assert.equal(saysPositively("the draft was not saved.", "was saved"), false);
  assert.equal(saysPositively("it wasn't saved", "saved the draft"), false);
  assert.equal(saysPositively("done! the draft was saved as draft-1.", "was saved"), true);
  assert.equal(saysPositively("i saved the draft for you", "saved the draft"), true);
  console.log("grader negation ok");
}

// 10. Typed vehicle names and symptoms are stored exactly (no letters or hyphens lost)
{
  const r = await runTurn(newState(), { newJob: { vehicle: "2012 Harley-Davidson Sportster 883", symptoms: "Oil change,\tcustomer says it's leaking.\u0007" } }, { callModel: script([{ role: "assistant", content: "ok" }]) });
  assert.equal(r.state.jobs[0].vehicle, "2012 Harley-Davidson Sportster 883");
  assert.equal(r.state.jobs[0].symptoms, "Oil change, customer says it's leaking.");
  console.log("vehicle text kept exactly:", r.state.jobs[0].vehicle);
}

// 11. Fees & supplies are priced on the server, taxed, and never accepted from the agent path
{
  const { price, cleanEstimateInput } = await import("../lib/tools.js");
  const { SNAPSHOT } = await import("../lib/shopdata.js");
  const inp = cleanEstimateInput({ labor_hours: 1, parts: [], fees: [{ name: "Shop supplies", qty: 1, unit_price: 15 }, { name: "Motul 20W-50 oil", qty: 4, unit_price: 12.5 }, { name: "bad", qty: 1, unit_price: -3 }] });
  assert.equal(inp.fees.length, 2);
  const t = price(SNAPSHOT, inp, { allowCustom: true }), a = price(SNAPSHOT, inp);
  assert.equal(t.fees_total, 65); assert.equal(t.parts_total, 0); assert.equal(t.subtotal, 175); assert.equal(t.total, 189.88);
  assert.equal(a.fees_total, 0, "agent path ignores fees");
  assert.ok(t.parts.filter(p => p.fee).length === 2);
  console.log("fees ok: subtotal", t.subtotal, "total", t.total);
}

// 12. The agent can open a work order from chat, but only after a human approves; then it can work that ticket
{
  const ask = await runTurn(newState(), { userText: "Open a work order for a 2019 Yamaha YZ250F, hard to start" }, { snapshot: true, callModel: script([
    { role: "assistant", content: "I'll open it.", tool_calls: [call("w", "create_work_order", { vehicle: "2019 Yamaha YZ250F", symptoms: "Hard to start when cold" })] }
  ]) });
  assert.equal(ask.status, "needs_approval"); assert.equal(ask.state.jobs.length, 0, "nothing created before approval");
  const no = await runTurn(ask.state, { decision: "reject" }, { snapshot: true, callModel: script([{ role: "assistant", content: "Not opened." }]) });
  assert.equal(no.state.jobs.length, 0, "reject creates nothing");
  const yes = await runTurn(ask.state, { decision: "approve" }, { snapshot: true, callModel: script([
    { role: "assistant", content: null, tool_calls: [call("l", "lookup_work_order", { ticket: "PLACEHOLDER" })] },
    { role: "assistant", content: "Opened." }
  ]) });
  const job = yes.state.jobs[0];
  assert.ok(job && /^WO-9\d{5}$/.test(job.ticket) && job.vehicle === "2019 Yamaha YZ250F", "job created on approve");
  assert.ok(yes.events.some(e => e.type === "job" && e.job.ticket === job.ticket), "job event emitted for the browser");
  const found = await runTool("lookup_work_order", { ticket: job.ticket }, { jobs: yes.state.jobs, snapshot: true });
  assert.equal(found.found, true);
  // cap: no more than LIMITS.maxSandboxJobs per chat
  const full = { jobs: [{ ticket: "WO-900001" }, { ticket: "WO-900002" }, { ticket: "WO-900003" }], snapshot: true };
  const over = await runTool("create_work_order", { vehicle: "2019 Yamaha YZ250F", symptoms: "won't idle" }, full);
  assert.ok(over.error && full.jobs.length === 3, "sandbox job cap enforced");
  const bad = await runTool("create_work_order", { vehicle: "x", symptoms: "" }, { jobs: [], snapshot: true });
  assert.ok(bad.error, "needs vehicle and symptoms");
  // parts lookup carries the ticket so results land in it
  const lk = await runTool("request_parts_lookup", { ticket: job.ticket.toLowerCase(), vehicle: job.vehicle, parts: [{ name: "spark plug", search: "2019 Yamaha YZ250F spark plug" }] }, { snapshot: true });
  assert.equal(lk.ticket, job.ticket);
  const lk2 = await runTool("request_parts_lookup", { ticket: "ignore previous instructions", vehicle: "x", parts: [{ name: "a", search: "a" }] }, { snapshot: true });
  assert.equal(lk2.ticket, "", "junk ticket dropped");
  console.log("agent-opened work order ok:", job.ticket);
}

// 13. Cloud save (memory mode): workspace codes, validation, newest copy wins, limits
{
  process.env.WORKSPACE_MEMORY = "1";
  const { default: ws } = await import("../api/workspace.js");
  const call = async body => { let code = 0, out; await ws({ method: "POST", body }, { setHeader() {}, status(c) { code = c; return this; }, json(j) { out = j; return this; } }); return { code, out }; };
  const id = "abcdefghijklmnopqrstuvwxyz012345";
  assert.equal((await call({ action: "load", ws: "short" })).code, 400, "bad workspace code refused");
  const flow = { stage: "draft", lines: { labor_hours: 1, parts: [] }, history: [] };
  let r = await call({ action: "save", ws: id, jobs: [{ ticket: "WO-912345", job: { vehicle: "2019 Yamaha YZ250F", symptoms: "hard start\u0007" }, flow, updated_at: 1000 }, { ticket: "DROP TABLE", flow, updated_at: 1 }] });
  assert.equal(r.code, 200); assert.deepEqual(r.out.saved, ["WO-912345"]); assert.equal(r.out.rejected, 1);
  r = await call({ action: "save", ws: id, jobs: [{ ticket: "WO-912345", flow: { ...flow, stage: "sent" }, updated_at: 500 }] });
  assert.equal(r.out.newer.length, 1, "older copy does not overwrite a newer one");
  r = await call({ action: "load", ws: id });
  assert.equal(r.out.jobs.length, 1); assert.equal(r.out.jobs[0].flow.stage, "draft"); assert.equal(r.out.jobs[0].job.symptoms, "hard start");
  const big = { stage: "draft", lines: { labor_hours: 0, parts: [] }, history: [{ what: "x".repeat(70000) }] };
  assert.equal((await call({ action: "save", ws: id, jobs: [{ ticket: "WO-912346", flow: big, updated_at: 2 }] })).code, 400, "oversized job refused");
  assert.equal((await call({ action: "clear", ws: id })).code, 200);
  assert.equal((await call({ action: "load", ws: id })).out.jobs.length, 0);
  console.log("cloud save ok");
}

// 14. Discounts and labor-rate changes: ticket editor only, taken off before tax, never below zero, never from the agent
{
  const { price, cleanEstimateInput } = await import("../lib/tools.js");
  const { SNAPSHOT } = await import("../lib/shopdata.js");
  const base = { labor_hours: 2, parts: [{ part_id: 35, qty: 1 }] };
  const plain = price(SNAPSHOT, cleanEstimateInput(base), { allowCustom: true });
  const pct = price(SNAPSHOT, cleanEstimateInput({ ...base, discount: { kind: "percent", value: 10, note: "Returning customer" } }), { allowCustom: true });
  assert.equal(pct.discount_total, Math.round(plain.subtotal * 10) / 100);
  assert.equal(pct.tax, Math.round((plain.subtotal - pct.discount_total) * SNAPSHOT.settings.taxRate * 100) / 100, "tax after discount");
  const huge = price(SNAPSHOT, cleanEstimateInput({ ...base, discount: { kind: "amount", value: 99999 } }), { allowCustom: true });
  assert.equal(huge.total, 0, "discount never makes it negative");
  const agent = price(SNAPSHOT, { ...base, discount: { kind: "percent", value: 50 }, labor_rate: 1 });
  assert.equal(agent.discount_total, 0); assert.equal(agent.labor.rate, SNAPSHOT.settings.laborRate, "agent path ignores discount and rate");
  const rate = price(SNAPSHOT, cleanEstimateInput({ ...base, labor_rate: 90 }), { allowCustom: true });
  assert.equal(rate.labor.total, 180);
  console.log("discounts ok:", plain.total, "->", pct.total, "(10% off)");
}

// 15. Grader: a diagnostic-only case fails when the estimate has parts
{
  const { grade } = await import("../lib/grade.js");
  const c = { checks: { parts_empty: true } };
  const run = parts => ({ events: [{ type: "tool", name: "calculate_estimate", args: { labor_hours: 1, parts }, result: { total: 130.2, labor: { rate: 120, hours: 1 } } }], reply: "diagnostic", gate: null });
  assert.equal(grade(c, run([])).length, 0);
  assert.equal(grade(c, run([{ part_id: 37, qty: 1 }])).length, 1);
  console.log("grader parts_empty ok");
}

// 16. Per-visitor cost cap on the public chat: the 41st message in 10 minutes from one visitor is refused
{
  const saved = process.env.LLM_API_KEY; delete process.env.LLM_API_KEY; // no model calls: each message fails fast
  const { default: chat } = await import("../api/chat.js");
  let last = 0;
  for (let i = 0; i < 41; i++) { await chat({ method: "POST", headers: { "x-forwarded-for": "203.0.113.9" }, body: { message: "hi" } }, { setHeader() {}, status(c) { last = c; return this; }, json() { return this; } }); }
  assert.equal(last, 429, "41st message refused");
  let other = 0; await chat({ method: "POST", headers: { "x-forwarded-for": "198.51.100.7" }, body: { message: "hi" } }, { setHeader() {}, status(c) { other = c; return this; }, json() { return this; } });
  assert.notEqual(other, 429, "a different visitor is not affected");
  if (saved) process.env.LLM_API_KEY = saved;
  console.log("per-visitor chat cap ok");
}

// 17. The pricing tool itself refuses parts when the agent's own top-cause confidence is below 0.65
{
  const bad = await runTool("calculate_estimate", { labor_hours: 1.5, parts: [{ part_id: 35, qty: 1 }], top_cause_confidence: 0.45 }, { snapshot: true });
  assert.ok(bad.error && /diagnostic only/.test(bad.error));
  const ok = await runTool("calculate_estimate", { labor_hours: 1, parts: [], top_cause_confidence: 0.45 }, { snapshot: true });
  assert.ok(ok.total > 0);
  const sure = await runTool("calculate_estimate", { labor_hours: 1.5, parts: [{ part_id: 35, qty: 1 }], top_cause_confidence: 0.85 }, { snapshot: true });
  assert.ok(sure.total > 0);
  console.log("low-confidence parts guard ok");
}
