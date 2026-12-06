"use strict";

const statusCopy = {
  "official-login": ["Steam 官方登录入口", "✓"],
  valve: ["Valve 官方网络", "✓"],
  blocked: ["检测到高风险网址", "×"],
  suspicious: ["网址存在仿冒特征", "!"],
  unknown: ["未发现明显仿冒特征", "·"],
  invalid: ["无法安全识别此地址", "×"]
};

async function render() {
  const settings = await chrome.storage.local.get({ enabled: true, blockedCount: 0, formWarningCount: 0 });
  const enabled = document.querySelector("#enabled");
  enabled.checked = settings.enabled;
  document.body.classList.toggle("paused", !settings.enabled);
  document.querySelector("#blockedCount").textContent = settings.blockedCount;
  document.querySelector("#formWarningCount").textContent = settings.formWarningCount;
  document.querySelector("#rulesVersion").textContent = `v${SteamDefenderRules.version}`;
  document.querySelector("#privacyText").textContent = settings.enabled ? "本地保护运行中 · 不上传浏览记录" : "保护已暂停";

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !/^https?:/i.test(tab.url)) {
    updateVerdict({ status: "unknown", risk: "neutral", hostname: "浏览器内部页面", reasons: ["当前页面不可检查"] });
    return;
  }
  updateVerdict(SteamDefender.classify(tab.url));
}

function updateVerdict(verdict) {
  const card = document.querySelector("#verdict");
  card.className = `verdict ${verdict.risk || "neutral"}`;
  const copy = statusCopy[verdict.status] || statusCopy.unknown;
  document.querySelector("#statusLabel").textContent = copy[0];
  document.querySelector("#riskGlyph").textContent = copy[1];
  document.querySelector("#hostLabel").textContent = verdict.hostname || "—";
  document.querySelector("#reasonLabel").textContent = (verdict.reasons || []).join("；");
}

document.querySelector("#enabled").addEventListener("change", async (event) => {
  await chrome.storage.local.set({ enabled: event.target.checked });
  render();
});
document.querySelector("#precheck").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("index.html") }));
document.querySelector("#recovery").addEventListener("click", () => chrome.tabs.create({ url: "https://help.steampowered.com/wizard/HelpWithAccountStolen" }));

render().catch(() => updateVerdict({ status: "unknown", risk: "neutral", reasons: ["暂时无法读取当前标签页"] }));
