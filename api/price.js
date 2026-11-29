// POST /api/price · re-price an estimate the user edited in the ticket.
// Shop parts, labor and tax always come from shop data (same function as the agent's calculate_estimate).
// Special-order parts found on the web ("custom" lines) carry the price shown on the store page and are
// labelled "web price (unverified)".
import { getShopData } from "../lib/shopdata.js";
import { price, cleanEstimateInput } from "../lib/tools.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const data = await getShopData();
  return res.status(200).json(price(data, cleanEstimateInput(body), { allowCustom: true }));
}
