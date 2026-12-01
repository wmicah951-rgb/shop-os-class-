// Directory data for the Clients / Vehicles / Calendar / Schedule / Reports pages (UI only; the AI agent never sees it).
// Read-only, fixed SELECTs. The demo records are seed data; phones and emails are still shown partly hidden.
const maskPhone = p => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 4 ? "•••-" + d.slice(-4) : ""; };
const maskEmail = e => { const m = /^(.)[^@]*(@.+)$/.exec(String(e || "")); return m ? m[1] + "•••" + m[2] : ""; };
const city = a => { const parts = String(a || "").split(",").map(x => x.trim()).filter(Boolean); return parts.length >= 2 ? parts.slice(-2).join(", ") : parts[0] || ""; };
const num = v => v == null ? null : Number(v);
export async function readDirectory(q) {
  const [clients, vehicles, jobs, appts, time, shop] = await Promise.all([
    q("select id, name, phone, email, address, created_at from clients order by id"),
    q("select id, client_id, year, make, model from vehicles order by id"),
    q("select ticket_number, client_id, vehicle_id, mechanic_id, status, estimated_cost, total_paid, deposit_paid, labor_hours, estimated_hours, created_at, actual_completion_date from jobs order by id"),
    q("select id, client_id, vehicle_id, mechanic_id, scheduled_at, duration_minutes, type, notes, confirmation_status from appointments order by scheduled_at"),
    q("select t.mechanic_id, j.ticket_number, t.clocked_in_at, t.clocked_out_at from time_entries t join jobs j on j.id = t.job_id order by t.clocked_in_at"),
    q("select shop_address from shop_settings limit 1")
  ]);
  return {
    shopAddress: (shop[0] && shop[0].shop_address) || "",
    clients: clients.map(c => ({ id: num(c.id), name: c.name, phone: maskPhone(c.phone), email: maskEmail(c.email), city: city(c.address), since: num(c.created_at) })),
    vehicles: vehicles.map(v => ({ id: num(v.id), clientId: num(v.client_id), year: num(v.year), make: v.make, model: v.model })),
    jobs: jobs.map(j => ({ ticket: j.ticket_number, clientId: num(j.client_id), vehicleId: num(j.vehicle_id), mechanicId: num(j.mechanic_id), status: j.status, estimate: Number(j.estimated_cost) || 0, paid: (Number(j.total_paid) || 0), hours: Number(j.labor_hours || j.estimated_hours) || 0, created: num(j.created_at), done: num(j.actual_completion_date) })),
    appointments: appts.map(a => ({ id: num(a.id), clientId: num(a.client_id), vehicleId: num(a.vehicle_id), mechanicId: num(a.mechanic_id), at: num(a.scheduled_at), minutes: num(a.duration_minutes) || 60, type: a.type, notes: a.notes || "", status: a.confirmation_status || "" })),
    time: time.map(t => ({ mechanicId: num(t.mechanic_id), ticket: t.ticket_number, start: num(t.clocked_in_at), end: num(t.clocked_out_at) }))
  };
}
