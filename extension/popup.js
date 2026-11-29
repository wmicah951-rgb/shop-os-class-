const STORES = [
  ["revzilla", "RevZilla"], ["rmatv", "Rocky Mountain ATV/MC"], ["ebay", "eBay Motors"], ["partzilla", "Partzilla (OEM)"], ["amazon", "Amazon (often shows robot checks)"]
];
const DEFAULT = ["revzilla", "rmatv", "ebay"];
(async () => {
  const { enabled = DEFAULT } = await chrome.storage.sync.get("enabled");
  const box = document.getElementById("stores");
  box.innerHTML = STORES.map(([id, name]) => `<label><input type="checkbox" value="${id}" ${enabled.includes(id) ? "checked" : ""}>${name}</label>`).join("");
  box.addEventListener("change", async () => {
    const on = [...box.querySelectorAll("input:checked")].map(i => i.value);
    await chrome.storage.sync.set({ enabled: on });
  });
  document.getElementById("close").addEventListener("click", async () => {
    const { groups = {} } = await chrome.storage.session.get("groups");
    for (const gid of Object.values(groups)) {
      try { const tabs = await chrome.tabs.query({ groupId: gid }); await chrome.tabs.remove(tabs.map(t => t.id)); } catch {}
    }
    await chrome.storage.session.set({ groups: {} });
    window.close();
  });
})();
