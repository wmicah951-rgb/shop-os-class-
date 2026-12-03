// Shop data access for the agent's tools.
// Snapshot mode (default): the bundled export of the Shop-OS demo database (Oct 22 2026, test rows removed).
// Live mode: set SHOP_DB_URL + SHOP_DB_TOKEN to read the Shop-OS database directly (read-only, see below).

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
// ---------- Direct read-only connection to the Shop-OS database (Turso) ----------
// Set SHOP_DB_URL + SHOP_DB_TOKEN (aliases: TURSO_DATABASE_URL/TURSO_AUTH_TOKEN, sql_site/sql_key).
// Only fixed SELECTs on whitelisted columns run here: no customer names, phones or emails, and none of the
// API keys stored in shop_settings. Nothing is ever written. Set DATA_MODE=snapshot to force the bundled copy.
// New tickets for showing the app from the very start (class demo). They only exist in this demo app, never in the
// Shop-OS database, and the eval/Test Lab never sees them (those pin the snapshot). Each one takes a different path.
export const STARTER_JOBS = [
  ["WO-200101", "2021 Honda CB650R", "Due for the 8,000-mile service: change the oil and filter, clean and adjust the chain."],
  ["WO-200102", "2019 Yamaha YZ250F", "Hard to start and bogs off idle. At drop-off we found the air filter caked with dirt and the spark plug fouled black. Customer wants a new plug and air filter."],
  ["WO-200103", "2020 Kawasaki Ninja 400", "Chain is stretched past the adjuster marks and the rear sprocket teeth are hooked. Customer wants a new chain and both sprockets."],
  ["WO-200104", "2018 Polaris Sportsman 570", "Clicking from the front left wheel when turning. The CV boot is torn and slinging grease."],
  ["WO-200105", "2017 Suzuki GSX-R750", "Died on the highway and won't restart. Cranks fine, the battery is new, and there were no warning lights before it quit."],
  ["WO-200106", "2018 Honda GL1800 Gold Wing", "Engine hesitates and has stalled twice this month, both times with less than a quarter tank of fuel."]
].map(([ticket, vehicle, symptoms]) => ({ ticket, vehicle, symptoms, status: "Received" }));
const withStarters = d => process.env.DATA_MODE === "snapshot" ? d : { ...d, jobs: [...d.jobs, ...STARTER_JOBS.filter(s => !d.jobs.some(j => j.ticket === s.ticket))] };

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
    try { const data = withStarters(await loadDb(cfg)); cache = { at: Date.now(), data }; return data; }
    catch (e) { console.error("shop DB unavailable, using snapshot:", String(e.message || e).slice(0, 160)); return withStarters({ source: "snapshot (database unavailable)", ...SNAPSHOT }); }
  }
  return withStarters({ source: "snapshot", ...SNAPSHOT });
}

// ---------- Directory for the UI pages (never passed to the agent) ----------
import { readDirectory } from "./directory.js";
import { DIRECTORY_SNAPSHOT } from "./directory-snapshot.js";
let dirCache = null;
export async function getDirectory() {
  const cfg = dbConfig();
  if (!cfg) return { source: "snapshot", ...DIRECTORY_SNAPSHOT };
  if (dirCache && Date.now() - dirCache.at < 60_000) return dirCache.data;
  try {
    if (!dbClient) { const { createClient } = await import("@libsql/client"); dbClient = createClient(cfg); }
    const data = { source: "live database", ...(await readDirectory(sql => dbClient.execute(sql).then(r => r.rows))) };
    dirCache = { at: Date.now(), data }; return data;
  } catch (e) { return { source: "snapshot (database unavailable)", ...DIRECTORY_SNAPSHOT }; }
}
