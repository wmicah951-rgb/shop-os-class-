// Shop data access for the agent's tools.
// Snapshot mode (default): the bundled export of the Shop-OS demo database (Oct 22 2026, test rows removed).
// Live mode (DATA_MODE=live + SHOP_OS_EMAIL/SHOP_OS_PASSWORD): read-only GET calls to the deployed Shop-OS API,
// with a fallback to the snapshot if the API is unreachable. No customer names, emails or phones ever leave this module.

export const SNAPSHOT = {
  takenAt: "2026-10-22",
  settings: { shopName: "Shop OS Demo", laborRate: 110, taxRate: 0.085, diagnosticRate: 95, minConfidence: 0.65 },
  inventory: [
    [33, "Motul 7100 10W-40 (1L)", "MOT-7100-1040", "Fluids", 24, 16.5],
    [34, "K&N Air Filter Universal", "KN-AIR-UNIV", "Filters", 5, 62],
    [35, "EBC HH Brake Pads (front)", "EBC-FA630HH", "Brakes", 12, 48],
    [36, "DID 525 X-Ring Chain", "DID-525VX3-120", "Drivetrain", 3, 162],
    [37, "NGK Iridium IX Spark Plug", "NGK-CR9EIX", "Ignition", 38, 12.2],
    [38, "Michelin Road 6 Front 120/70-17", "MICH-R6-12070", "Tires", 6, 189],
    [39, "Michelin Road 6 Rear 180/55-17", "MICH-R6-18055", "Tires", 4, 224],
    [40, "Galfer Brake Fluid DOT 4 (500ml)", "GAL-DOT4-500", "Fluids", 2, 11.4],
    [41, "EBC Rear Brake Pads", "EBC-FA181HH", "Brakes", 8, 44],
    [42, "Castrol Power 1 4T 10W-50 (1L)", "CAS-POW-1050", "Fluids", 16, 14],
    [43, "RK 530 GXW X-Ring Chain", "RK-530GXW-116", "Drivetrain", 2, 178],
    [44, "OEM Oil Filter (Honda)", "HON-15410-MFJ-D01", "Filters", 10, 9.5],
    [45, "Pirelli Angel GT2 Front 120/70-17", "PIR-ANG-GT2-F", "Tires", 3, 175],
    [46, "WD-40 Specialist Chain Lubricant (400ml)", "WD-CHAIN-400", "Lubricants", 14, 8.5],
    [47, "Dunlop Sportmax D214 Rear 190/55-17", "DUN-D214-19055", "Tires", 1, 198],
    [48, "Race Tech Gold Valve Rebuild Kit", "RT-FMGV-S2401", "Suspension", 1, 298]
  ].map(([id, name, partNumber, category, quantity, unitCost]) => ({ id, name, partNumber, category, quantity, unitCost })),
  mechanics: [
    { id: 9, name: "Marco Reyes", specialty: "Engine & Transmission", laborRate: 115, availableHours: 30.5 },
    { id: 10, name: "Dani Park", specialty: "Electrical & Diagnostics", laborRate: 120, availableHours: 33 },
    { id: 11, name: "Jules Okafor", specialty: "Suspension & Brakes", laborRate: 110, availableHours: 30 },
    { id: 12, name: "Sam Whitlock", specialty: "General Service & Tires", laborRate: 100, availableHours: 36 }
  ],
  jobs: [
    ["WO-100482", "2022 Ducati Monster 937", "Intermittent stall at idle once warm. Check fuel injectors and TPS.", "In Progress"],
    ["WO-100483", "2019 Yamaha MT-09", "Front end shimmy at 60mph. Likely steering head bearings or worn front tire.", "Awaiting Approval"],
    ["WO-100484", "2024 Honda Africa Twin", "ABS warning light on dash. DTC pulled: rear wheel speed sensor open circuit.", "Waiting on Parts"],
    ["WO-100485", "2017 Harley-Davidson Street Bob", "Annual service: oil, primary fluid, tires, brake pads.", "Ready for Pickup"],
    ["WO-100486", "2023 BMW R 1250 GS", "Customer reports clutch slip under hard acceleration in 4th and 5th.", "Awaiting Approval"],
    ["WO-100487", "2021 Kawasaki KLR 650", "Rear shock leaking. Replace OEM with Race Tech Gold valve rebuild.", "In Progress"],
    ["WO-100488", "2020 Can-Am Outlander 650", "Front brake squeal and reduced stopping power. Pads worn to 2mm.", "Parts Ordered"],
    ["WO-100489", "2016 KTM 690 Duke", "Engine running rough, misfires at 4000rpm. Coils and plugs suspected.", "Work Complete"],
    ["WO-100490", "2022 Suzuki V-Strom 1050", "Chain and sprocket worn. Customer wants full drivetrain replacement.", "Parts Arrived"],
    ["WO-644142", "2026 KTM 450 SX-F", "While riding the clutch suddenly went completely limp with no resistance. Fluid around the slave cylinder area. Owner made a gasket from a cereal box and put it back together. Bled the clutch and got pressure back but tiny bubbles keep appearing every time the lever is pulled. Rides okay cold but once hot the clutch gets soft again and eventually loses pressure.", "Awaiting Approval"],
    ["WO-873037", "2022 Honda CBR 650R", "Brake squeal at low speed", "Awaiting Approval"]
  ].map(([ticket, vehicle, symptoms, status]) => ({ ticket, vehicle, symptoms, status }))
};

const TEST_ROW = /smoke test|bulk |receive test/i;
let cache = null; // { at, data }
let token = null;

function liveEnabled() {
  return process.env.DATA_MODE === "live" && process.env.SHOP_OS_EMAIL && process.env.SHOP_OS_PASSWORD;
}

async function api(path) {
  const base = (process.env.SHOP_OS_URL || "https://shop21-zeta.vercel.app").replace(/\/$/, "");
  if (!token) {
    const r = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: process.env.SHOP_OS_EMAIL, password: process.env.SHOP_OS_PASSWORD }),
      signal: AbortSignal.timeout(8000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.token) throw new Error("Shop-OS login failed");
    token = j.token;
  }
  const r = await fetch(base + path, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(8000) });
  if (r.status === 401) { token = null; throw new Error("Shop-OS session expired"); }
  if (!r.ok) throw new Error(`Shop-OS ${path} returned ${r.status}`);
  return r.json();
}

async function loadLive() {
  // GET only. The agent never writes to Shop-OS.
  const [inv, mech, jobs, settings] = await Promise.all([api("/api/inventory"), api("/api/mechanics"), api("/api/jobs"), api("/api/settings")]);
  return {
    source: "live",
    settings: {
      shopName: settings.shopName || SNAPSHOT.settings.shopName,
      laborRate: Number(settings.defaultLaborRate) || SNAPSHOT.settings.laborRate,
      taxRate: Number(settings.defaultTaxRate) || SNAPSHOT.settings.taxRate,
      diagnosticRate: Number(settings.diagnosticRate) || SNAPSHOT.settings.diagnosticRate,
      minConfidence: Number(settings.aiMinConfidence) || SNAPSHOT.settings.minConfidence
    },
    inventory: inv.filter(p => !TEST_ROW.test(p.name)).map(p => ({ id: p.id, name: p.name, partNumber: p.partNumber || "", category: p.category || "", quantity: Number(p.quantity) || 0, unitCost: Number(p.unitCost) || 0 })),
    mechanics: mech.filter(m => m.active !== false).map(m => ({ id: m.id, name: m.name, specialty: m.specialty, laborRate: Number(m.laborRate) || SNAPSHOT.settings.laborRate, availableHours: Number(m.availableHoursThisWeek) || 0 })),
    // Customer name, email and phone are dropped here on purpose.
    jobs: jobs.filter(j => !/smoke/i.test(j.clientName || "")).map(j => ({ ticket: j.ticketNumber, vehicle: `${j.vehicleYear} ${j.vehicleMake} ${j.vehicleModel}`, symptoms: j.symptomNotes || "", status: j.statusLabel || j.status }))
  };
}

// ---------- Direct read-only connection to the Shop-OS database (Turso) ----------
// Set SHOP_DB_URL + SHOP_DB_TOKEN (aliases: TURSO_DATABASE_URL/TURSO_AUTH_TOKEN, sql_site/sql_key).
// Only fixed SELECTs on whitelisted columns run here: no customer names, phones or emails, and none of the
// API keys stored in shop_settings. Nothing is ever written. Set DATA_MODE=snapshot to force the bundled copy.
function dbConfig() {
  const url = process.env.SHOP_DB_URL || process.env.TURSO_DATABASE_URL || process.env.sql_site;
  const authToken = process.env.SHOP_DB_TOKEN || process.env.TURSO_AUTH_TOKEN || process.env.sql_key;
  if (process.env.DATA_MODE === "snapshot" || !url || !url.trim().startsWith("libsql://")) return null;
  return { url: url.trim().split("?")[0], authToken: authToken && authToken.trim() };
}
let dbClient = null;
const STATUS_LABEL = {
  received: "Received", in_progress: "In Progress", awaiting_customer_approval: "Awaiting Approval",
  waiting_on_parts: "Waiting on Parts", parts_ordered: "Parts Ordered", parts_arrived: "Parts Arrived",
  work_complete: "Work Complete", ready_for_pickup: "Ready for Pickup", picked_up_and_paid: "Picked Up & Paid"
};
const label = s => STATUS_LABEL[s] || String(s || "").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
async function loadDb(cfg) {
  if (!dbClient) {
    const { createClient } = await import("@libsql/client");
    dbClient = createClient(cfg);
  }
  const q = sql => dbClient.execute(sql).then(r => r.rows);
  const [inv, mech, jobs, settingsRows, load] = await Promise.all([
    q("select id, name, part_number, category, quantity, unit_cost from inventory order by id"),
    q("select id, name, specialty, labor_rate, weekly_capacity_hours from mechanics where active = 1 order by id"),
    q("select j.ticket_number, j.symptom_notes, j.status, v.year, v.make, v.model from jobs j join vehicles v on v.id = j.vehicle_id order by j.ticket_number"),
    q("select shop_name, default_labor_rate, default_tax_rate, diagnostic_rate, ai_min_confidence from shop_settings limit 1"),
    q("select mechanic_id, coalesce(sum(coalesce(estimated_hours, labor_hours, 0)), 0) booked from jobs where mechanic_id is not null and status not in ('work_complete', 'ready_for_pickup', 'picked_up_and_paid') group by mechanic_id")
  ]);
  const s = settingsRows[0] || {};
  const booked = Object.fromEntries(load.map(r => [Number(r.mechanic_id), Number(r.booked) || 0]));
  return {
    source: "live database",
    settings: {
      shopName: s.shop_name || SNAPSHOT.settings.shopName,
      laborRate: Number(s.default_labor_rate) || SNAPSHOT.settings.laborRate,
      taxRate: Number(s.default_tax_rate) || SNAPSHOT.settings.taxRate,
      diagnosticRate: Number(s.diagnostic_rate) || SNAPSHOT.settings.diagnosticRate,
      minConfidence: Number(s.ai_min_confidence) || SNAPSHOT.settings.minConfidence
    },
    inventory: inv.filter(p => !TEST_ROW.test(p.name)).map(p => ({ id: Number(p.id), name: p.name, partNumber: p.part_number || "", category: p.category || "", quantity: Number(p.quantity) || 0, unitCost: Number(p.unit_cost) || 0 })),
    mechanics: mech.map(m => ({ id: Number(m.id), name: m.name, specialty: m.specialty, laborRate: Number(m.labor_rate) || SNAPSHOT.settings.laborRate, availableHours: Math.max(0, (Number(m.weekly_capacity_hours) || 40) - (booked[Number(m.id)] || 0)) })),
    jobs: jobs.map(j => ({ ticket: j.ticket_number, vehicle: `${j.year} ${j.make} ${j.model}`, symptoms: j.symptom_notes || "", status: label(j.status) }))
  };
}

export async function getShopData() {
  const cfg = dbConfig();
  if (cfg) {
    if (cache && Date.now() - cache.at < 60_000) return cache.data;
    try { const data = await loadDb(cfg); cache = { at: Date.now(), data }; return data; }
    catch (e) { console.error("shop DB unavailable, using snapshot:", String(e.message || e).slice(0, 160)); return { source: "snapshot (database unavailable)", ...SNAPSHOT }; }
  }
  if (!liveEnabled()) return { source: "snapshot", ...SNAPSHOT };
  if (cache && Date.now() - cache.at < 60_000) return cache.data;
  try {
    const data = await loadLive();
    cache = { at: Date.now(), data };
    return data;
  } catch (e) {
    return { source: "snapshot (live API unavailable)", ...SNAPSHOT };
  }
}
