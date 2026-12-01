// Cloud save for the public demo: each browser gets a private workspace code; its jobs are stored
// in the shop database in DEMO tables only (demo_ws_jobs). The real Shop-OS tables are never written.
// Without a database (local dev, tests) everything is kept in memory.
export const LIMITS = { jobsPerWorkspace: 120, bytesPerJob: 60_000, jobsPerSave: 25, savesPerMinute: 40, workspacesMax: 20_000 };
export const WS_RE = /^[A-Za-z0-9_-]{22,48}$/;
export const TICKET_RE = /^(WO|INV)-[A-Z0-9-]{3,20}$/;

let client = null, ready = false, memory = null;
export async function db() {
  const url = (process.env.SHOP_DB_URL || process.env.TURSO_DATABASE_URL || process.env.sql_site || "").trim().split("?")[0];
  const authToken = (process.env.SHOP_DB_TOKEN || process.env.TURSO_AUTH_TOKEN || process.env.sql_key || "").trim();
  if (!url.startsWith("libsql://") || process.env.WORKSPACE_MEMORY === "1") { memory = memory || new Map(); return null; }
  if (!client) { const { createClient } = await import("@libsql/client"); client = createClient({ url, authToken }); }
  if (!ready) {
    await client.execute(`create table if not exists demo_ws_jobs (
      ws text not null, ticket text not null, job text, flow text not null, updated_at integer not null,
      primary key (ws, ticket))`);
    await client.execute("create index if not exists demo_ws_jobs_ws on demo_ws_jobs (ws)");
    ready = true;
  }
  return client;
}
export const storage = async () => (await db()) ? "database" : "memory";

export async function loadWorkspace(ws) {
  const c = await db();
  if (!c) return [...(memory.get(ws) || new Map()).values()];
  const r = await c.execute({ sql: "select ticket, job, flow, updated_at from demo_ws_jobs where ws = ? order by updated_at limit ?", args: [ws, LIMITS.jobsPerWorkspace] });
  return r.rows.map(x => ({ ticket: x.ticket, job: x.job ? JSON.parse(x.job) : null, flow: JSON.parse(x.flow), updated_at: Number(x.updated_at) }));
}

/** Upsert jobs; a stored copy that is newer than the incoming one wins (returned in `newer`). */
export async function saveJobs(ws, jobs) {
  const c = await db(), saved = [], newer = [];
  if (!c) {
    const m = memory.get(ws) || new Map(); memory.set(ws, m);
    for (const j of jobs) {
      const cur = m.get(j.ticket);
      if (cur && cur.updated_at > j.updated_at) { newer.push(cur); continue; }
      if (!cur && m.size >= LIMITS.jobsPerWorkspace) throw Object.assign(new Error("This workspace is full."), { status: 413 });
      m.set(j.ticket, j); saved.push(j.ticket);
    }
    return { saved, newer };
  }
  const count = Number((await c.execute({ sql: "select count(*) as n from demo_ws_jobs where ws = ?", args: [ws] })).rows[0].n);
  if (count === 0) {
    const total = Number((await c.execute("select count(distinct ws) as n from demo_ws_jobs")).rows[0].n);
    if (total >= LIMITS.workspacesMax) throw Object.assign(new Error("The demo database is full right now."), { status: 503 });
  }
  const existing = new Map((await c.execute({ sql: `select ticket, job, flow, updated_at from demo_ws_jobs where ws = ? and ticket in (${jobs.map(() => "?").join(",")})`, args: [ws, ...jobs.map(j => j.ticket)] })).rows
    .map(x => [x.ticket, { ticket: x.ticket, job: x.job ? JSON.parse(x.job) : null, flow: JSON.parse(x.flow), updated_at: Number(x.updated_at) }]));
  let n = count;
  const stmts = [];
  for (const j of jobs) {
    const cur = existing.get(j.ticket);
    if (cur && cur.updated_at > j.updated_at) { newer.push(cur); continue; }
    if (!cur && n >= LIMITS.jobsPerWorkspace) throw Object.assign(new Error("This workspace is full."), { status: 413 });
    if (!cur) n++;
    stmts.push({ sql: "insert into demo_ws_jobs (ws, ticket, job, flow, updated_at) values (?,?,?,?,?) on conflict (ws, ticket) do update set job = excluded.job, flow = excluded.flow, updated_at = excluded.updated_at",
      args: [ws, j.ticket, j.job ? JSON.stringify(j.job) : null, JSON.stringify(j.flow), j.updated_at] });
    saved.push(j.ticket);
  }
  if (stmts.length) await c.batch(stmts, "write");
  return { saved, newer };
}

export async function clearWorkspace(ws) {
  const c = await db();
  if (!c) { memory.delete(ws); return; }
  await c.execute({ sql: "delete from demo_ws_jobs where ws = ?", args: [ws] });
}

/** Validate one job coming from a browser. Returns null when it's unusable. */
export function cleanJob(j) {
  if (!j || typeof j !== "object") return null;
  const ticket = String(j.ticket || "").toUpperCase();
  if (!TICKET_RE.test(ticket)) return null;
  const updated_at = Math.min(Date.now() + 60_000, Math.max(0, Math.round(Number(j.updated_at) || 0)));
  if (!j.flow || typeof j.flow !== "object" || Array.isArray(j.flow)) return null;
  const flowJson = JSON.stringify(j.flow);
  if (flowJson.length > LIMITS.bytesPerJob) return null;
  let job = null;
  if (j.job && typeof j.job === "object") {
    const s = (v, n) => String(v || "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n);
    job = { ticket, vehicle: s(j.job.vehicle, 80), symptoms: s(j.job.symptoms, 500), status: s(j.job.status, 40) || "New (sandbox)", sandbox: true };
  }
  return { ticket, job, flow: JSON.parse(flowJson), updated_at };
}
