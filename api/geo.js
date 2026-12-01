// POST /api/geo · { origin: "ZIP or shop address", places: ["232 Main St", ...] } -> miles + drive minutes per place.
import { geocodeOrigin, geocodeNear, trip } from "../lib/geo.js";
const hits = new Map();
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } } body = body || {};
  const ip = String(req.headers && (req.headers["x-forwarded-for"] || "")).split(",")[0] || "local", now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60_000); arr.push(now); hits.set(ip, arr);
  if (arr.length > 20) return res.status(429).json({ error: "Too many distance lookups. Try again in a minute." });
  const places = (Array.isArray(body.places) ? body.places : []).map(p => String(p || "").trim()).filter(p => p.length >= 4).slice(0, 6);
  try {
    const origin = await geocodeOrigin(body.origin);
    if (!origin) return res.status(200).json({ ok: false, error: "Couldn't find the shop location. Check the ZIP or address in Settings.", places: [] });
    const out = [];
    for (const p of places) { const g = await geocodeNear(p, origin).catch(() => null); out.push(g ? { place: p, found: true, label: g.label, ...trip(origin, g) } : { place: p, found: false }); }
    return res.status(200).json({ ok: true, origin: { label: origin.label }, places: out });
  } catch (e) { return res.status(502).json({ error: "The map lookup didn't answer. Try again shortly." }); }
}
