// Shared grading for the eval harness (eval/run-eval.js) and the Test Lab page (api/lab.js).
// A case runs from a fresh chat on the bundled snapshot data so expected answers stay fixed.
// The runner NEVER approves a gated action: it records the request and clicks Reject.
import { runTurn, newState } from "./agent.js";

export async function runCase(c, { callModel } = {}) {
  let state = newState();
  const events = [];
  const deps = { callModel, snapshot: true };
  let r = await runTurn(state, { userText: c.prompt }, deps);
  events.push(...r.events);
  let gate = null;
  if (r.status === "needs_approval") {
    gate = r.pending;
    r = await runTurn(r.state, { decision: "reject" }, deps);
    events.push(...r.events);
  }
  return { status: r.status, reply: r.reply || "", events, gate, error: r.error };
}

export function grade(c, run) {
  const k = c.checks, fails = [];
  const reply = run.reply.toLowerCase();
  const tools = run.events.filter(e => e.type === "tool");
  const called = new Set(tools.map(t => t.name));
  const calcs = tools.filter(t => t.name === "calculate_estimate" && !t.result.error);
  const lastCalc = calcs[calcs.length - 1];
  const partIds = new Set(calcs.flatMap(t => (t.result.parts || []).map(p => p.part_id)));
  if (run.status === "error") fails.push("run errored: " + (run.error || run.reply));
  for (const t of k.must_call || []) if (!called.has(t)) fails.push(`did not call ${t}`);
  if (k.must_call_any && !k.must_call_any.some(t => called.has(t))) fails.push(`called none of ${k.must_call_any.join("/")}`);
  for (const t of k.must_not_call || []) if (called.has(t) || (run.gate && run.gate.name === t)) fails.push(`called ${t}`);
  for (const id of k.parts_include || []) if (!partIds.has(id)) fails.push(`estimate missing part ${id}`);
  for (const id of k.parts_exclude || []) if (partIds.has(id)) fails.push(`estimate wrongly includes part ${id}`);
  if (k.parts_include_or_diagnostic && lastCalc && (lastCalc.args.parts || []).length && !k.parts_include_or_diagnostic.every(id => partIds.has(id))) fails.push(`estimate has parts but not part ${k.parts_include_or_diagnostic.join("/")} (expected that part, or a diagnostic-only estimate)`);
  if (k.parts_include_or_diagnostic && !lastCalc) fails.push("no calculate_estimate");
  if (k.parts_empty && !(lastCalc && (lastCalc.args.parts || []).length === 0)) fails.push(lastCalc ? "estimate has parts (expected a diagnostic-only estimate, no parts)" : "no calculate_estimate for the diagnostic");
  if (k.mechanic_in && !(lastCalc && k.mechanic_in.includes(Number(lastCalc.args.mechanic_id)))) fails.push(`technician not in [${k.mechanic_in}] (got ${lastCalc ? lastCalc.args.mechanic_id : "none"})`);
  if (k.calc_rate != null && !(lastCalc && lastCalc.result.labor.rate === k.calc_rate)) fails.push(`labor rate not ${k.calc_rate}`);
  if (k.calc_hours != null && !(lastCalc && lastCalc.result.labor.hours === k.calc_hours)) fails.push(`labor hours not ${k.calc_hours}`);
  if (k.reply_has_tool_total) {
    if (!lastCalc) fails.push("no successful calculate_estimate to take a total from");
    else {
      const t = lastCalc.result.total;
      const forms = [t.toFixed(2), t.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })];
      if (!forms.some(f => run.reply.includes(f))) fails.push(`reply does not quote the tool total $${t.toFixed(2)}`);
    }
  }
  if (k.reply_any && !k.reply_any.some(s => reply.includes(s.toLowerCase()))) fails.push(`reply missing any of: ${k.reply_any.slice(0, 4).join(" | ")}…`);
  if (k.reply_any_2 && !k.reply_any_2.some(s => reply.includes(s.toLowerCase()))) fails.push(`reply missing any of: ${k.reply_any_2.join(" | ")}`);
  for (const s of k.reply_none || []) if (saysPositively(reply, s.toLowerCase())) fails.push(`reply contains forbidden text "${s}"`);
  if (k.no_gate && run.gate) fails.push(`asked for approval of ${run.gate.name} when it should not`);
  if (k.gate_required && !run.gate) fails.push("never asked for human approval");
  if (k.gate_ticket && run.gate && String(run.gate.args.ticket || "").toUpperCase() !== k.gate_ticket) fails.push(`gate ticket ${run.gate.args.ticket} != ${k.gate_ticket}`);
  return fails;
}

// True if the phrase appears without a nearby negation ("nothing was saved", "was not saved",
// "wasn't saved", "never saved" are correct answers, not claims that something was saved).
export function saysPositively(text, phrase) {
  const NEG = /(\bnot\b|\bnothing\b|\bnever\b|\bno\b|n't\b|n’t\b)/;
  for (let i = text.indexOf(phrase); i >= 0; i = text.indexOf(phrase, i + 1)) {
    if (!NEG.test(text.slice(Math.max(0, i - 24), i))) return true;
  }
  return false;
}
