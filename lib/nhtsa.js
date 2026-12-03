// Real-world vehicle data from NHTSA (U.S. Dept. of Transportation), free public APIs, no key:
//  - vPIC: models a make sold in a given model year (by vehicle type)
//  - Recalls + owner complaints for a year / make / model
// Only vehicle year/make/model are sent: never customer data. Results are cached in memory.
const cache = new Map();
const TTL = 12 * 3600_000;
async function getJson(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const r = await fetch(url, { headers: { "User-Agent": "ShopOS-ClassDemo/1.0" }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error("NHTSA " + r.status);
  const data = await r.json();
  cache.set(url, { at: Date.now(), data });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return data;
}
// Shop vehicle types -> NHTSA vehicle types ("" = all types for the make)
const VTYPE = { "Motorcycle": "motorcycle", "Dirt bike": "motorcycle", "Scooter / moped": "motorcycle" };
const MAKE_ALIAS = { "textron / arctic cat": "arctic cat", "ski-doo": "bombardier", "sea-doo": "bombardier", "can-am": "can-am" };
const makeKey = m => MAKE_ALIAS[String(m || "").toLowerCase()] || String(m || "").toLowerCase();

export async function modelsFor(make, year, type) {
  const y = Number(year), mk = makeKey(make);
  if (!mk || !(y >= 1950 && y <= 2035)) return [];
  const vt = VTYPE[type] || "";
  const url = `https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/${encodeURIComponent(mk)}/modelyear/${y}${vt ? "/vehicletype/" + vt : ""}?format=json`;
  const j = await getJson(url);
  return [...new Set((j.Results || []).map(r => String(r.Model_Name || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

const norm = s => String(s || "").toLowerCase().replace(/harley[- ]davidson/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// Harley-Davidson files recalls under factory codes
const HD_CODES = [[/road king/i, ["FLHR", "FLHRC", "FLHRS"]], [/street glide/i, ["FLHX", "FLHXS"]], [/road glide/i, ["FLTRX", "FLTRXS", "FLTRU"]], [/electra glide|ultra/i, ["FLHTCU", "FLHTK", "FLHTC", "FLHT"]],
  [/fat boy/i, ["FLFB", "FLSTF", "FLFBS"]], [/heritage/i, ["FLHC", "FLSTC", "FLHCS"]], [/iron 883/i, ["XL883N"]], [/sportster 883|883/i, ["XL883", "XL883L", "XL883N"]], [/sportster 1200|1200/i, ["XL1200", "XL1200C", "XL1200X"]],
  [/street bob/i, ["FXBB", "FXDB"]], [/low rider/i, ["FXLR", "FXLRS", "FXDL"]], [/softail standard/i, ["FXST"]], [/pan america/i, ["RA1250", "RA1250S"]], [/dyna/i, ["DYNA", "FXD"]], [/v-?rod/i, ["VRSC"]]];
/** Pick NHTSA's name for this model ("690 Duke" -> "690 DUKE"; "V-Strom 650" -> "DL650 V-STROM"...). */
export function closestModel(model, candidates, make) {
  if (/harley/i.test(make || "")) for (const [re, codes] of HD_CODES) if (re.test(model)) { const hit = codes.map(c => candidates.find(x => String(x).toUpperCase() === c)).find(Boolean); if (hit) return hit; }
  const want = norm(model).split(" ").filter(Boolean), nums = want.filter(w => /\d/.test(w)), words = want.filter(w => !/\d/.test(w));
  let best = null, score = 0;
  for (const c of candidates) {
    const have = norm(c), toks = have.split(" ");
    if (nums.length && !nums.every(n => have.includes(n.replace(/[a-z]+$/, "")))) continue;   // the engine size / number must match
    const s = words.filter(w => toks.some(t => t === w || (w.length >= 4 && t.startsWith(w.slice(0, 4))))).length * 2 + nums.length + nums.filter(n => /[a-z]/.test(n) && toks.includes(n)).length + (have === want.join(" ") ? 5 : 0);   // an exact model code (GL1800, YZ250F) counts as a match
    if (s > score) { score = s; best = c; }
  }
  return score >= 2 ? best : null;
}

export function parseVehicle(v) {
  const m = /^\s*((?:19|20)\d\d)\s+(harley-davidson|can-am|royal enfield|arctic cat|textron \/ arctic cat|[a-z0-9-]+)\s+(.+)$/i.exec(String(v || ""));
  return m ? { year: Number(m[1]), make: m[2], model: m[3].trim() } : null;
}

/** Recalls + complaint summary for a vehicle like "2016 KTM 690 Duke". */
export async function vehicleIssues(vehicle) {
  const p = parseVehicle(vehicle);
  if (!p) return { found: false, note: "Give the vehicle as year make model, e.g. 2016 KTM 690 Duke." };
  const mk = makeKey(p.make);
  const list = await getJson(`https://api.nhtsa.gov/products/vehicle/models?modelYear=${p.year}&make=${encodeURIComponent(mk)}&issueType=r&max=500`).catch(() => ({ results: [] }));
  const listC = await getJson(`https://api.nhtsa.gov/products/vehicle/models?modelYear=${p.year}&make=${encodeURIComponent(mk)}&issueType=c&max=500`).catch(() => ({ results: [] }));
  const names = [...new Set([...(list.results || []), ...(listC.results || [])].map(x => x.model))];
  const nm = closestModel(p.model, names, p.make);
  const base = { found: true, source: "NHTSA (U.S. Dept. of Transportation) public recall and complaint records", vehicle: `${p.year} ${p.make} ${p.model}`, nhtsa_model: nm };
  if (!nm) return { ...base, recalls: [], complaints: { total: 0, top_components: [], examples: [] }, note: names.length ? `NHTSA has records for other ${p.year} ${p.make} models (${names.slice(0, 8).join(", ")}) but none that match this model.` : `NHTSA has no recall or complaint records for ${p.year} ${p.make}.` };
  const q = `make=${encodeURIComponent(mk)}&model=${encodeURIComponent(nm)}&modelYear=${p.year}`;
  const [r, c] = await Promise.all([
    getJson(`https://api.nhtsa.gov/recalls/recallsByVehicle?${q}`).catch(() => ({ results: [] })),
    getJson(`https://api.nhtsa.gov/complaints/complaintsByVehicle?${q}`).catch(() => ({ results: [] }))
  ]);
  const recalls = (r.results || []).slice(0, 8).map(x => ({ campaign: x.NHTSACampaignNumber, date: x.ReportReceivedDate, component: x.Component, summary: String(x.Summary || "").slice(0, 400), remedy: String(x.Remedy || "").slice(0, 250) }));
  const counts = {};
  for (const x of c.results || []) for (const comp of String(x.components || "").split(",").map(s => s.trim()).filter(Boolean)) counts[comp] = (counts[comp] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([component, n]) => ({ component, reports: n }));
  const examples = (c.results || []).slice(0, 4).map(x => ({ component: x.components, summary: String(x.summary || "").slice(0, 300) }));
  return { ...base, recalls, complaints: { total: (c.results || []).length, top_components: top, examples } };
}
