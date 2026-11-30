// Shop-OS Parts Finder · service worker.
// For each part the shop doesn't stock, it opens store searches in BACKGROUND tabs (never focused),
// keeps every job's tabs in its own collapsed tab group ("WO-123 · 2012 Harley 883"), reads product
// names / prices / links from the rendered page, and sends them back to the Shop-OS ticket.
// It never clicks "add to cart", never buys, never logs in, and skips any page showing a robot check.

const STORES = [
  { id: "revzilla", name: "RevZilla", url: q => `https://www.revzilla.com/search?query=${encodeURIComponent(q)}` },
  { id: "rmatv", name: "Rocky Mountain ATV/MC", url: q => `https://www.rockymountainatvmc.com/search?s=${encodeURIComponent(q)}` },
  { id: "ebay", name: "eBay Motors", url: q => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&_sacat=6028` },
  { id: "partzilla", name: "Partzilla (OEM)", url: q => `https://www.partzilla.com/search?q=${encodeURIComponent(q)}` },
  { id: "amazon", name: "Amazon", url: q => `https://www.amazon.com/s?k=${encodeURIComponent(q)}` }
];
const DEFAULT_STORES = ["revzilla", "rmatv", "ebay"];
const MAX_QUERIES = 4;
const sleep = ms => new Promise(r => setTimeout(r, ms));

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "LOOKUP" && sender.tab) lookup(msg, sender.tab).catch(err => {
    chrome.tabs.sendMessage(sender.tab.id, { type: "SHOPOS_RESULTS", requestId: msg.requestId, ticket: msg.ticket, error: String(err && err.message || err), results: [] });
  });
});

async function lookup({ ticket, vehicle, queries, requestId }, appTab) {
  const { enabled = DEFAULT_STORES } = await chrome.storage.sync.get("enabled");
  const stores = STORES.filter(s => enabled.includes(s.id));
  const qs = [...new Set((queries || []).map(q => String(q).trim()).filter(Boolean))].slice(0, MAX_QUERIES);
  if (!stores.length || !qs.length) throw new Error(!stores.length ? "No stores are turned on in the extension popup." : "Nothing to search for.");

  const jobs = [];
  for (const q of qs) for (const s of stores) {
    // index past the end = always open at the end of the tab bar, so new tabs never join some other tab group
    const tab = await chrome.tabs.create({ url: s.url(q), active: false, windowId: appTab.windowId, index: 10000 });
    jobs.push({ tab, q, store: s });
  }
  const groupId = await groupForJob(ticket, vehicle, appTab.windowId, jobs.map(j => j.tab.id));
  progress(appTab.id, requestId, ticket, `Searching ${stores.length} store${stores.length > 1 ? "s" : ""} for ${qs.length} part${qs.length > 1 ? "s" : ""} in tab group "${groupTitle(ticket, vehicle)}"…`);

  const results = await Promise.all(jobs.map(async j => {
    try {
      await waitComplete(j.tab.id, 25000);
      // Store pages draw their product grid with JavaScript after loading: keep checking for up to ~12 s.
      let result = { items: [] };
      for (let k = 0; k < 8; k++) {
        await sleep(1500);
        const [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId: j.tab.id }, func: extractProducts });
        result = r || result;
        if (result.blocked || (result.items && result.items.length >= 4)) break;
      }
      return { store: j.store.name, query: j.q, url: j.store.url(j.q), items: result.items || [], blocked: !!result.blocked };
    } catch (e) {
      return { store: j.store.name, query: j.q, url: j.store.url(j.q), items: [], error: String(e && e.message || e) };
    }
  }));
  if (groupId != null) chrome.tabGroups.update(groupId, { collapsed: true }).catch(() => {});
  chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_RESULTS", requestId, ticket, results });
}

const groupTitle = (ticket, vehicle) => `${ticket} · ${vehicle || ""}`.slice(0, 40);
async function groupForJob(ticket, vehicle, windowId, tabIds) {
  const { groups = {} } = await chrome.storage.session.get("groups");
  let existing = groups[ticket];
  if (existing != null) { try { await chrome.tabGroups.get(existing); } catch { existing = null; } }
  const groupId = await chrome.tabs.group(existing != null ? { groupId: existing, tabIds } : { tabIds, createProperties: { windowId } });
  await chrome.tabGroups.update(groupId, { title: groupTitle(ticket, vehicle), color: "blue", collapsed: false });
  groups[ticket] = groupId;
  await chrome.storage.session.set({ groups });
  return groupId;
}
function progress(tabId, requestId, ticket, text) { chrome.tabs.sendMessage(tabId, { type: "SHOPOS_PROGRESS", requestId, ticket, text }).catch(() => {}); }
function waitComplete(tabId, timeout) {
  return new Promise(resolve => {
    const done = () => { chrome.tabs.onUpdated.removeListener(fn); clearTimeout(t); resolve(); };
    const fn = (id, info) => { if (id === tabId && info.status === "complete") done(); };
    const t = setTimeout(done, timeout);
    chrome.tabs.onUpdated.addListener(fn);
    chrome.tabs.get(tabId).then(tab => { if (tab.status === "complete") done(); }).catch(done);
  });
}

// Runs INSIDE the store page. Reads what a person would see; never clicks anything.
function extractProducts() {
  const head = (document.title + " " + (document.body ? document.body.innerText.slice(0, 3000) : "")).toLowerCase();
  if (/captcha|are you a robot|not a robot|unusual traffic|verify you are human|access denied|pardon our interruption/.test(head)) return { blocked: true, items: [] };
  const items = [], seen = new Set();
  const push = (name, price, url, sku) => {
    name = String(name || "").replace(/\s+/g, " ").trim();
    if (name.length < 8 || !(price > 0) || price > 20000) return;
    const key = name.slice(0, 50).toLowerCase() + "|" + price;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ name: name.slice(0, 140), price: Math.round(price * 100) / 100, url: String(url || location.href).slice(0, 500), sku: sku ? String(sku).slice(0, 60) : "" });
  };
  // 1) Structured data (schema.org Product / ItemList) when the store provides it.
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const j = JSON.parse(s.textContent);
      for (const n of [].concat(j && j["@graph"] ? j["@graph"] : j)) {
        const list = n && n["@type"] === "ItemList" ? (n.itemListElement || []).map(x => x.item || x) : [n];
        for (const p of list) {
          if (!p || !/Product/.test(String(p["@type"]))) continue;
          const o = [].concat(p.offers || [])[0] || {};
          push(p.name, Number(o.price || o.lowPrice), p.url || o.url, p.sku || p.mpn);
        }
      }
    } catch {}
  }
  // 2) Rendered product cards: find small elements that show a price, then the nearest product link.
  const PRICE = /\$\s?(\d{1,5}(?:,\d{3})*\.\d{2})/;
  const priceEls = [...document.querySelectorAll("span,div,p,strong,b,ins")].filter(el => el.childElementCount <= 3 && el.textContent.length < 40 && PRICE.test(el.textContent));
  for (const el of priceEls) {
    if (items.length >= 12) break;
    let card = el;
    for (let i = 0; i < 7 && card && !card.querySelector("a[href]"); i++) card = card.parentElement;
    if (!card) continue;
    const links = [...card.querySelectorAll("a[href]")].filter(a => !/cart|login|signin|review/i.test(a.href));
    const a = links.find(x => (x.getAttribute("title") || x.textContent).trim().length > 12) || links[0];
    if (!a) continue;
    push(a.getAttribute("title") || a.getAttribute("aria-label") || a.textContent, Number(PRICE.exec(el.textContent)[1].replace(/,/g, "")), a.href);
  }
  return { blocked: false, items: items.slice(0, 10), title: document.title };
}
