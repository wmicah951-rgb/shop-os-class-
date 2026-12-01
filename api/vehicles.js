// GET /api/vehicles?make=Yamaha&year=2019&type=Dirt%20bike          -> { models: [...] } (official NHTSA list for that year)
// GET /api/vehicles?issues=1&vehicle=2016%20KTM%20690%20Duke         -> recalls + owner complaints (NHTSA)
import { modelsFor, vehicleIssues } from "../lib/nhtsa.js";
export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  const q = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
  try {
    if (q.issues) {
      const out = await vehicleIssues(String(q.vehicle || "").slice(0, 80));
      res.setHeader("Cache-Control", "public, s-maxage=21600, max-age=3600");
      return res.status(200).json(out);
    }
    const models = await modelsFor(String(q.make || "").slice(0, 40), q.year, String(q.type || ""));
    res.setHeader("Cache-Control", "public, s-maxage=86400, max-age=3600");
    return res.status(200).json({ source: "NHTSA vPIC", models });
  } catch (e) {
    return res.status(200).json({ models: [], error: "The NHTSA vehicle database didn't answer. Type the model instead." });
  }
}
