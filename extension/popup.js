const STORES = [
  ["Powersports & online (exact-fit search: bike + part)", [["revzilla", "RevZilla"], ["rmatv", "Rocky Mountain ATV/MC"], ["ebay", "eBay Motors"], ["partzilla", "Partzilla (OEM)"], ["motosport", "MotoSport"], ["cyclegear", "Cycle Gear"], ["denniskirk", "Dennis Kirk"], ["amazon", "Amazon (often shows robot checks)"]]],
  ["Local same-day pickup (checks the part # found online)", [["autozone", "AutoZone"], ["oreilly", "O'Reilly Auto Parts"], ["walmart", "Walmart"], ["advance", "Advance Auto Parts"]]]
];
const DEFAULT = ["revzilla", "rmatv", "ebay", "partzilla", "autozone", "oreilly", "walmart"];
(async () => {
  const got = await chrome.storage.sync.get(["enabled", "storesVersion"]);
  let enabled = Array.isArray(got.enabled) ? got.enabled : DEFAULT;
  if (Array.isArray(got.enabled) && (got.storesVersion || 1) < 2) enabled = [...new Set([...enabled, "partzilla", "autozone", "oreilly", "walmart"])];
  const box = document.getElementById("stores");
  box.innerHTML = STORES.map(([title, list]) => `<div class="muted" style="margin-top:6px">${title}</div>` + list.map(([id, name]) => `<label><input type="checkbox" value="${id}" ${enabled.includes(id) ? "checked" : ""}>${name}</label>`).join("")).join("");
  box.addEventListener("change", async () => {
    const on = [...box.querySelectorAll("input:checked")].map(i => i.value);
    await chrome.storage.sync.set({ enabled: on, storesVersion: 2 });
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
