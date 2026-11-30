// Bridge between the Shop-OS page and the extension. Runs only on the Shop-OS demo (and localhost).
document.documentElement.dataset.shoposExt = "1";

window.addEventListener("message", e => {
  if (e.source === window && e.data && e.data.type === "SHOPOS_LINK") {
    const { ticket, url, requestId } = e.data;
    chrome.runtime.sendMessage({ type: "PRODUCT", ticket, url, requestId });
    return;
  }
  if (e.source !== window || !e.data || e.data.type !== "SHOPOS_LOOKUP") return;
  const { ticket, vehicle, queries, requestId } = e.data;
  chrome.runtime.sendMessage({ type: "LOOKUP", ticket, vehicle, queries, requestId });
});

chrome.runtime.onMessage.addListener(msg => {
  if (msg && (msg.type === "SHOPOS_RESULTS" || msg.type === "SHOPOS_PROGRESS" || msg.type === "SHOPOS_PRODUCT")) window.postMessage(msg, location.origin);
});
