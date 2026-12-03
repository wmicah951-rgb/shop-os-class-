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
  { id: "denniskirk", group: "online", name: "Dennis Kirk", url: q => `https://www.denniskirk.com/search?query=${encodeURIComponent(q)}` },
  { id: "amazon", group: "online", name: "Amazon", url: q => `https://www.amazon.com/s?k=${encodeURIComponent(q)}` },
  { id: "autozone", group: "local", name: "AutoZone", url: q => `https://www.autozone.com/searchresult?searchText=${encodeURIComponent(q)}` },
  { id: "oreilly", group: "local", name: "O'Reilly Auto Parts", url: q => `https://www.oreillyauto.com/search?q=${encodeURIComponent(q)}` },
  { id: "walmart", group: "local", name: "Walmart", url: q => `https://www.walmart.com/search?q=${encodeURIComponent(q)}` },
  { id: "advance", group: "local", name: "Advance Auto Parts", url: q => `https://shop.advanceautoparts.com/web/SearchResults?searchTerm=${encodeURIComponent(q)}` }
];
const DEFAULT_STORES = ["revzilla", "rmatv", "ebay", "partzilla", "autozone", "oreilly", "walmart"];
const MAX_QUERIES = 4;
const MAX_OPEN_TABS = 4; // a few reusable tabs per search: each moves from store to store, then closes
const FIRST_TIER = ["ebay", "revzilla", "rmatv"]; // fastest, best-fitment stores go first; the rest only if no strong match yet
const skipped = new Map(); // requestId -> Set of queries Shop-OS already has a strong match for
chrome.runtime.onMessage.addListener(msg => {
  if (msg && msg.type === "SKIP" && msg.requestId) { const set = skipped.get(msg.requestId) || new Set(); (msg.queries || []).forEach(q => set.add(q)); skipped.set(msg.requestId, set); }
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Never let one stuck store page freeze a search: give up on it after `ms`. */
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);
const runIn = (tabId, func, args) => withTimeout(chrome.scripting.executeScript({ target: { tabId }, func, args: args || [] }), 6000, [{ result: null }]);

// ── Tab housekeeping. Every tab this extension opens is recorded and closed when its work ends, even if a store page
// breaks the search. A sweep also closes tabs a stopped worker left behind and old store tabs in a job's tab group.
// Only ONE tab is ever kept: the Shop-OS cart tab, left on the store's cart page for a person to check out.
const liveTabs = new Set(); // tabs a running search or cart fill is using right now
let ownLock = Promise.resolve();
const editOwn = fn => (ownLock = ownLock.then(async () => { const { ownTabs = {} } = await chrome.storage.session.get("ownTabs"); fn(ownTabs); await chrome.storage.session.set({ ownTabs }); }).catch(() => {}));
async function openTab(windowId, kind) {
  const tab = await chrome.tabs.create({ url: "about:blank", active: false, windowId, index: 10000 });
  liveTabs.add(tab.id); await editOwn(o => { o[tab.id] = kind; });
  return tab;
}
async function closeTab(id) {
  liveTabs.delete(id);
  await chrome.tabs.remove(id).catch(() => {});
  await editOwn(o => { delete o[id]; });
}
const STORE_HOSTS = ["revzilla.com", "rockymountainatvmc.com", "ebay.com", "partzilla.com", "motosport.com", "cyclegear.com", "denniskirk.com", "amazon.com", "autozone.com", "oreillyauto.com", "walmart.com", "advanceautoparts.com"];
const isStorePage = u => { if (!u || u === "about:blank") return true; try { const h = new URL(u).hostname; return STORE_HOSTS.some(s => h === s || h.endsWith("." + s)); } catch { return false; } };
async function sweepTabs(windowId) {
  const { ownTabs = {}, cartTab, fitTabs = {} } = await chrome.storage.session.get(["ownTabs", "cartTab", "fitTabs"]);
  const keep = new Set(Object.values(fitTabs).flat());   // part pages opened for a fit check stay open for the person
  for (const id of Object.keys(ownTabs).map(Number)) if (!liveTabs.has(id) && id !== cartTab && !keep.has(id)) await closeTab(id);
  if (windowId == null) return;
  // store tabs in a job's tab group ("WO-123 · …") that nothing is using: left by an older version or a stopped search.
  // The tab you're looking at and pages on other sites are never closed.
  const groups = (await chrome.tabGroups.query({ windowId }).catch(() => [])).filter(g => /^WO-\d+ · /.test(g.title || ""));
  for (const g of groups) for (const t of await chrome.tabs.query({ groupId: g.id }).catch(() => []))
    if (!liveTabs.has(t.id) && t.id !== cartTab && !keep.has(t.id) && !t.active && isStorePage(t.pendingUrl || t.url)) await chrome.tabs.remove(t.id).catch(() => {});
}

// ---------- "Check parts fit": open each suggested part's store page in the job's tab group, waiting for the person ----------
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "OPEN" && sender.tab) openForFit(msg, sender.tab).catch(err => {
    chrome.tabs.sendMessage(sender.tab.id, { type: "SHOPOS_OPENED", requestId: msg.requestId, ticket: msg.ticket, opened: 0, error: String(err && err.message || err) }).catch(() => {});
  });
});
async function openForFit({ ticket, vehicle, urls, requestId }, appTab) {
  const list = [...new Set((urls || []).filter(u => { try { return new URL(u).protocol === "https:"; } catch { return false; } }))].slice(0, 8);
  const { fitTabs = {} } = await chrome.storage.session.get("fitTabs");
  for (const id of fitTabs[ticket] || []) await chrome.tabs.remove(id).catch(() => {});   // the last check's pages: replace them
  const ids = [];
  for (const url of list) { const tab = await chrome.tabs.create({ url, windowId: appTab.windowId, active: false, index: appTab.index + 1 + ids.length }); ids.push(tab.id); }
  fitTabs[ticket] = ids; await chrome.storage.session.set({ fitTabs });
  if (ids.length) await groupForJob(ticket, vehicle, appTab.windowId, ids).catch(() => {});
  chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_OPENED", requestId, ticket, opened: ids.length }).catch(() => {});
}
chrome.tabs.onRemoved.addListener(async id => {   // forget fit-check tabs the person closes
  const { fitTabs } = await chrome.storage.session.get("fitTabs"); if (!fitTabs) return;
  let changed = false; for (const k of Object.keys(fitTabs)) { const n = fitTabs[k].filter(x => x !== id); if (n.length !== fitTabs[k].length) { fitTabs[k] = n; changed = true; } }
  if (changed) await chrome.storage.session.set({ fitTabs });
});
sweepTabs().catch(() => {}); // a fresh worker has no running searches: close anything a stopped one left open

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

async function lookup({ ticket, vehicle, queries, requestId, storeGroup, allStores, storeIds }, appTab) {
  await sweepTabs(appTab.windowId).catch(() => {});
  // storeIds: "Put all parts in one cart" searches only the stores already on the job's order list
  const only = Array.isArray(storeIds) && storeIds.length ? storeIds : null;
  const enabled = only || (allStores ? STORES.map(s => s.id) : await enabledStores()); // allStores: the "Test all stores" check in Shop-OS Settings
  const stores = STORES.filter(s => enabled.includes(s.id) && (only || !storeGroup || s.group === storeGroup));
  const qs = [...new Set((queries || []).map(q => String(q).trim()).filter(Boolean))].slice(0, MAX_QUERIES);
  if (!stores.length || !qs.length) {
    if (storeGroup === "local") return chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_RESULTS", requestId, ticket, results: [], closedTabs: 0, storeGroup });
    throw new Error(!stores.length ? "No stores are turned on in the extension popup." : "Nothing to search for.");
  }
  const work = [];
  const tier = s => FIRST_TIER.includes(s.id) ? 0 : 1;
  for (const t of [0, 1]) for (const q of qs) for (const s of stores) if (tier(s) === t) work.push({ q, store: s });
  progress(appTab.id, requestId, ticket, `${storeGroup === "local" ? "Checking local pickup stores" : "Searching " + stores.length + " store" + (stores.length > 1 ? "s" : "")} for ${qs.length} part${qs.length > 1 ? "s" : ""} in tab group "${groupTitle(ticket, vehicle)}"…`);

  const results = [];
  let closed = 0, next = 0;
  // open the worker tabs together and group them in ONE call, so a job never gets more than one tab group
  const n = Math.min(MAX_OPEN_TABS, work.length), tabs = [];
  for (let i = 0; i < n; i++) tabs.push(await openTab(appTab.windowId, "search"));
  await groupForJob(ticket, vehicle, appTab.windowId, tabs.map(t => t.id)).catch(() => {});
  const t0 = Date.now();
  // second-tier stores for a part wait until the fast stores have answered for it (and Shop-OS had a moment to say "skip")
  const t1Left = {}, t1Done = {}, taken = new Array(work.length).fill(false);
  for (const j of work) if (tier(j.store) === 0) t1Left[j.q] = (t1Left[j.q] || 0) + 1;
  const ready = j => tier(j.store) === 0 || (!t1Left[j.q] && Date.now() - (t1Done[j.q] || 0) >= 700);
  async function nextJob() {
    for (;;) {
      const sk = skipped.get(requestId) || new Set();
      let any = false;
      for (let i = 0; i < work.length; i++) {
        if (taken[i]) continue;
        if (sk.has(work[i].q)) { taken[i] = true; continue; } // Shop-OS already has a strong match for this part
        any = true;
        if (ready(work[i])) { taken[i] = true; return work[i]; }
      }
      if (!any) return null;
      await sleep(200);
    }
  }
  async function worker(tabId) {
    try { for (let j = await nextJob(); j; j = await nextJob()) {
      progress(appTab.id, requestId, ticket, `Checking ${j.store.name}…`);
      await withTimeout(navigate(tabId, j.store.url(j.q)), 5000);
      const r = await withTimeout(searchOne(tabId, j.store, j.q), 35000, { store: j.store.name, storeId: j.store.id, group: j.store.group, query: j.q, url: j.store.url(j.q), items: [], error: "The store page didn't answer in time" });
      results.push(r);
      if (tier(j.store) === 0 && --t1Left[j.q] === 0) t1Done[j.q] = Date.now();
      // send each store's listings as soon as they're read, so the ticket fills in right away
      chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_PARTIAL", requestId, ticket, result: r, seconds: Math.round((Date.now() - t0) / 1000) }).catch(() => {});
    } } finally {
      // always close, even if a store page broke the search: blocked stores are listed in the ticket with a link to open them by hand
      await closeTab(tabId); closed++;
    }
  }
  await Promise.allSettled(tabs.map(t => worker(t.id)));
  skipped.delete(requestId);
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
      const [{ result: typed }] = await runIn(tabId, typeSearch, [q]);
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
  await waitComplete(tabId, 9000); // don't wait for every ad and tracker to finish
  // Store pages draw their product grid with JavaScript after loading: check often, stop as soon as listings show up.
  let result = { items: [] }, fails = 0;
  for (let k = 0; k < 11; k++) {
    await sleep(k === 0 ? 500 : 800);
    let r = null;
    try { [{ result: r }] = await runIn(tabId, extractProducts); } catch { r = null; }
    if (!r) { if (++fails >= 2) break; continue; } // the page isn't answering: move on to the next store
    fails = 0;
    result = r;
    const n = (result.items || []).length;
    if (result.blocked || result.notFound || result.productPage || n >= 5 || (n >= 2 && k >= 3) || (result.noResults && k >= 2)) break;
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
/** Move a reused tab to a new page and wait until the NEW page starts loading (so we never read the old one). */
async function navigate(tabId, url) {
  await chrome.tabs.update(tabId, { url });
  for (let i = 0; i < 20; i++) { const t = await chrome.tabs.get(tabId).catch(() => null); if (!t || t.status === "loading" || (t.pendingUrl || t.url || "").startsWith(url.slice(0, 30))) break; await sleep(100); }
}
// one job = one tab group: calls for the same ticket run one after another, never in parallel
const groupLocks = new Map();
function groupForJob(ticket, vehicle, windowId, tabIds) {
  const run = (groupLocks.get(ticket) || Promise.resolve()).then(() => groupForJobNow(ticket, vehicle, windowId, tabIds));
  groupLocks.set(ticket, run.catch(() => null));
  return run;
}
async function groupForJobNow(ticket, vehicle, windowId, tabIds) {
  const { groups = {} } = await chrome.storage.session.get("groups");
  let existing = groups[ticket];
  if (existing != null) { try { await chrome.tabGroups.get(existing); } catch { existing = null; } }
  if (existing == null) { // same title already in this window (e.g. after a reload): reuse it
    const same = (await chrome.tabGroups.query({ windowId }).catch(() => [])).find(g => g.title === groupTitle(ticket, vehicle));
    if (same) existing = same.id;
  }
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
    const t = flat(card.innerText).slice(0, card === document.body || card.tagName === "MAIN" ? 6000 : 900);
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
    if (/^(check other stores|typical|list price|was |save |see (all|more|details|options)|view (details|all|cart)|compare|add to|shop on ebay|sponsored|\d+ year|limited warranty|free (shipping|delivery|pickup)|ships|pick ?up|in stock|out of stock|more (buying )?options|similar|related)/i.test(name) || /warranty$|30-day low|price history/i.test(name)) return;
    const key = name.slice(0, 50).toLowerCase() + "|" + price;
    if (seen.has(key)) return;
    seen.add(key);
    info = info || {};
    items.push({ name: name.slice(0, 140), price: Math.round(price * 100) / 100, url: String(url || location.href).slice(0, 500), sku: sku ? String(sku).slice(0, 60) : "", partNo: String(info.partNo || "").slice(0, 30), avail: info.avail || [] });
  };
  // 0) The store jumped straight to ONE product page (AutoZone, O'Reilly, Walmart do this for an exact part number):
  //    read the title, price, part number and pickup box from the whole page.
  const h1 = document.querySelector("h1");
  if (h1 && /\/(p|dp|ip|itm|detail|details|product|products)\//i.test(location.pathname)) {
    const main = flat((document.querySelector("main") || document.body).innerText).slice(0, 6000);
    let price = 0, pname = h1.innerText.trim(), mpn = "";
    for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) { try { for (const n of [].concat(JSON.parse(sc.textContent))) { if (n && /Product/.test(String(n["@type"]))) { const o = [].concat(n.offers || [])[0] || {}; price = price || Number(o.price || o.lowPrice) || 0; mpn = mpn || n.mpn || ""; pname = pname || n.name; } } } catch {} }
    if (!price) { const m = document.querySelector('[itemprop="price"]'); price = m ? Number(m.getAttribute("content") || m.textContent.replace(/[^\d.]/g, "")) || 0 : 0; }
    if (!price) price = priceIn(main);
    const info = cardInfo(document.querySelector("main") || document.body);
    push(pname, price, location.href, mpn, { partNo: mpn || info.partNo, avail: info.avail });
    if (items.length) {
      const storeLine = (/(?:my store|your store|pick ?up at|shopping at)[:\s|]*([^|\n]{6,60})/i.exec(flat(bodyText.slice(0, 4000))) || [])[1] || "";
      const zm = /\b([A-Z][A-Za-z.' -]{2,30}),\s*(?:[A-Z]{2}\s+)?(\d{5})\b/.exec(bodyText.slice(0, 2500));
      return { blocked: false, notFound: false, noResults: false, items, title: document.title, storeLine: storeLine.trim(), nearZip: zm ? zm[2] : "", productPage: true };
    }
  }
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
  const zm = /\b([A-Z][A-Za-z.' -]{2,30}),\s*(?:[A-Z]{2}\s+)?(\d{5})\b/.exec(bodyText.slice(0, 2500));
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
  await sweepTabs(appTab.windowId).catch(() => {});
  const tab = await openTab(appTab.windowId, "product");
  try {
    await chrome.tabs.update(tab.id, { url: u.href });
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
    await closeTab(tab.id);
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

// ---------- "Add all to cart": one click in Shop-OS puts every part from the same store in that store's cart ----------
// Only runs when a person clicks the button in the ticket. It adds to the cart and stops there: it never checks out,
// never clicks "buy now" or "place order", never fills payment or address. The person reviews the cart and orders.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "CART" && sender.tab) fillCart(msg, sender.tab).catch(err => {
    chrome.tabs.sendMessage(sender.tab.id, { type: "SHOPOS_CART", requestId: msg.requestId, ticket: msg.ticket, error: String(err && err.message || err), items: [] });
  });
});
async function fillCart({ ticket, vehicle, store, items, requestId }, appTab) {
  const list = (Array.isArray(items) ? items : []).slice(0, 10).map(i => ({ url: String(i.url || ""), qty: Math.min(20, Math.max(1, Math.round(Number(i.qty) || 1))), name: String(i.name || "").slice(0, 120) }))
    .filter(i => { try { return new URL(i.url).protocol === "https:"; } catch { return false; } });
  if (!list.length) throw new Error("No store links to add.");
  const host = new URL(list[0].url).hostname;
  if (list.some(i => new URL(i.url).hostname !== host)) throw new Error("All parts in one cart must come from the same store.");
  await sweepTabs(appTab.windowId).catch(() => {});
  // Amazon has a documented multi-item cart link: one page, the person confirms there
  const asins = list.map(i => (/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/.exec(i.url) || [])[1]);
  if (/amazon\.com$/.test(host) && asins.every(Boolean)) {
    const u = "https://www.amazon.com/gp/aws/cart/add.html?" + asins.map((a, k) => `ASIN.${k + 1}=${a}&Quantity.${k + 1}=${list[k].qty}`).join("&");
    const ct = await cartTabFor(ticket, host, appTab.windowId);
    await navigate(ct.id, u); await chrome.tabs.update(ct.id, { active: true });
    return chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_CART", requestId, ticket, store, items: list.map(i => ({ name: i.name, ok: true, note: "Confirm on Amazon's page" })), opened: true });
  }
  // ONE cart tab for Shop-OS: every store and every job reuses it, so cart pages never pile up in new tabs
  const tab = await cartTabFor(ticket, host, appTab.windowId);
  await groupForJob(ticket, vehicle, appTab.windowId, [tab.id]).catch(() => {});
  const out = [];
  for (const [k, it] of list.entries()) {
    progress(appTab.id, requestId, ticket, `Adding ${k + 1} of ${list.length} to the ${store} cart…`);
    await navigate(tab.id, it.url); await waitComplete(tab.id, 25000); await sleep(2500);
    let r = { ok: false, note: "Couldn't find an Add to cart button" };
    for (let tries = 0; tries < 3 && !r.ok; tries++) {
      try { const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: addToCart, args: [it.qty] }); r = result || r; } catch (e) { r = { ok: false, note: "This store page can't be read by the extension" }; break; }
      if (r.needsChoice || r.blocked) break;
      if (!r.ok) await sleep(1500);
    }
    // wait for the store to confirm; a "pick your bike / add to cart anyway" drawer (RevZilla) is answered with "anyway",
    // because Shop-OS already matched the part to the job's bike and a person checks fit on the ticket
    if (r.ok && !r.already) {
      try { const [{ result: c }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: confirmCart, args: [r.cartCount == null ? -1 : r.cartCount] }); if (c) { r.confirmed = c.confirmed; if (c.anyway) r.note = "Added to cart (the store asked for a bike; added it anyway, fit is checked in Shop-OS)"; if (c.declined) r.note = "Added to cart (said no thanks to the store's protection plan)"; } } catch {}
      await sleep(1000); // let the store save the cart before the next page loads
    }
    out.push({ name: it.name, url: it.url, ...r });
    if (r.needsChoice || r.blocked) break; // leave that page open for the person
  }
  // finish on the store's cart page, so the person sees every part together and checks out themselves
  const stuck = out.some(r => r.needsChoice || r.blocked), cartUrl = cartPageFor(host);
  if (!stuck && cartUrl && out.some(r => r.ok)) {
    await navigate(tab.id, cartUrl).catch(() => {}); await waitComplete(tab.id, 20000).catch(() => {}); await sleep(2000);
    // check every part really is in the cart: a click the store ignored must not show as "added"
    try {
      const [{ result: found }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: cartPageHas, args: [out.map(o => o.name)] });
      if (Array.isArray(found) && found.some(Boolean)) out.forEach((o, k) => { if (o.ok && !found[k]) { o.ok = false; o.note = "Not in the cart after adding: open the part's page and add it by hand"; } else if (o.ok) o.inCart = true; });
      // the cart page shows none of the parts: the store did not take the clicks (never report a part as added on a hunch)
      else if (Array.isArray(found)) out.forEach(o => { if (o.ok) { o.ok = false; o.note = "Not in the store's cart after adding (the store didn't take it): open the part's page and add it by hand"; } });
    } catch {}
  } else out.forEach(o => { if (o.ok && o.confirmed === false) o.note = "Clicked Add to cart, but the store didn't confirm it: check the cart"; });
  await chrome.tabs.update(tab.id, { active: true });
  chrome.tabs.sendMessage(appTab.id, { type: "SHOPOS_CART", requestId, ticket, store, items: out, opened: true, cartPage: !stuck && !!cartUrl });
}
// Runs INSIDE the product page right after "Add to cart" was clicked: waits up to 8 s for the store's confirmation.
// If the store asks to pick a vehicle first, it clicks "Add to cart anyway". It never clicks checkout / buy.
async function confirmCart(countBefore) {
  const NEVER = /buy (it )?now|checkout|check out|place order|pay now|1-click|one-click/i;
  const visible = el => !!(el.offsetParent || el.getClientRects().length) && !el.disabled;
  const count = () => { for (const el of document.querySelectorAll('a[href*="cart" i], [class*="cart" i][class*="count" i], [aria-label*="cart" i]')) { const m = /(\d+)/.exec((el.getAttribute("aria-label") || "") + " " + (el.innerText || "")); if (m && visible(el)) return Number(m[1]); } return -1; };
  let anyway = false, declined = false;
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 500));
    if (!anyway) {
      // RevZilla's "ADD TO CART ANYWAY" is a <span class="ui-button">, so look at button-like spans/divs too (exact text only)
      const b = [...document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"], span, div')].filter(visible).find(x => { const t = (x.innerText || x.value || x.getAttribute("aria-label") || "").trim(); return t.length < 40 && /^(add to (cart|bag) anyway|add anyway|continue (to|with) add|yes,? add to cart)$/i.test(t) && !NEVER.test(t); });
      if (b) { b.click(); anyway = true; continue; }
    }
    // A protection-plan / add-on offer that has to be answered before the part goes in the cart (eBay's "Additional
    // service" pop-up lives in a shadow root). Pick the "no thanks" choice, then Proceed. Never choose a paid plan:
    // if no decline choice can be found, leave it for a person.
    if (!declined) {
      const roots = [document]; (function collect(r) { for (const el of r.querySelectorAll("*")) if (el.shadowRoot) { roots.push(el.shadowRoot); collect(el.shadowRoot); } })(document);
      const UPSELL = /protection plan|protect your purchase|additional service|accident protection|extended warranty|warranty plan|protection coverage/i;
      const DECLINE = /no,? thanks|no thank you|decline|don't (want|need)|i'll get my own|without (a )?(protection|coverage|plan)|no (protection|coverage|plan)/i;
      const scopes = [];
      for (const r of roots) {
        if (r === document) scopes.push(...[...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(visible));
        else if (visible(r.host)) scopes.push(r);
      }
      for (const s of scopes) {
        if (!UPSELL.test(s.textContent || "")) continue;
        const labelOf = x => ((x.labels && x.labels[0] && x.labels[0].textContent) || (x.closest("label") || {}).textContent || (x.parentElement || {}).textContent || "").trim();
        const no = [...s.querySelectorAll('input[type="radio"]')].find(x => x.value === "-1" || DECLINE.test(labelOf(x)));
        const btnText = x => (x.innerText || x.value || x.getAttribute("aria-label") || "").trim();
        const btns = [...s.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"], a')].filter(visible).filter(x => !NEVER.test(btnText(x)));
        if (no) {
          if (!no.checked) no.click();
          const go = btns.find(x => /^(proceed|continue|confirm|done|add to (cart|bag))$/i.test(btnText(x)));
          if (no.checked && go) { declined = true; go.click(); break; }
        } else {
          const skip = btns.find(x => /^(no,? thanks|no thank you|decline|skip|not now)$/i.test(btnText(x)));
          if (skip) { declined = true; skip.click(); break; }
        }
      }
      if (declined) continue;
    }
    const text = (document.body ? document.body.innerText : "").slice(0, 20000);
    if (/\b(\d+ )?items? added to (your )?(cart|bag)|added to (your )?(cart|bag)|in your cart now|cart subtotal/i.test(text)) return { confirmed: true, anyway, declined };
    const c = count(); if (countBefore >= 0 && c > countBefore) return { confirmed: true, anyway, declined };
  }
  return { confirmed: false, anyway, declined };
}
// Runs INSIDE the store's cart page: is each part on it? (most of the listing's words appear in the cart)
function cartPageHas(names) {
  const text = (document.body ? document.body.innerText : "").toLowerCase();
  const words = s => [...new Set(String(s).toLowerCase().replace(/\(for:[^)]*\)/g, " ").split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !/^(for|the|and|with|new|fits|oem)$/.test(w)))];
  return names.map(n => { const ws = words(n).slice(0, 10); if (!ws.length) return false; const hit = ws.filter(w => text.includes(w)).length; return hit >= Math.max(2, Math.ceil(ws.length * 0.7)); });
}
// The store's own cart page (a person reviews and checks out there). Stores not listed stay on the last product page.
function cartPageFor(host) {
  const h = host.replace(/^www\./, "");
  const CART = { "ebay.com": "https://cart.ebay.com/", "walmart.com": "https://www.walmart.com/cart", "amazon.com": "https://www.amazon.com/gp/cart/view.html",
    "revzilla.com": "https://www.revzilla.com/cart", "partzilla.com": "https://www.partzilla.com/cart", "autozone.com": "https://www.autozone.com/cart",
    "oreillyauto.com": "https://www.oreillyauto.com/cart" };
  return CART[h] || "";
}
async function cartTabFor(ticket, host, windowId) {
  const { cartTab: id, cartTabs = {} } = await chrome.storage.session.get(["cartTab", "cartTabs"]);
  let tab = null;
  if (id) { try { const t = await chrome.tabs.get(id); if (t && t.windowId === windowId) tab = t; } catch {} }
  // 1.6.4-1.6.6 kept a cart tab per job and store: close those so only one is left
  for (const old of Object.values(cartTabs)) if (!tab || old !== tab.id) await chrome.tabs.remove(old).catch(() => {});
  if (Object.keys(cartTabs).length) await chrome.storage.session.remove("cartTabs");
  if (!tab) {
    if (id) await chrome.tabs.remove(id).catch(() => {}); // the old cart tab is in another window
    tab = await chrome.tabs.create({ url: "about:blank", active: false, windowId, index: 10000 });
    await chrome.storage.session.set({ cartTab: tab.id });
  }
  return tab;
}
// Runs INSIDE a product page: set the quantity and click "Add to cart". Never anything that buys.
function addToCart(qty) {
  const text = (document.title + " " + (document.body ? document.body.innerText.slice(0, 3000) : "")).toLowerCase();
  if (/captcha|are you a robot|not a robot|verify you are human|access denied|press & hold/.test(text)) return { ok: false, blocked: true, note: "The store showed a robot check" };
  const NEVER = /buy (it )?now|checkout|check out|place order|pay now|1-click|one-click|express|subscribe/i;
  const visible = el => !!(el.offsetParent || el.getClientRects().length) && !el.disabled && el.getAttribute("aria-disabled") !== "true";
  const btns = [...document.querySelectorAll('button, input[type="submit"], a[role="button"], [role="button"], span[class*="button" i], div[class*="button" i], [data-testid*="add-to-cart" i], [id*="add-to-cart" i], [id*="addtocart" i]')]
    .filter(visible).filter(b => { const t = (b.innerText || b.value || b.getAttribute("aria-label") || "").trim(); return /add to (cart|bag|basket)|add for pickup|add for delivery/i.test(t) && !NEVER.test(t) && t.length < 60; });
  const btn = btns[0];
  // the price the store shows right now, so Shop-OS can catch a price change since the search
  let price = 0;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { for (const n of [].concat(JSON.parse(s.textContent))) for (const m of [].concat(n && n["@graph"] ? n["@graph"] : n)) {
      if (!m || !/Product/.test(String(m["@type"])) || price) continue;
      const o = [].concat(m.offers || [])[0] || {}; price = Number(o.price || o.lowPrice || (o.priceSpecification && o.priceSpecification.price)) || 0;
    } } catch {}
  }
  if (!price) { const el = document.querySelector('[itemprop="price"], meta[property="product:price:amount"], meta[property="og:price:amount"]'); price = el ? Number(String(el.getAttribute("content") || el.textContent).replace(/[^\d.]/g, "")) || 0 : 0; }
  if (!price) { const el = document.querySelector('.x-price-primary, [data-testid="x-price-primary"], .price-current, [data-testid*="price" i]'); const m = el && /\$\s?(\d{1,5}(?:,\d{3})*\.\d{2})/.exec(el.innerText || ""); price = m ? Number(m[1].replace(/,/g, "")) : 0; }
  price = Math.round(price * 100) / 100;
  // already in this cart (eBay shows "See in cart" instead of "Add to cart"): nothing to click, it's there
  const inCart = [...document.querySelectorAll('button, a')].filter(visible).find(b => /^(see|view|go to) (it )?in (your )?cart$|^in (your )?cart$|^view in cart$/i.test((b.innerText || b.getAttribute("aria-label") || "").trim()));
  if (!btn && inCart) return { ok: true, already: true, price, note: "Already in your cart" };
  // a required size / color / fitment choice that is still empty: a person has to pick it
  const unpicked = [...document.querySelectorAll("select")].filter(visible).filter(s => /size|color|colour|option|variant|fitment|year|model/i.test((s.name || "") + " " + (s.id || "") + " " + (s.getAttribute("aria-label") || "")) && (!s.value || /select|choose/i.test(s.options[s.selectedIndex] ? s.options[s.selectedIndex].text : "")));
  if (unpicked.length) return { ok: false, needsChoice: true, price, note: "Pick the size/option on this page, then add it to the cart" };
  if (!btn) return { ok: false, price, note: "No Add to cart button found (out of stock or a different page layout)" };
  const q = [...document.querySelectorAll('input[name*="qty" i], input[name*="quantity" i], input[aria-label*="quantity" i], select[name*="qty" i], select[name*="quantity" i]')].filter(visible)[0];
  if (q && qty > 1) {
    if (q.tagName === "SELECT") { const opt = [...q.options].find(o => Number(o.value) === qty); if (opt) q.value = opt.value; }
    else Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(q, String(qty));
    q.dispatchEvent(new Event("input", { bubbles: true })); q.dispatchEvent(new Event("change", { bubbles: true }));
  }
  let cartCount = -1;   // the cart badge before the click, so the next step can see it go up
  for (const el of document.querySelectorAll('a[href*="cart" i], [class*="cart" i][class*="count" i], [aria-label*="cart" i]')) { const m = /(\d+)/.exec((el.getAttribute("aria-label") || "") + " " + (el.innerText || "")); if (m && visible(el)) { cartCount = Number(m[1]); break; } }
  btn.click();
  return { ok: true, price, cartCount, note: qty > 1 && !q ? `Added 1: set the quantity to ${qty} in the cart` : "Added to cart" };
}
