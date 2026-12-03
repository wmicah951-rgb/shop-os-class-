// Bridge between the Shop-OS page and the extension. Runs only on the Shop-OS demo (and localhost).
document.documentElement.dataset.shoposExt = "1";
try { document.documentElement.dataset.shoposExtVersion = chrome.runtime.getManifest().version; } catch (e) {}

window.addEventListener("message", e => {
  if (e.source === window && e.data && e.data.type === "SHOPOS_LINK") {
    const { ticket, url, requestId } = e.data;
    chrome.runtime.sendMessage({ type: "PRODUCT", ticket, url, requestId });
    return;
  }
  if (e.source === window && e.data && e.data.type === "SHOPOS_SKIP") {
    chrome.runtime.sendMessage({ type: "SKIP", requestId: String(e.data.requestId || ""), queries: Array.isArray(e.data.queries) ? e.data.queries.slice(0, 4).map(String) : [] });
    return;
  }
  if (e.source === window && e.data && e.data.type === "SHOPOS_OPEN") {
    const { ticket, vehicle, urls, requestId } = e.data;
    chrome.runtime.sendMessage({ type: "OPEN", ticket: String(ticket || ""), vehicle: String(vehicle || ""), urls: Array.isArray(urls) ? urls.slice(0, 8).map(String) : [], requestId: String(requestId || "") });
    return;
  }
  if (e.source === window && e.data && e.data.type === "SHOPOS_CART_FILL") {
    const { ticket, vehicle, store, items, requestId } = e.data;
    chrome.runtime.sendMessage({ type: "CART", ticket, vehicle, store, items, requestId });
    return;
  }
  if (e.source !== window || !e.data || e.data.type !== "SHOPOS_LOOKUP") return;
  const { ticket, vehicle, queries, requestId, storeGroup, allStores, storeIds } = e.data;
  chrome.runtime.sendMessage({ type: "LOOKUP", ticket, vehicle, queries, requestId, storeGroup: storeGroup === "local" || storeGroup === "online" ? storeGroup : "", allStores: allStores === true,
    storeIds: Array.isArray(storeIds) ? storeIds.slice(0, 8).map(String).filter(s => /^[a-z]{2,20}$/.test(s)) : null });
});

chrome.runtime.onMessage.addListener(msg => {
  if (msg && (msg.type === "SHOPOS_RESULTS" || msg.type === "SHOPOS_PROGRESS" || msg.type === "SHOPOS_PRODUCT" || msg.type === "SHOPOS_CART" || msg.type === "SHOPOS_PARTIAL" || msg.type === "SHOPOS_OPENED")) window.postMessage(msg, location.origin);
});
