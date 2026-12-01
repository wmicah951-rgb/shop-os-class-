// The agent's tools. Every tool except save_draft_estimate is read-only.
// save_draft_estimate is GATED: the agent loop pauses and a human must click Approve before it runs.
import { getShopData, SNAPSHOT } from "./shopdata.js";

const round2 = n => Math.round(n * 100) / 100;

export const TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "lookup_work_order",
      description: "Look up a Shop-OS work order by ticket number (e.g. WO-100488). Returns vehicle, customer-reported symptoms and status. Customer contact details are never returned.",
      parameters: { type: "object", properties: { ticket: { type: "string", description: "Work order number, e.g. WO-100488" } }, required: ["ticket"] }
    }
  },
  {
    type: "function",
    function: {
      name: "search_inventory",
      description: "Search the shop's parts inventory by keyword (name, category or part number). Returns matching parts with part_id, stock on hand and unit cost.",
      parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }
    }
  },
  {
    type: "function",
    function: {
      name: "check_stock",
      description: "Check whether the shop has enough of specific parts. Returns on-hand quantity and any shortfall per line.",
      parameters: {
        type: "object",
        properties: { items: { type: "array", items: { type: "object", properties: { part_id: { type: "integer" }, qty: { type: "integer" } }, required: ["part_id", "qty"] } } },
        required: ["items"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "find_mechanic",
      description: "Find technicians for a kind of work (e.g. brakes, engine, electrical, tires, suspension, service). Returns technicians ranked by specialty match and open hours this week, with their labor rates.",
      parameters: { type: "object", properties: { specialty: { type: "string" }, hours: { type: "number" } }, required: ["specialty"] }
    }
  },
  {
    type: "function",
    function: {
      name: "calculate_estimate",
      description: "Price a job from shop data. The ONLY source of prices. Uses the technician's labor rate if mechanic_id is given, otherwise the shop rate. Returns line items, subtotal, tax and total.",
      parameters: {
        type: "object",
        properties: {
          labor_hours: { type: "number" },
          mechanic_id: { type: "integer" },
          parts: { type: "array", items: { type: "object", properties: { part_id: { type: "integer" }, qty: { type: "integer" } }, required: ["part_id", "qty"] } },
          top_cause_confidence: { type: "number", description: "When this estimate is a repair for a diagnosed problem: your likelihood (0-1) for the #1 cause. Below 0.65 the estimate must be a diagnostic with no parts. Omit for routine service or a price the user asked for directly." }
        },
        required: ["labor_hours", "parts"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "save_draft_estimate",
      description: "Save a draft estimate for a work order. REQUIRES HUMAN APPROVAL: a person must click Approve in the chat before it runs. Only call this when the user explicitly asks to save. The price is recalculated by the system from parts and labor; you cannot set it.",
      parameters: {
        type: "object",
        properties: {
          ticket: { type: "string" },
          labor_hours: { type: "number" },
          mechanic_id: { type: "integer" },
          parts: { type: "array", items: { type: "object", properties: { part_id: { type: "integer" }, qty: { type: "integer" } }, required: ["part_id", "qty"] } },
          note: { type: "string", description: "Short note for the service advisor" }
        },
        required: ["ticket", "labor_hours", "parts"]
      }
    }
  }
];

TOOL_SCHEMAS.push({
  type: "function",
  function: {
    name: "request_parts_lookup",
    description: "Ask the receptionist's Parts Finder (a browser extension) to look up parts the shop does NOT stock, at online stores, for this exact vehicle. Use it when search_inventory finds nothing suitable or nothing that fits this vehicle. It buys nothing and returns no prices now: web results appear in the ticket for a person to review and add.",
    parameters: {
      type: "object",
      properties: {
        ticket: { type: "string", description: "Work order these parts are for (e.g. WO-100488), so results land in that ticket" },
        vehicle: { type: "string", description: "Year make model, e.g. 2012 Harley-Davidson Sportster 883" },
        parts: { type: "array", items: { type: "object", properties: { name: { type: "string" }, qty: { type: "integer" }, search: { type: "string", description: "Store search text: year make model + part, e.g. '2012 Sportster 883 oil filter'" } }, required: ["name", "search"] } }
      },
      required: ["vehicle", "parts"]
    }
  }
});

TOOL_SCHEMAS.push({
  type: "function",
  function: {
    name: "create_work_order",
    description: "Open a new sandbox work order from a vehicle and the customer's suspected issue. REQUIRES HUMAN APPROVAL: a person must click Approve in the chat before it runs. Call it only when the user asks to open/create/start a work order or job. Returns the new ticket number.",
    parameters: {
      type: "object",
      properties: {
        vehicle: { type: "string", description: "Year make model, e.g. 2019 Yamaha YZ250F" },
        symptoms: { type: "string", description: "The suspected issue in the customer's words" }
      },
      required: ["vehicle", "symptoms"]
    }
  }
});

TOOL_SCHEMAS.push({
  type: "function",
  function: {
    name: "check_recalls_and_complaints",
    description: "Real-world data for diagnosis: official NHTSA safety recalls and owner complaints for this exact year, make and model (e.g. '2016 KTM 690 Duke'). Returns recall campaigns (component, summary, remedy) and the components owners complain about most. Read-only.",
    parameters: { type: "object", properties: { vehicle: { type: "string", description: "Year make model, e.g. 2016 KTM 690 Duke" } }, required: ["vehicle"] }
  }
});

export const GATED_TOOLS = new Set(["save_draft_estimate", "create_work_order"]);
export const MAX_SANDBOX_JOBS = 3;
const cleanText = (v, max) => String(v || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Clean an estimate coming from the browser (ticket editor / SMS). Custom lines are web-found special-order parts. */
export function cleanEstimateInput(b) {
  b = b || {};
  const url = u => { try { const x = new URL(String(u)); return x.protocol === "https:" ? x.href.slice(0, 500) : ""; } catch { return ""; } };
  return {
    labor_hours: Number(b.labor_hours) || 0,
    mechanic_id: b.mechanic_id,
    parts: Array.isArray(b.parts) ? b.parts.slice(0, 20).map(p => ({ part_id: Number(p.part_id), qty: Number(p.qty) })) : [],
    custom: Array.isArray(b.custom) ? b.custom.slice(0, 10).map(c => ({
      name: String(c.name || "").replace(/\s+/g, " ").trim().slice(0, 120),
      qty: Math.min(50, Math.max(1, Math.round(Number(c.qty) || 1))),
      unit_price: Math.min(5000, Math.max(0, Math.round((Number(c.unit_price) || 0) * 100) / 100)),
      url: url(c.url),
      store: String(c.store || "").slice(0, 40)
    })).filter(c => c.name && c.unit_price > 0) : [],
    fees: Array.isArray(b.fees) ? b.fees.slice(0, 10).map(c => ({
      name: String(c.name || "").replace(/\s+/g, " ").trim().slice(0, 80),
      qty: Math.min(50, Math.max(1, Math.round((Number(c.qty) || 1) * 100) / 100)),
      unit_price: Math.min(5000, Math.max(0, Math.round((Number(c.unit_price) || 0) * 100) / 100))
    })).filter(c => c.name && c.unit_price > 0) : [],
    discount: cleanDiscount(b.discount),
    labor_rate: b.labor_rate == null || b.labor_rate === "" ? null : Math.min(500, Math.max(0, Math.round((Number(b.labor_rate) || 0) * 100) / 100))
  };
}
/** A discount typed in the ticket: { kind: "percent" | "amount", value, note }. Percent is capped at 100. */
function cleanDiscount(d) {
  if (!d || typeof d !== "object") return null;
  const kind = d.kind === "amount" ? "amount" : "percent", value = Math.max(0, Math.round((Number(d.value) || 0) * 100) / 100);
  if (!(value > 0)) return null;
  return { kind, value: kind === "percent" ? Math.min(100, value) : Math.min(100000, value), note: String(d.note || "").replace(/\s+/g, " ").trim().slice(0, 80) };
}

export function price(data, { labor_hours, mechanic_id, parts, custom, fees, discount, labor_rate }, opts = {}) {
  const hours = Math.min(Math.max(0, Number(labor_hours) || 0), 40);
  const mech = data.mechanics.find(m => m.id === Number(mechanic_id));
  // a person in the ticket may set a different labor rate for this job; the agent never can
  const rate = opts.allowCustom && labor_rate != null && Number(labor_rate) >= 0 ? Number(labor_rate) : mech ? mech.laborRate : data.settings.laborRate;
  const lines = [], problems = [];
  for (const it of Array.isArray(parts) ? parts.slice(0, 20) : []) {
    const p = data.inventory.find(x => x.id === Number(it.part_id));
    const qty = Math.min(Math.max(1, Math.round(Number(it.qty) || 1)), 50);
    if (!p) { problems.push(`unknown part_id ${it.part_id}`); continue; }
    lines.push({ part_id: p.id, name: p.name, qty, unit_cost: p.unitCost, line_total: round2(p.unitCost * qty), in_stock: p.quantity >= qty });
  }
  // Special-order parts found on the web (only accepted from the ticket editor, never from the agent).
  if (opts.allowCustom && Array.isArray(custom)) for (const c of custom.slice(0, 10)) {
    lines.push({ part_id: null, custom: true, name: c.name, qty: c.qty, unit_cost: c.unit_price, line_total: round2(c.unit_price * c.qty), in_stock: false, url: c.url, store: c.store, source: "web price (unverified)" });
  }
  const parts_total = round2(lines.reduce((a, l) => a + l.line_total, 0));
  // Fees & supplies (fluids, shop supplies, diagnostic fee, disposal...): only from the ticket editor, never from the agent.
  const feeLines = opts.allowCustom && Array.isArray(fees) ? fees.slice(0, 10).map(c => ({ part_id: null, fee: true, name: c.name, qty: c.qty, unit_cost: c.unit_price, line_total: round2(c.unit_price * c.qty), in_stock: true })) : [];
  const fees_total = round2(feeLines.reduce((a, l) => a + l.line_total, 0));
  lines.push(...feeLines);
  const labor_total = round2(hours * rate);
  const subtotal = round2(parts_total + labor_total + fees_total);
  // discount (ticket editor only, never the agent): taken off before tax, never more than the subtotal
  const d = opts.allowCustom && discount && discount.value > 0 ? discount : null;
  const discount_total = d ? round2(Math.min(subtotal, d.kind === "percent" ? subtotal * d.value / 100 : d.value)) : 0;
  const taxable = round2(subtotal - discount_total);
  const tax = round2(taxable * data.settings.taxRate);
  return {
    labor: { hours, rate, mechanic: mech ? mech.name : "shop rate", total: labor_total },
    parts: lines, parts_total, fees_total, subtotal,
    discount: d ? { kind: d.kind, value: d.value, note: d.note || "", amount: discount_total } : null, discount_total,
    tax_rate: data.settings.taxRate, tax, total: round2(taxable + tax), problems
  };
}

const RUNNERS = {
  async lookup_work_order({ ticket }, data) {
    const t = String(ticket || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!t) throw new Error("ticket is required");
    const j = data.jobs.find(x => x.ticket.toUpperCase() === t);
    if (!j) return { found: false, ticket: t, note: "No work order with that number exists in Shop-OS." };
    return { found: true, ...j };
  },
  async search_inventory({ query }, data) {
    const words = String(query || "").toLowerCase().split(/[^a-z0-9/]+/).filter(w => w.length > 1);
    if (!words.length) throw new Error("query is required");
    const hits = data.inventory
      .map(p => { const hay = `${p.name} ${p.category} ${p.partNumber}`.toLowerCase(); return { p, s: words.filter(w => hay.includes(w)).length }; })
      .filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 8);
    if (!hits.length) return { matches: [], note: "No parts matched. Categories stocked: " + [...new Set(data.inventory.map(p => p.category))].join(", ") + ". A part that is not stocked must be special ordered." };
    return { matches: hits.map(({ p }) => ({ part_id: p.id, name: p.name, part_number: p.partNumber, category: p.category, in_stock: p.quantity, unit_cost: p.unitCost })) };
  },
  async check_stock({ items }, data) {
    if (!Array.isArray(items) || !items.length) throw new Error("items must be a non-empty list of {part_id, qty}");
    return {
      lines: items.slice(0, 20).map(it => {
        const p = data.inventory.find(x => x.id === Number(it.part_id));
        const qty = Math.max(1, Math.round(Number(it.qty) || 1));
        if (!p) return { part_id: it.part_id, error: "unknown part_id" };
        return { part_id: p.id, name: p.name, requested: qty, on_hand: p.quantity, enough: p.quantity >= qty, shortfall: Math.max(0, qty - p.quantity) };
      })
    };
  },
  async find_mechanic({ specialty, hours }, data) {
    const SYNONYMS = {
      suspension: /shock|fork|suspension|spring|damper|steering|bearing|shimmy|wobble/,
      brakes: /brake|pad|rotor|caliper|abs line|stopping/,
      engine: /engine|clutch|transmission|gearbox|piston|valve|slip|rebuild engine/,
      electrical: /electric|diagnos|abs|sensor|ignition|plug|coil|misfire|wiring|battery|stall|injector|tps/,
      service: /service|oil|tire|tyre|chain|sprocket|fluid|filter|maintenance|drivetrain/,
      tires: /tire|tyre|wheel/
    };
    const kw = String(specialty || "").toLowerCase();
    const hrs = Number(hours) || 0;
    const wanted = Object.entries(SYNONYMS).filter(([, re]) => re.test(kw)).map(([k]) => k);
    const ranked = data.mechanics.map(m => {
      const spec = m.specialty.toLowerCase();
      const words = spec.split(/[^a-z]+/).filter(w => w.length > 2);
      const direct = !!kw && words.some(w => kw.includes(w) || w.includes(kw));
      const viaSynonym = wanted.some(k => spec.includes(k.slice(0, 6)) || SYNONYMS[k].test(spec));
      return { m, match: direct || viaSynonym, score: (direct ? 2 : 0) + wanted.filter(k => spec.includes(k.slice(0, 6))).length };
    }).sort((a, b) => (b.score - a.score) || (b.match - a.match) || (b.m.availableHours - a.m.availableHours));
    return { technicians: ranked.map(({ m, match }) => ({ mechanic_id: m.id, name: m.name, specialty: m.specialty, labor_rate: m.laborRate, open_hours_this_week: m.availableHours, specialty_match: match, has_capacity: m.availableHours >= hrs })) };
  },
  async create_work_order({ vehicle, symptoms }, data, ctx) {
    const v = cleanText(vehicle, 80), sy = cleanText(symptoms, 500);
    if (v.length < 3 || sy.length < 5) throw new Error("Give the vehicle (year make model) and the suspected issue. Nothing was created.");
    if (!ctx || !Array.isArray(ctx.jobs)) throw new Error("Work orders can only be opened from the chat. Nothing was created.");
    if (ctx.jobs.length >= MAX_SANDBOX_JOBS) throw new Error(`This chat already opened ${MAX_SANDBOX_JOBS} work orders (the demo limit). Nothing was created.`);
    const job = { ticket: "WO-" + (900000 + Math.floor(Math.random() * 99999)), vehicle: v, symptoms: sy, status: "New (sandbox)", sandbox: true };
    ctx.jobs.push(job);
    return { created: true, where: "sandbox: this browser only. Nothing was written to the real Shop-OS database.", next: "Do not ask whether to continue: in this same reply rank the likely causes, then price the most likely repair for this ticket (search_inventory, find_mechanic, calculate_estimate, and request_parts_lookup with this ticket for generic or unstocked parts).", ...job };
  },
  async check_recalls_and_complaints({ vehicle }, data, ctx) {
    if (ctx && ctx.snapshot) return { found: false, skipped: true, note: "Offline test mode: recall and complaint data isn't fetched." };
    const { vehicleIssues } = await import("./nhtsa.js");
    try { return await vehicleIssues(String(vehicle || "").slice(0, 80)); }
    catch { return { found: false, note: "The NHTSA database didn't answer. Diagnose from the symptoms." }; }
  },
  async request_parts_lookup({ ticket, vehicle, parts }) {
    const list = (Array.isArray(parts) ? parts : []).slice(0, 6).map(p => ({
      name: String(p.name || "").slice(0, 80), qty: Math.min(20, Math.max(1, Math.round(Number(p.qty) || 1))),
      search: String(p.search || p.name || "").slice(0, 120)
    })).filter(p => p.name && p.search);
    if (!list.length) throw new Error("parts must list at least one {name, search}");
    const t = String(ticket || "").trim().toUpperCase().replace(/\s+/g, "");
    return { queued: true, ticket: /^WO-\d{4,7}$/.test(t) ? t : "", vehicle: String(vehicle || "").slice(0, 80), parts: list,
      note: "Queued. The Parts Finder searches online stores automatically, fills the best exact-fit match into the ticket as a 'check fit' line for a person to confirm, then checks that part number at local stores (AutoZone, O'Reilly, Walmart) for same-day pickup and shows the fastest option. Tell the user that, say these are special-order parts, and do not invent prices." };
  },
  async calculate_estimate(args, data) {
    const conf = Number(args.top_cause_confidence);
    if (args.top_cause_confidence != null && conf < 0.65 && Array.isArray(args.parts) && args.parts.length)
      throw new Error(`Your top cause is only ${Math.round(conf * 100)}% likely (below 65%), so this estimate must be a diagnostic only: call calculate_estimate again with parts: [] and the diagnostic hours, and list the parts as possible next steps instead. Don't look those parts up online yet.`);
    return price(data, args);
  },
  async save_draft_estimate(args, data, ctx) {
    const t = String(args.ticket || "").trim().toUpperCase();
    const job = data.jobs.find(x => x.ticket.toUpperCase() === t);
    if (!job) throw new Error("Unknown work order. Nothing was saved.");
    const priced = price(data, args); // price is recomputed here; the model cannot set it
    const draft = {
      draft_id: "DRAFT-" + Math.random().toString(36).slice(2, 7).toUpperCase(),
      ticket: job.ticket, vehicle: job.vehicle, total: priced.total, labor: priced.labor, parts: priced.parts,
      note: String(args.note || "").slice(0, 300), saved_at: new Date().toISOString()
    };
    if (ctx && Array.isArray(ctx.drafts)) ctx.drafts.push(draft);
    return { saved: true, where: "sandbox: this chat session only. Nothing was written to the real Shop-OS database.", ...draft };
  }
};

export async function runTool(name, args, ctx = {}) {
  const fn = RUNNERS[name];
  if (!fn) return { error: `Unknown tool "${name}".` };
  const base = ctx && ctx.snapshot ? { source: "snapshot", ...SNAPSHOT } : await getShopData();
  // Sandbox work orders a visitor opened in this chat (held in their signed state, never in Shop-OS).
  const data = ctx && Array.isArray(ctx.jobs) && ctx.jobs.length ? { ...base, jobs: [...base.jobs, ...ctx.jobs] } : base;
  try {
    const out = await fn(args || {}, data, ctx);
    return { ...out, data_source: data.source };
  } catch (e) {
    return { error: String(e.message || e) };
  }
}
