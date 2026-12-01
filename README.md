# Shop-OS Estimate Agent (Milestone II)

**Live demo:** https://shop-os-class.vercel.app · **Code:** https://github.com/wmicah951-rgb/shop-os-class-

A public chat agent for Shop-OS, my powersports shop management app (https://shop21-zeta.vercel.app). It turns repair requests and work orders into priced draft estimates using tools over the shop's data, and asks a human before it saves anything.

## What changed since Milestone I

| | Milestone I | Milestone II |
|---|---|---|
| Planner | Rule-based (keyword rules) | LLM with function calling (DeepSeek `deepseek-chat`; any OpenAI-compatible model works) |
| Tools | search_inventory, check_stock, find_mechanic, calculate_estimate | Same four, plus **lookup_work_order** (reads real Shop-OS work orders), **request_parts_lookup** (exact-fit parts search in the receptionist's browser, results land in the ticket), and two gated actions: **create_work_order** and **save_draft_estimate** |
| Stop condition | Max 6 iterations | Max 10 tool calls and 12 model calls per message, 12 messages per chat |
| Human gate | None | Approve / Reject card showing the exact arguments before any save |
| Access | Private page | Public link, no login |
| Workflow | None | Full job flow in each ticket: editable estimate → send → simulated customer approve/decline (second human gate) → start work → complete → invoice (printable) → simulated payment, with an activity log |
| Interface | Single trace page | A Shop-OS lookalike (same sidebar, dashboard, jobs, inventory, mechanics and settings pages) with the agent built into each job: open or create a work order with a suspected issue, talk it through, watch the live estimate update, approve the draft |

Expansion used for the rubric: **a second real tool** (`lookup_work_order`, which reads the work orders stored in Shop-OS), plus a gated write tool.

## Files

- `public/index.html` · the Shop-OS-style demo app with the agent built in
- `api/shop.js` · read-only shop data for the UI (jobs, parts, technicians, rates)
- `api/lab.js` · Test Lab: runs one eval case on demand and grades it with `lib/grade.js` (same rules as the harness)
- `lib/grade.js` · shared grading rules for the harness and the Test Lab
- `api/sms.js`, `api/sms-inbound.js`, `lib/sms.js` · text-message approval gate (Twilio): text the estimate, the customer replies YES/NO, the ticket updates
- `extension/` · **Shop-OS Parts Finder** Chrome extension: looks up special-order parts at online stores in background tabs, one tab group per job (see `extension/README.md`)
- `test/sms-test.js` · SMS gate tests (signature checked against Twilio's official library when `TWILIO_LIB` is set)
- `api/price.js` · server-side re-pricing for estimates edited in the ticket (same function as the agent's calculate_estimate)
- `api/chat.js` · the serverless endpoint (Vercel function)
- `lib/agent.js` · the agent loop, caps, human gate, signed chat state, system prompt
- `lib/tools.js` · the six tools
- `lib/shopdata.js` · Shop-OS data: bundled snapshot, or read-only live API
- `eval/cases.json` · 13 test cases with known-good answers (5 edge or adversarial)
- `eval/run-eval.js` · the eval harness (pass@1 and pass^k)
- `test/offline-test.js` · loop, guard, gate and state-signing tests with a fake model (no key needed)
- `GOVERNANCE.md` · governance note
- `ROADMAP.md` · how Shop-OS compares with Tekmetric, Shopmonkey, AutoLeap, Shop-Ware, Mitchell 1, Lightspeed and DX1 (public info), and the top 10 gaps
- `EVAL.md` · eval results (pass@1 vs pass^k) and failure analysis

## Deploy (PowerShell, about 5 minutes)

1. Get a DeepSeek API key at https://platform.deepseek.com. Keep only a few dollars of prepaid credit and no auto-recharge, so spam can't run up a bill.
2. Open PowerShell in this folder: `cd ~\shop-os\agent`
3. Deploy: `npx vercel@latest` and answer: set up and deploy **Y**, link to existing project **N**, name **shop-os-agent**, directory **./**, change settings **N**.
4. Add three env vars with `npx vercel@latest env add <NAME> production`: `LLM_API_KEY` (your key), `LLM_BASE_URL` = `https://api.deepseek.com`, `LLM_MODEL` = `deepseek-chat`.
5. Live Shop-OS data: add `SHOP_DB_URL` (the `libsql://…turso.io` address) and `SHOP_DB_TOKEN` (a Turso token, ideally read-only). The agent then reads parts, technicians, jobs and rates straight from the Shop-OS database with read-only queries, and falls back to the bundled snapshot if the database is unreachable. Without them it uses the snapshot.
6. Ship it: `npx vercel@latest --prod`. The URL it prints (e.g. https://shop-os-agent.vercel.app) is your public link.
7. Test on your phone with Wi-Fi off. If Vercel asks you to log in, go to the project's Settings → Deployment Protection and turn Vercel Authentication off.

If the chat says the model call failed, check the function logs in Vercel. A "model not found" error means you should check `LLM_MODEL` is `deepseek-chat` and `LLM_BASE_URL` is `https://api.deepseek.com`, then redeploy.

## Class demo (presenting)

Open **Class demo** in the sidebar and click **Load the class demo**. It stages six jobs at every step of a real repair (AI diagnosis, Parts Finder with match scores, text approval, repair with parts tracking and a time clock, invoice with deposit and payments, and a finished job with its full timeline) and shows a presenter script plus a pre-flight check. It only changes demo data in that browser.

## Test Lab (in the live demo)

Open **Test Lab** in the sidebar. Every eval case is a card that says what it checks and what should happen, with **Run test** (runs the case once on the snapshot, grades it, and shows PASS/FAIL, reasons, the agent's answer and the full trace), **Try it in chat** (pre-fills the prompt into the agent chat), and **Run all 13 tests**. Capped at 25 runs per 10 minutes per visitor.

## Text-message approval (Twilio)

On the **Customer approval** tab you can text the estimate to a phone. The customer replies **YES** or **NO**, and the ticket approves or declines by itself.

- Real texts need all four Vercel variables: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` (your Twilio number, e.g. +15551234567), and `DEMO_SMS_PASSCODE` (a passcode only the presenter knows). Without them, or without the passcode, visitors see an exact preview of the text and can answer as the customer on screen.
- In the Twilio console, set your number's **"A message comes in"** webhook to `https://shop-os-class.vercel.app/api/sms-inbound` (HTTP POST). Every incoming request's Twilio signature is checked, so nobody can fake a YES.
- Twilio trial accounts can only text numbers you've verified in the console, which also keeps the public demo from texting strangers.
- Phone numbers are never stored: only a salted hash (to match the reply) and the last 4 digits, in one table (`demo_sms_approvals`). The estimate is re-priced on the server before it's texted.

## Run the evaluation

```powershell
cd ~\shop-os\agent
$env:LLM_API_KEY="your-key"; $env:LLM_BASE_URL="https://api.deepseek.com"; $env:LLM_MODEL="deepseek-chat"
node eval/run-eval.js
```

13 cases × 3 trials, about 15 to 25 minutes on a free-tier key (the harness spaces calls 6.5 s apart and waits out rate limits). Results go to `eval/results/` as a JSON file and a Markdown report with pass@1, pass^1 to pass^3, a per-case table, and every failed trial's prompt, tool calls and reply. Options: `--trials 5`, `--only C08,C11`, `--delay 4000`.

The harness pins data to the snapshot so expected answers stay fixed, and it **never approves** a gated action: when the agent asks for approval, the harness records the request and clicks Reject.

pass^k is the tau-bench estimator: for each case with c passes out of n trials, C(c,k)/C(n,k), averaged over cases. pass@1 is the average of c/n.

## Run locally

```powershell
$env:LLM_API_KEY="your-key"; $env:LLM_BASE_URL="https://api.deepseek.com"; $env:LLM_MODEL="deepseek-chat"; node dev-server.js     # http://localhost:3000
node test/offline-test.js                           # no key needed
```

## License

All rights reserved. See `LICENSE`. Shared for course review only.

## Saving

Work is saved in the browser and, through `POST /api/workspace`, in the shop database (demo table `demo_ws_jobs` only). The pill in the top bar shows "☁ Saved to database". Settings shows the private workspace code, which opens the same jobs on another device.
