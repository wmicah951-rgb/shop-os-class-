// POST /api/chat
// body: { state?: string, message?: string, decision?: "approve" | "reject" }
// The browser holds only a signed, opaque state token. It cannot edit history or forge tool results.
import { runTurn, openState, sealState, LIMITS } from "../lib/agent.js";

// Cost cap per visitor (best effort, per server instance): every message is a paid model call.
const PER_VISITOR = { messages: 40, windowMs: 10 * 60_000 };
const seen = new Map();
function overLimit(req) {
  const ip = String((req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "local").split(",")[0].trim();
  const now = Date.now(), arr = (seen.get(ip) || []).filter(t => now - t < PER_VISITOR.windowMs);
  arr.push(now); seen.set(ip, arr);
  if (seen.size > 5000) for (const [k, v] of seen) if (!v.length || now - v[v.length - 1] > PER_VISITOR.windowMs) seen.delete(k);
  return arr.length > PER_VISITOR.messages;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    return res.status(200).json({ ok: true, limits: { ...LIMITS, perVisitorMessagesPer10Min: PER_VISITOR.messages }, model: process.env.LLM_MODEL || "deepseek-chat", configured: !!process.env.LLM_API_KEY });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};

  if (overLimit(req)) return res.status(429).json({ error: `You've sent a lot of messages in the last few minutes (limit ${PER_VISITOR.messages} per 10 minutes per visitor, to cap the demo's cost). Wait a few minutes and try again.` });

  let state;
  try { state = openState(body.state); }
  catch { return res.status(400).json({ error: "This chat session is invalid or expired. Start a new chat." }); }

  const input = body.decision === "approve" || body.decision === "reject"
    ? { decision: body.decision }
    : body.newJob && typeof body.newJob === "object"
      ? { newJob: { vehicle: body.newJob.vehicle, symptoms: body.newJob.symptoms } }
      : { userText: typeof body.message === "string" ? body.message : "" };

  const out = await runTurn(state, input);
  return res.status(200).json({
    state: sealState(out.state),
    status: out.status,
    reply: out.reply,
    events: out.events.map(e => e.type === "tool" ? { ...e, result: trim(e.result) } : e),
    pending: out.state.pending ? { name: out.state.pending.name, args: out.state.pending.args } : null,
    turns: out.state.turns,
    jobs: out.state.jobs || [],
    drafts: out.state.drafts || [],
    maxTurns: LIMITS.maxTurnsPerSession
  });
}

function trim(v) {
  const s = JSON.stringify(v);
  return s.length > 4000 ? { truncated: true, preview: s.slice(0, 4000) } : v;
}
