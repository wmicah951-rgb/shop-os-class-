// Shop-OS Parts Finder · service worker.
// For each part the shop doesn't stock, it opens store searches in BACKGROUND tabs (never focused),
// keeps every job's tabs in its own tab group ("WO-123 · 2012 Harley 883"), reads product names,
// prices, part numbers and pickup / delivery times from the rendered page, and sends them back to
// the Shop-OS ticket. It never clicks "add to cart", never buys, never logs in, and skips any page
// showing a robot check. Local stores (AutoZone, O'Reilly, Walmart...) show pickup at the store
// nearest to this browser, exactly as a person would see it.

// group "online" = powersports / marketplace stores (searched with bike + part)
// group "local"  = stores with same-day pickup (searched with the part number found online, to cross-check it)
const STORES = [
  { id: "revzilla", group: "online", name: "RevZilla", url: q => `https://www.revzilla.com/search?query=${encodeURIComponent(q)}` },
  { id: "rmatv", group: "online", name: "Rocky Mountain ATV/MC", url: q => `https://www.rockymountainatvmc.com/search/go?w=${encodeURIComponent(q)}` },
  { id: "ebay", group: "online", name: "eBay Motors", url: q => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&_sacat=6028` },
  { id: "partzilla", group: "online", name: "Partzilla (OEM)", url: q => `https://www.partzilla.com/search?q=${encodeURIComponent(q)}` },
  { id: "motosport", group: "online", name: "MotoSport", url: q => `https://www.motosport.com/search?textsearch=${encodeURIComponent(q)}` },
  { id: "cyclegear", group: "online", name: "Cycle Gear", url: q => `https://www.cyclegear.com/search?query=${encodeURIComponent(q)}` },
  { id: "denniskirk", group: "online", name: "Dennis Kirk", url: q => `https://www.denniskirk.com/search.html?query=${encodeURIComponent(q)}` },
  { id: "amazon", group: "online", name: "Amazon", url: q => `https://www.amazon.com/s?k=${encodeURIComponent(q)}` },
  { id: "autozone", group: "local", name: "AutoZone", url: q => `https://www.autozone.com/searchresult?searchText=${encodeURIComponent(q)}` },
  { id: "oreilly", group: "local", name: "O'Reilly Auto Parts", url: q => `https://www.oreillyauto.com/search?q=${encodeURIComponent(q)}` },
  { id: "walmart", group: "local", name: "Walmart", url: q => `https://www.walmart.com/search?q=${encodeURIComponent(q)}` },
  { id: "advance", group: "local", name: "Advance Auto Parts", url: q => `https://shop.advanceautoparts.com/web/SearchResults?searchTerm=${encodeURIComponent(q)}` }
];
const DEFAULT_STORES = ["revzilla", "rmatv", "ebay", "partzilla", "autozone", "oreilly", "walmart"];
const MAX_QUERIES = 4;
const MAX_OPEN_TABS = 6; // at most this many store tabs open at once
const sleep = ms => new Promise(r => setTimeout(r, ms));

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "LOOKUP" && sender.tab) lookup(msg, sender.tab).catch(err => {
    chrome.tabs.sendMessage(sender.tab.id, { type: "SHOPOS_RESULTS", requestId: msg.requestId, ticket: msg.ticket, error: String(err && err.message || err), results: [] });
  });
});

async function enabledStores() {
  const { enabled, storesVersion = 1 } = await chrome.storage.sync.get(["enabled", "storesVersion"]);
  if (!Array.isArray(enabled)) return DEFAULT_STORES;
  if (storesVersion < 2) { // v1.3 added stores: switch the new defaults on once for people who saved a choice before
    const on = [...new Set([...enabled, "partzilla", "autozone", "oreilly", "walmart"])];
    await chrome.storage.sync.set({ enabled: on, storesVersion: 2 });
    return on;
  }
  return enabled;
}

async function lookup({ ticket, vehicle, queries, requestId, storeGroup, allStores }, appTab) {
  const enabled = allStores ? STORES.map(s => s.id) : await enabledStores(); // allStores: the "Test all stores" check in Shop-OS Settings
  const stores = STORES.filter(s => enabled.includes(s.id) && (!storeGroup || s.group === storeGroup));
  const qs = [...new Set((queries || []).map(q => String(q).trim()).filter(Boolean))].slice(0, MAX_QUERIES);
  if (!stores.length || !qs.length) {
    if (storeGroup === "local") return chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_RESULTS", requestId, ticket, results: [], closedTabs: 0, storeGroup });
    throw new Error(!stores.length ? "No stores are turned on in the extension popup." : "Nothing to search for.");
  }
  const work = [];
  for (const q of qs) for (const s of stores) work.push({ q, store: s });
  progress(appTab.id, requestId, ticket, `${storeGroup === "local" ? "Checking local pickup stores" : "Searching " + stores.length + " store" + (stores.length > 1 ? "s" : "")} for ${qs.length} part${qs.length > 1 ? "s" : ""} in tab group "${groupTitle(ticket, vehicle)}"…`);

  const results = [];
  let closed = 0, next = 0;
  async function worker() {
    while (next < work.length) {
      const j = work[next++];
      const tab = await chrome.tabs.create({ url: j.store.url(j.q), active: false, windowId: appTab.windowId, index: 10000 });
      await groupForJob(ticket, vehicle, appTab.windowId, [tab.id]).catch(() => {});
      const r = await searchOne(tab.id, j.store, j.q);
      results.push(r);
      // always close: blocked stores are listed in the ticket with a link to open them by hand
      await chrome.tabs.remove(tab.id).catch(() => {}); closed++;
      progress(appTab.id, requestId, ticket, `Read ${results.length} of ${work.length} store searches…`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_OPEN_TABS, work.length) }, worker));
  chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_RESULTS", requestId, ticket, results, closedTabs: closed, storeGroup: storeGroup || "" });
}

/** Load one store search, read it; if the search URL is dead (404) use the store's own search box. */
async function searchOne(tabId, store, q) {
  const base = { store: store.name, storeId: store.id, group: store.group, query: q, url: store.url(q) };
  try {
    let result = await readTab(tabId);
    if (result.notFound || (!result.blocked && !result.items.length && !result.noResults)) {
      // the store changed its search address: type the search into its own search box instead
      await chrome.tabs.update(tabId, { url: new URL(store.url(q)).origin + "/" });
      await waitComplete(tabId, 20000); await sleep(1500);
      const [{ result: typed }] = await chrome.scripting.executeScript({ target: { tabId }, func: typeSearch, args: [q] });
      if (typed) {
        await sleep(1000); await waitComplete(tabId, 20000);
        const again = await readTab(tabId);
        if (again.items.length || again.blocked) { result = again; base.url = (await chrome.tabs.get(tabId)).url || base.url; base.viaSearchBox = true; }
      }
    }
    return { ...base, items: result.items || [], blocked: !!result.blocked, notFound: !!result.notFound && !(result.items || []).length, storeLine: result.storeLine || "", nearZip: result.nearZip || "" };
  } catch (e) {
    return { ...base, items: [], error: String(e && e.message || e) };
  }
}
async function readTab(tabId) {
  await waitComplete(tabId, 25000);
  // Store pages draw their product grid with JavaScript after loading: keep checking for up to ~12 s.
  let result = { items: [] };
  for (let k = 0; k < 8; k++) {
    await sleep(1500);
    const [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, func: extractProducts });
    result = r || result;
    if (result.blocked || result.notFound || (result.items && result.items.length >= 4)) break;
  }
  return result;
}

// Runs INSIDE the store's home page: put the search in the site's own search box and submit it. Never clicks anything else.
function typeSearch(q) {
  const inputs = [...document.querySelectorAll('input[type="search"], input[name="q"], input[name="query"], input[name="search"], input[name="searchText"], input[name="s"], input[name="w"], input[name="k"], input[name="keyword"], input[name="textsearch"], input[placeholder*="earch" i]')]
    .filter(i => i.offsetParent !== null || i.getClientRects().length);
  const box = inputs[0];
  if (!box) return false;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  box.focus(); setter.call(box, q);
  box.dispatchEvent(new Event("input", { bubbles: true })); box.dispatchEvent(new Event("change", { bubbles: true }));
  const form = box.closest("form");
  box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
  if (form) { setTimeout(() => { try { form.requestSubmit ? form.requestSubmit() : form.submit(); } catch {} }, 300); }
  return true;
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
  const bodyText = document.body ? document.body.innerText : "";
  const head = (document.title + " " + bodyText.slice(0, 3000)).toLowerCase();
  if (/captcha|are you a robot|not a robot|unusual traffic|verify you are human|access denied|pardon our interruption|press & hold/.test(head)) return { blocked: true, items: [] };
  const notFound = /\b404\b|page not found|isn.t here anymore|page (you requested )?(cannot|can.t) be found/i.test(document.title + " " + bodyText.slice(0, 800));
  const noResults = /\b0 results|no results (found|for)|no products (were )?found|did not match any|couldn.t find any (results|products)|no matches for/i.test(bodyText.slice(0, 6000));
  const items = [], seen = new Set();
  const flat = s => String(s || "").replace(/\s*\n+\s*/g, " | ").replace(/\s+/g, " ").trim();
  // "$12.99", "THE PRICE OF THIS ITEM IS: 6 DOLLARS AND 49 CENTS", "$ | 6 | 49" (AutoZone), "16.99 Each" (O'Reilly)
  const priceIn = s => {
    let m = /\$\s?(\d{1,5}(?:,\d{3})*\.\d{2})/.exec(s); if (m) return Number(m[1].replace(/,/g, ""));
    m = /(\d{1,5}) DOLLARS? AND (\d{1,2}) CENTS?/i.exec(s); if (m) return Number(m[1]) + Number(m[2]) / 100;
    m = /\$\s*\|\s*(\d{1,5})\s*\|\s*(\d{2})\b/.exec(s); if (m) return Number(m[1] + "." + m[2]);
    m = /\b(\d{1,5}\.\d{2})\s*(?:each|ea\b|\/ea)/i.exec(s); if (m) return Number(m[1]);
    return 0;
  };
  const PN = /(?:mfr\.?\s*part|manufacturer part|part|mpn|model|item|line)\s*(?:#|no\.?|number)\s*:?\s*\|?\s*([A-Z0-9][A-Z0-9\-\/.]{2,24})/i;
  const AVAIL = /(\(?\d{1,3}(?:\.\d)? ?mi(?:les)?\)? away|pick ?up (?:today|tomorrow|in store|by [^|]{0,25}|at [^|]{0,45}|available[^|]{0,30})|in stock at [^|]{0,45}|ready (?:for pickup )?(?:today|tomorrow|in [^|]{0,20})|same[- ]day (?:delivery|pickup)[^|]{0,30}|free next day delivery[^|]{0,20}|(?:arrives|deliver(?:y|ed)? by|delivery by|get it(?: by)?)[^|]{0,30}|ships? (?:today|tomorrow|in [^|]{0,15}))/gi;
  const cardInfo = card => {
    if (!card) return { avail: [], partNo: "" };
    const t = flat(card.innerText).slice(0, 900);
    const avail = [...new Set((t.match(AVAIL) || []).map(x => x.trim().replace(/\s*\|.*$/, "")))].slice(0, 3);
    const pn = PN.exec(t);
    return { avail, partNo: pn ? pn[1].replace(/[.\/-]+$/, "") : "", text: t };
  };
  // the biggest box around a product link that still holds only that one product
  const bigCard = a => {
    let c = a;
    for (let i = 0; i < 10; i++) {
      const p = c.parentElement; if (!p || p === document.body) break;
      const names = new Set([...p.querySelectorAll("a[href]")].map(x => x.textContent.trim()).filter(x => x.length > 15));
      if (names.size > 1 || p.innerText.length > 1500) break;
      c = p;
    }
    return c;
  };
  const push = (name, price, url, sku, info) => {
    name = String(name || "").replace(/opens in a new (window|tab)( or (tab|window|ta\S*))?/gi, " ").replace(/^\s*(new listing|sponsored)\s*/i, "")
      .replace(/\$\s?\d[\d,]*(\.\d{2})?(\s*-\s*\$\s?\d[\d,]*(\.\d{2})?)?/g, " ").replace(/\s+/g, " ").trim();
    if (name.length < 8 || !(price > 0) || price > 20000) return;
    const key = name.slice(0, 50).toLowerCase() + "|" + price;
    if (seen.has(key)) return;
    seen.add(key);
    info = info || {};
    items.push({ name: name.slice(0, 140), price: Math.round(price * 100) / 100, url: String(url || location.href).slice(0, 500), sku: sku ? String(sku).slice(0, 60) : "", partNo: String(info.partNo || "").slice(0, 30), avail: info.avail || [] });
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
          push(p.name, Number(o.price || o.lowPrice), p.url || o.url, p.sku || p.mpn, { partNo: p.mpn || "" });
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
    push(a.getAttribute("title") || a.getAttribute("aria-label") || a.textContent, Number(PRICE.exec(el.textContent)[1].replace(/,/g, "")), a.href, "", cardInfo(bigCard(a)));
  }
  // 3) Cards whose price is split up or has no "$" (AutoZone "$ 6 49", O'Reilly "16.99 Each"): start from product links.
  if (items.length < 4) {
    const links = [...document.querySelectorAll("a[href]")].filter(a => { const t = a.textContent.trim(); return t.length > 15 && t.length < 220 && !/cart|login|sign ?in|review|account|help|shipping/i.test(a.href + " " + t); });
    for (const a of links) {
      if (items.length >= 12) break;
      const card = bigCard(a), info = cardInfo(card), price = priceIn(info.text || "");
      if (price) push(a.getAttribute("title") || a.textContent, price, a.href, "", info);
    }
  } else {
    // fill in part numbers / pickup for JSON-LD items from their card on the page, when we can find it
    for (const it of items) if (!it.avail.length || !it.partNo) {
      const a = [...document.querySelectorAll("a[href]")].find(x => x.textContent.trim().slice(0, 40) === it.name.slice(0, 40));
      if (a) { const info = cardInfo(bigCard(a)); if (!it.avail.length) it.avail = info.avail; if (!it.partNo) it.partNo = info.partNo; }
    }
  }
  // the store's own "your store" line (e.g. "232 Ralph D Abernathy Blvd · OPEN until 9:00 PM") for pickup stores
  const storeLine = (/(?:my store|your store|pick ?up at|shopping at)[:\s|]*([^|\n]{6,60})/i.exec(flat(bodyText.slice(0, 4000))) || [])[1] || "";
  // the area the store site thinks this browser is in ("Atlanta, 30310"): used as the default spot for pickup distances
  const zm = /([A-Z][A-Za-z.' -]{2,30}),\s*(?:[A-Z]{2}\s+)?(\d{5})/.exec(bodyText.slice(0, 2500));
  return { blocked: false, notFound, noResults: noResults && !items.length, items: items.slice(0, 10), title: document.title, storeLine: storeLine.trim(), nearZip: zm ? zm[2] : "" };
}

// ---------- "Add from link": read one product page the person pasted, then close the tab ----------
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "PRODUCT" && sender.tab) readProduct(msg, sender.tab).catch(err => {
    chrome.tabs.sendMessage(sender.tab.id, { type: "SHOPOS_PRODUCT", requestId: msg.requestId, ticket: msg.ticket, url: msg.url, error: String(err && err.message || err) });
  });
});
async function readProduct({ url, ticket, requestId }, appTab) {
  let u;
  try { u = new URL(url); } catch { throw new Error("That isn't a valid link."); }
  if (u.protocol !== "https:") throw new Error("Only https:// store links can be read.");
  const tab = await chrome.tabs.create({ url: u.href, active: false, windowId: appTab.windowId, index: 10000 });
  try {
    await waitComplete(tab.id, 25000);
    let product = null;
    for (let k = 0; k < 6; k++) {
      await sleep(1200);
      try {
        const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractProductPage });
        product = result;
      } catch {
        throw new Error(`The Parts Finder isn't allowed to read ${u.hostname}. Type the name and price by hand (the link is filled in for you).`);
      }
      if (product && (product.blocked || product.price > 0)) break;
    }
    chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_PRODUCT", requestId, ticket, url: u.href, product });
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}
// Runs INSIDE the product page. Reads the name and price a person would see; never clicks anything.
function extractProductPage() {
  const head = (document.title + " " + (document.body ? document.body.innerText.slice(0, 3000) : "")).toLowerCase();
  if (/captcha|are you a robot|not a robot|unusual traffic|verify you are human|access denied|pardon our interruption/.test(head)) return { blocked: true };
  let name = "", price = 0, sku = "";
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const j = JSON.parse(s.textContent);
      for (const n of [].concat(j && j["@graph"] ? j["@graph"] : j)) {
        if (!n || !/Product/.test(String(n["@type"]))) continue;
        name = name || n.name; sku = sku || n.sku || n.mpn || "";
        const o = [].concat(n.offers || [])[0] || {};
        const p = Number(o.price || o.lowPrice || (o.priceSpecification && o.priceSpecification.price));
        if (p > 0 && !price) price = p;
      }
    } catch {}
  }
  const meta = sel => { const el = document.querySelector(sel); return el ? (el.getAttribute("content") || el.textContent || "").trim() : ""; };
  if (!price) price = Number(meta('meta[property="product:price:amount"]') || meta('meta[property="og:price:amount"]') || meta('[itemprop="price"]')) || 0;
  if (!price) {
    const m = /\$\s?(\d{1,5}(?:,\d{3})*\.\d{2})/.exec(((document.querySelector("main") || document.body || {}).innerText || "").slice(0, 6000));
    if (m) price = Number(m[1].replace(/,/g, ""));
  }
  if (!name) name = meta('meta[property="og:title"]') || ((document.querySelector("h1") || {}).textContent || "") || document.title;
  return { blocked: false, name: String(name).replace(/\s+/g, " ").trim().slice(0, 140), price: Math.round(price * 100) / 100, sku: String(sku).slice(0, 60), site: location.hostname.replace(/^www\./, "") };
}
