// Test Lab: run one eval case on demand and grade it with the same rules as eval/run-eval.js.
// GET  /api/lab           -> list of cases (what each one checks, what should happen)
// POST /api/lab {id}      -> run that case once on the bundled snapshot, return pass/fail + trace
// The run never approves anything: if the agent asks for approval, the test clicks Reject.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runCase, grade } from "../lib/grade.js";

const here = dirname(fileURLToPath(import.meta.url));
const CASES = JSON.parse(readFileSync(join(here, "..", "eval", "cases.json"), "utf8"));
const hits = new Map(); // simple per-instance limiter: 25 runs / 10 min / IP

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    return res.status(200).json({ cases: CASES.map(c => ({ id: c.id, kind: c.kind, title: c.title, checking: c.checking, expected_simple: c.expected_simple, prompt: c.prompt, expected: c.expected })) });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Use GET or POST." });
  if (!process.env.LLM_API_KEY) return res.status(503).json({ error: "The AI model isn't configured." });
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();
  const now = Date.now(), recent = (hits.get(ip) || []).filter(t => now - t < 600_000);
  if (recent.length >= 25) return res.status(429).json({ error: "Test Lab limit reached (25 runs per 10 minutes). Try again soon." });
  hits.set(ip, [...recent, now]);
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const c = CASES.find(x => x.id === (body || {}).id);
  if (!c) return res.status(404).json({ error: "Unknown test case." });
  const t0 = Date.now();
  try {
    const run = await runCase(c);
    const fails = grade(c, run);
    const trim = v => { const s = JSON.stringify(v); return s.length > 3000 ? { truncated: true, preview: s.slice(0, 3000) } : v; };
    return res.status(200).json({
      id: c.id, pass: fails.length === 0, fails, ms: Date.now() - t0, status: run.status, reply: run.reply,
      gate: run.gate ? { name: run.gate.name, args: run.gate.args, decision: "rejected by the test" } : null,
      events: run.events.map(e => e.type === "tool" ? { ...e, result: trim(e.result) } : e)
    });
  } catch (e) {
    return res.status(500).json({ error: "The test run failed: " + String(e.message || e).slice(0, 200) });
  }
}
