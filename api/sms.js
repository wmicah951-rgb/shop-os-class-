// GET  /api/sms           -> { texting: true|false }  (is real texting configured?)
// GET  /api/sms?id=...    -> status of one texted estimate (pending / approved / declined / failed)
// POST /api/sms           -> text an estimate to a phone. Needs the demo passcode.
//   body: { ticket, vehicle, phone, passcode, note, lines: { labor_hours, mechanic_id, parts, custom } }
// The estimate is re-priced on the server; the browser can't change what the text says the total is.
import { randomBytes } from "node:crypto";
import { getShopData } from "../lib/shopdata.js";
import { price, cleanEstimateInput } from "../lib/tools.js";
import { smsConfig, normalizePhone, hashPhone, safeEqual, sendSms, twilioErrorText, createApproval, setStatus, getApproval, buildEstimateText, setTwilioSid, checkDelivery, deliveryErrorText } from "../lib/sms.js";

const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(), recent = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (recent.length >= max) return true;
  hits.set(key, [...recent, now]);
  return false;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const cfg = smsConfig();
  if (req.method === "GET") {
    const id = new URL(req.url, "http://x").searchParams.get("id");
    if (!id) return res.status(200).json({ texting: cfg.ready, missing: cfg.missing, sidLooksRight: !cfg.sid || cfg.sid.startsWith("AC") }); // names only, never values
    const rec = await getApproval(String(id).slice(0, 40)).catch(() => null);
    if (!rec) return res.status(404).json({ error: "Not found." });
    let status = rec.status, error = "";
    if (status === "pending" && rec.twilio_sid && cfg.ready) {
      const d = await checkDelivery(cfg, rec.twilio_sid).catch(() => null);
      if (d && (d.status === "undelivered" || d.status === "failed")) {
        status = "failed"; error = deliveryErrorText(Number(d.error_code));
        await setStatus(rec.id, "failed").catch(() => {});
      }
    } else if (status === "failed") error = "The text couldn't be delivered.";
    return res.status(200).json({ id: rec.id, ticket: rec.ticket, status, error, reply: rec.reply || "", decided_at: rec.decided_at || null, last4: rec.phone_last4 });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Use GET or POST." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  if (!cfg.ready) return res.status(503).json({ error: "Real texting isn't set up on this demo, so here's a preview instead.", preview: true });
  if (!safeEqual(String(body.passcode || "").trim(), cfg.passcode)) return res.status(403).json({ error: "Wrong demo passcode. Real texts need the presenter's passcode; use the preview instead.", preview: true });

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();
  if (limited("ip:" + ip, 6, 600_000)) return res.status(429).json({ error: "Too many texts from this device. Wait a few minutes." });
  const to = normalizePhone(body.phone);
  if (!to) return res.status(400).json({ error: "Enter a 10-digit US number or a full +country number." });
  const phoneHash = hashPhone(to);
  if (limited("ph:" + phoneHash, 4, 3600_000)) return res.status(429).json({ error: "That number has been texted enough for now. Try again in an hour." });

  const data = await getShopData();
  const priced = price(data, cleanEstimateInput(body.lines || {}), { allowCustom: true });
  if (!(priced.total > 0)) return res.status(400).json({ error: "The estimate is empty, so there's nothing to text." });
  const ticket = String(body.ticket || "").slice(0, 20), vehicle = String(body.vehicle || "your vehicle").slice(0, 60);
  const text = buildEstimateText({ shopName: data.settings.shopName, vehicle, ticket, priced, note: body.note });

  const id = randomBytes(9).toString("base64url");
  await createApproval({ id, ticket, phone_hash: phoneHash, phone_last4: to.slice(-4), total: priced.total, summary: text, status: "pending", created_at: Date.now() });
  try {
    const sent = await sendSms(cfg, to, text);
    if (sent && sent.sid) await setTwilioSid(id, sent.sid).catch(() => {});
  } catch (e) {
    await setStatus(id, "failed").catch(() => {});
    return res.status(502).json({ error: twilioErrorText(e) });
  }
  return res.status(200).json({ id, status: "pending", text, last4: to.slice(-4), total: priced.total });
}
