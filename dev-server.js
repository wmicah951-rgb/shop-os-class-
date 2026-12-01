// Local preview without Vercel:  node dev-server.js   then open http://localhost:3000
// (PowerShell: $env:LLM_API_KEY="your-key"; node dev-server.js)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import chat from "./api/chat.js";
import shop from "./api/shop.js";
import priceApi from "./api/price.js";
import lab from "./api/lab.js";
import sms from "./api/sms.js";
import smsInbound from "./api/sms-inbound.js";
import workspace from "./api/workspace.js";
import geo from "./api/geo.js";
import vehicles from "./api/vehicles.js";

const ROUTES = [["/api/sms-inbound", smsInbound], ["/api/sms", sms], ["/api/chat", chat], ["/api/shop", shop], ["/api/price", priceApi], ["/api/lab", lab], ["/api/workspace", workspace], ["/api/geo", geo], ["/api/vehicles", vehicles]];
const root = join(dirname(fileURLToPath(import.meta.url)), "public");
const port = Number(process.env.PORT) || 3000;

http.createServer(async (req, res) => {
  const route = ROUTES.find(([p]) => req.url === p || req.url.startsWith(p + "?") || req.url.startsWith(p + "/"));
  if (route) {
    let raw = "";
    req.on("data", c => raw += c);
    req.on("end", async () => {
      const type = String(req.headers["content-type"] || "");
      if (type.includes("application/x-www-form-urlencoded")) req.body = Object.fromEntries(new URLSearchParams(raw));
      else { try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = raw; } }
      res.status = code => { res.statusCode = code; return res; };
      res.json = obj => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(obj)); return res; };
      res.send = text => { res.end(String(text)); return res; };
      try { await route[1](req, res); }
      catch (e) { console.error(e); if (!res.headersSent) res.status(500).json({ error: "Server error" }); }
    });
    return;
  }
  try {
    const html = await readFile(join(root, "index.html"));
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(html);
  } catch { res.statusCode = 404; res.end("Not found"); }
}).listen(port, () => console.log(`Shop-OS agent running at http://localhost:${port}`));
