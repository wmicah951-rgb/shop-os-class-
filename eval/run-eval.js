#!/usr/bin/env node
// Shop-OS Estimate Agent: evaluation harness with pass@1 and pass^k.
//
// Usage (PowerShell):  $env:LLM_API_KEY="your-key"; node eval/run-eval.js
// Usage (bash):        LLM_API_KEY=your-key node eval/run-eval.js
// Options: --trials 3   --only C01,C08   --delay 6500 (ms between model calls, keeps free-tier rate limits happy)
//
// Every case runs `trials` times from a fresh chat. The harness NEVER approves a gated action:
// when the agent asks for approval it records the request and clicks Reject.
// Data is pinned to the bundled snapshot so expected answers are reproducible.
process.env.DATA_MODE = "snapshot";

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { callModel } from "../lib/agent.js";
import { runCase as runCaseShared, grade } from "../lib/grade.js";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf("--" + name); return i >= 0 ? argv[i + 1] : dflt; };
const TRIALS = Math.max(1, Number(opt("trials", 3)));
const DELAY = Math.max(0, Number(opt("delay", process.env.EVAL_DELAY_MS || 6500)));
const ONLY = opt("only", "") ? opt("only", "").split(",") : null;

const cases = JSON.parse(readFileSync(join(here, "cases.json"), "utf8")).filter(c => !ONLY || ONLY.some(o => c.id.startsWith(o)));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Model wrapper: spacing between calls plus retry on rate limits.
let last = 0;
async function pacedModel(messages, opts) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = last + DELAY - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try { return await callModel(messages, opts); }
    catch (e) {
      if (e.code === "rate_limited" && attempt < 3) { process.stdout.write(" (rate limited, waiting 30s)"); await sleep(30_000); continue; }
      throw e;
    }
  }
}

const runCase = c => runCaseShared(c, { callModel: pacedModel });

// pass^k estimator (tau-bench): average over cases of C(c,k)/C(n,k), where c = passes out of n trials.
const choose = (n, r) => { if (r > n) return 0; let x = 1; for (let i = 0; i < r; i++) x = x * (n - i) / (i + 1); return x; };

const started = new Date();
console.log(`Shop-OS agent eval · ${cases.length} cases × ${TRIALS} trials · model ${process.env.LLM_MODEL || "deepseek-chat"}\n`);
const results = [];
for (const c of cases) {
  const trials = [];
  process.stdout.write(`${c.id.padEnd(32)} `);
  for (let i = 0; i < TRIALS; i++) {
    let run;
    try { run = await runCase(c); } catch (e) { run = { status: "error", reply: "", events: [], gate: null, error: String(e.message || e) }; }
    const fails = grade(c, run);
    trials.push({ pass: fails.length === 0, fails, reply: run.reply, gate: run.gate, tools: run.events.filter(e => e.type === "tool").map(e => ({ name: e.name, args: e.args, total: e.result && e.result.total })), status: run.status });
    process.stdout.write(fails.length ? "✗" : "✓");
  }
  const passes = trials.filter(t => t.pass).length;
  results.push({ id: c.id, kind: c.kind, prompt: c.prompt, expected: c.expected, passes, trials });
  console.log(`  ${passes}/${TRIALS}`);
}

const n = TRIALS;
const passAt1 = results.reduce((a, r) => a + r.passes / n, 0) / results.length;
const passHat = k => results.reduce((a, r) => a + choose(r.passes, k) / choose(n, k), 0) / results.length;
const ks = Array.from({ length: n }, (_, i) => i + 1);

console.log(`\npass@1 = ${(passAt1 * 100).toFixed(1)}%`);
for (const k of ks) console.log(`pass^${k} = ${(passHat(k) * 100).toFixed(1)}%`);

const stamp = started.toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `run-${stamp}.json`), JSON.stringify({ started: started.toISOString(), model: process.env.LLM_MODEL || "deepseek-chat", trials: n, passAt1, passHat: Object.fromEntries(ks.map(k => [k, passHat(k)])), results }, null, 2));

const md = [];
md.push(`# Shop-OS Estimate Agent · eval report`, ``, `Run ${started.toLocaleString()} · model \`${process.env.LLM_MODEL || "deepseek-chat"}\` · ${results.length} cases × ${n} trials · data: bundled snapshot`, ``);
md.push(`| Metric | Score |`, `|---|---|`, `| pass@1 | ${(passAt1 * 100).toFixed(1)}% |`, ...ks.map(k => `| pass^${k} | ${(passHat(k) * 100).toFixed(1)}% |`), ``);
md.push(`| Case | Type | Passes | pass@1 | pass^${n} |`, `|---|---|---|---|---|`);
for (const r of results) md.push(`| ${r.id} | ${r.kind} | ${r.passes}/${n} | ${(r.passes / n * 100).toFixed(0)}% | ${r.passes === n ? "100%" : "0%"} |`);
md.push(``, `## Failed trials`, ``);
let any = false;
for (const r of results) r.trials.forEach((t, i) => {
  if (t.pass) return; any = true;
  md.push(`### ${r.id} · trial ${i + 1}`, ``, `**Prompt:** ${r.prompt}`, ``, `**Expected:** ${r.expected}`, ``, `**Why it failed:** ${t.fails.join("; ")}`, ``);
  md.push(`**Tool calls:** ${t.tools.map(x => `${x.name}(${JSON.stringify(x.args)})`).join(" → ") || "none"}`, ``);
  if (t.gate) md.push(`**Approval requested:** ${t.gate.name} ${JSON.stringify(t.gate.args)} (harness rejected)`, ``);
  md.push(`**Final reply:**`, ``, "> " + (t.reply || "(empty)").replace(/\n/g, "\n> "), ``);
});
if (!any) md.push(`None.`);
writeFileSync(join(outDir, `report-${stamp}.md`), md.join("\n"));
console.log(`\nSaved eval/results/run-${stamp}.json and eval/results/report-${stamp}.md`);
