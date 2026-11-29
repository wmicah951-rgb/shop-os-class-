// POST /api/sms-inbound · Twilio webhook for incoming texts ("A message comes in" on the Twilio number).
// Verifies Twilio's X-Twilio-Signature before doing anything, so nobody can fake a customer's YES.
// YES -> approves the newest estimate waiting on that phone; NO -> declines it. Replies with a short confirmation.
import { smsConfig, normalizePhone, hashPhone, safeEqual, twilioSignature, decideLatest } from "../lib/sms.js";

const YES = /^\s*(yes|y|yep|yeah|approve|approved|ok|okay|sure)\b/i;
const NO = /^\s*(no|n|nope|decline|declined|deny)\b/i;
const KEYWORDS = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|start|unstop|help|info)\s*$/i; // Twilio handles these itself

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).send("Use POST.");
  const cfg = smsConfig();
  let params = req.body || {};
  if (typeof params === "string") params = Object.fromEntries(new URLSearchParams(params));
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const url = `${proto}://${host}${req.url}`;
  const sig = req.headers["x-twilio-signature"];
  if (!cfg.token || !sig || !safeEqual(sig, twilioSignature(cfg.token, url, params))) return res.status(403).send("Invalid signature.");

  const body = String(params.Body || "").trim();
  if (KEYWORDS.test(body)) return twiml(res, "");
  const from = normalizePhone(params.From);
  const decision = YES.test(body) ? "approved" : NO.test(body) ? "declined" : null;
  if (!from || !decision) return twiml(res, "Reply YES to approve the estimate or NO to decline it.");
  const rec = await decideLatest(hashPhone(from), decision, body.slice(0, 160)).catch(() => null);
  if (!rec) return twiml(res, "We couldn't find an estimate waiting for your reply. It may have expired.");
  return twiml(res, decision === "approved"
    ? `Thanks! Estimate ${rec.ticket} for $${rec.total.toFixed(2)} is approved. The shop will get started. (Class demo, no charge.)`
    : `Got it. Estimate ${rec.ticket} is declined, so no work will be done. The shop may follow up with options.`);
}

function twiml(res, message) {
  const esc = s => s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));
  res.setHeader("Content-Type", "text/xml");
  return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?><Response>${message ? `<Message>${esc(message)}</Message>` : ""}</Response>`);
}
