// Distance + drive time from the shop to a pickup store. Addresses are looked up with OpenStreetMap Nominatim
// (free, 1 request a second, results cached in memory and in the demo_geo_cache table). Only shop and store
// addresses are sent: never customer data. Drive time is an estimate: straight line x 1.25, ~28 mph average.
import { db } from "./workspace.js";
const UA = { "User-Agent": "ShopOS-ClassDemo/1.0 (+https://shop-os-class.vercel.app)", "Accept-Language": "en" };
const mem = new Map();
let tableReady = false, lastCall = 0;
const keyOf = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 160);

async function cacheGet(key) {
  if (mem.has(key)) return mem.get(key);
  const c = await db().catch(() => null);
  if (!c) return undefined;
  if (!tableReady) { await c.execute("create table if not exists demo_geo_cache (key text primary key, lat real, lon real, label text, at integer)"); tableReady = true; }
  const r = await c.execute({ sql: "select lat, lon, label from demo_geo_cache where key = ?", args: [key] });
  if (!r.rows.length) return undefined;
  const v = r.rows[0].lat == null ? null : { lat: Number(r.rows[0].lat), lon: Number(r.rows[0].lon), label: r.rows[0].label };
  mem.set(key, v); return v;
}
async function cacheSet(key, v) {
  mem.set(key, v);
  const c = await db().catch(() => null);
  if (c) await c.execute({ sql: "insert or replace into demo_geo_cache (key, lat, lon, label, at) values (?,?,?,?,?)", args: [key, v ? v.lat : null, v ? v.lon : null, v ? v.label : null, Date.now()] }).catch(() => {});
}
async function nominatim(params) {
  const wait = lastCall + 1100 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastCall = Date.now();
  const r = await fetch("https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ format: "jsonv2", limit: "1", countrycodes: "us", ...params }), { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("geocoder " + r.status);
  const j = await r.json();
  return j[0] ? { lat: Number(j[0].lat), lon: Number(j[0].lon), label: String(j[0].display_name || "").split(",").slice(0, 3).join(",").trim() } : null;
}
export async function geocodeOrigin(text) {
  const t = String(text || "").trim().slice(0, 120); if (!t) return null;
  const key = "o:" + keyOf(t); const hit = await cacheGet(key); if (hit !== undefined) return hit;
  const v = /^\d{5}$/.test(t) ? await nominatim({ postalcode: t }) : await nominatim({ q: t });
  await cacheSet(key, v); return v;
}
export async function geocodeNear(text, origin) {
  const t = String(text || "").trim().slice(0, 120); if (!t || !origin) return null;
  const key = `p:${keyOf(t)}@${origin.lat.toFixed(1)},${origin.lon.toFixed(1)}`; const hit = await cacheGet(key); if (hit !== undefined) return hit;
  const d = 0.5, viewbox = [origin.lon - d, origin.lat + d, origin.lon + d, origin.lat - d].join(",");
  const v = await nominatim({ q: t, viewbox, bounded: "1" });
  await cacheSet(key, v); return v;
}
export function trip(a, b) {
  const R = 3958.8, rad = x => x * Math.PI / 180, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  const miles = 2 * R * Math.asin(Math.sqrt(h)) * 1.25;
  return { miles: Math.round(miles * 10) / 10, minutes: Math.max(3, Math.round(miles / 28 * 60 + 3)) };
}
