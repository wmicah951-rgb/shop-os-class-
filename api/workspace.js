// POST /api/workspace · cloud save for the demo (demo tables only).
// body: { action: "load" | "save" | "clear", ws: "<private workspace code>", jobs?: [{ ticket, job, flow, updated_at }] }
// The workspace code is sent in the body (never in the URL) and works like a password for that workspace.
import { LIMITS, WS_RE, cleanJob, loadWorkspace, saveJobs, clearWorkspace, storage } from "../lib/workspace.js";

const hits = new Map(); // best-effort per-instance rate limit
function limited(key) {
  const now = Date.now(), arr = (hits.get(key) || []).filter(t => now - t < 60_000);
  arr.push(now); hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > 60_000) hits.delete(k);
  return arr.length > LIMITS.savesPerMinute;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") return res.status(200).json({ ok: true, storage: await storage().catch(() => "unavailable"), limits: LIMITS });
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  const ws = String(body.ws || "");
  if (!WS_RE.test(ws)) return res.status(400).json({ error: "Missing or invalid workspace code." });
  if (limited(ws)) return res.status(429).json({ error: "Saving too often. Try again in a minute." });
  try {
    if (body.action === "load") return res.status(200).json({ ok: true, storage: await storage(), jobs: await loadWorkspace(ws) });
    if (body.action === "clear") { await clearWorkspace(ws); return res.status(200).json({ ok: true }); }
    if (body.action === "save") {
      const raw = Array.isArray(body.jobs) ? body.jobs.slice(0, LIMITS.jobsPerSave) : [];
      const jobs = raw.map(cleanJob).filter(Boolean);
      if (!jobs.length) return res.status(400).json({ error: "Nothing valid to save." });
      const out = await saveJobs(ws, jobs);
      return res.status(200).json({ ok: true, storage: await storage(), ...out, rejected: raw.length - jobs.length });
    }
    return res.status(400).json({ error: "Unknown action." });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.status ? e.message : "Couldn't reach the database. Your work is still saved in this browser." });
  }
}
