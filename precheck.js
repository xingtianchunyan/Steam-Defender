"use strict";

const ui = {
  form: document.querySelector("#checkForm"),
  input: document.querySelector("#urlInput"),
  result: document.querySelector("#result"),
  glyph: document.querySelector("#resultGlyph"),
  code: document.querySelector("#resultCode"),
  title: document.querySelector("#resultTitle"),
  url: document.querySelector("#resultUrl"),
  reasons: document.querySelector("#reasonList"),
  visit: document.querySelector("#visitButton"),
  copy: document.querySelector("#copyButton"),
  toast: document.querySelector("#toast")
};

const presentation = {
  "official-login": { title: "Steam 官方登录入口", code: "VERIFIED HOST", glyph: "✓" },
  valve: { title: "Valve 官方网络", code: "VALVE NETWORK", glyph: "✓" },
  blocked: { title: "高风险：不要继续访问", code: "THREAT BLOCKED", glyph: "×" },
  suspicious: { title: "警告：域名存在仿冒特征", code: "REVIEW REQUIRED", glyph: "!" },
  unknown: { title: "未发现明显仿冒特征，但这不代表网站可信", code: "NO KNOWN SIGNAL", glyph: "·" },
  invalid: { title: "这不是可安全访问的网址", code: "INVALID INPUT", glyph: "×" }
};
let latest = null;

function withScheme(raw) {
  const value = raw.trim();
  if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  return `https://${value}`;
}

function showToast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => ui.toast.classList.remove("show"), 1800);
}

function inspect(raw) {
  latest = SteamDefender.classify(withScheme(raw));
  const view = presentation[latest.status] || presentation.unknown;
  ui.result.hidden = false;
  ui.result.className = `result ${latest.risk}`;
  ui.glyph.textContent = view.glyph;
  ui.code.textContent = view.code;
  ui.title.textContent = view.title;
  ui.url.textContent = latest.normalizedUrl;
  ui.url.title = latest.normalizedUrl;
  const visibleReasons = latest.status === "unknown" ? [] : latest.reasons;
  ui.reasons.replaceChildren(...visibleReasons.map((reason) => {
    const li = document.createElement("li");
    li.textContent = reason;
    return li;
  }));
  ui.visit.hidden = latest.risk !== "danger" && latest.risk !== "warning";
  ui.result.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

ui.form.addEventListener("submit", (event) => {
  event.preventDefault();
  inspect(ui.input.value);
});
ui.copy.addEventListener("click", async () => {
  if (!latest) return;
  await navigator.clipboard.writeText(latest.normalizedUrl);
  showToast("已复制净化后的网址");
});
ui.visit.addEventListener("click", () => {
  if (!latest || !/^https?:/i.test(latest.normalizedUrl)) return;
  window.open(latest.normalizedUrl, "_blank", "noopener");
});

async function initialValue() {
  const params = new URLSearchParams(location.search);
  if (params.get("url")) return params.get("url");
  const token = location.hash.slice(1);
  if (token && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
    return new Promise((resolve) => chrome.runtime.sendMessage({ type: "GET_PRECHECK", token }, (value) => resolve(value || "")));
  }
  return "";
}

initialValue().then((value) => {
  if (value) {
    ui.input.value = value;
    inspect(value);
  }
});
