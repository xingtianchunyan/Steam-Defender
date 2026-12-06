(function () {
  "use strict";

  if (window.top !== window) return;
  let bannerHost = null;
  let allowFormSubmitOnce = false;
  let formWarningRecorded = false;
  let scanTimer = 0;

  function hasSteamContext() {
    const title = document.title || "";
    const body = document.body ? (document.body.innerText || "").slice(0, 24000) : "";
    const metadata = Array.from(document.querySelectorAll('meta[name="description"], img[alt], input[placeholder]'))
      .slice(0, 80)
      .map((node) => node.content || node.alt || node.placeholder || "")
      .join(" ");
    return /steam|steamcommunity|steam guard|蒸汽平台|令牌|库存|交易报价/i.test(`${title} ${body} ${metadata}`);
  }

  function credentialSignals() {
    const fields = Array.from(document.querySelectorAll("input"));
    const password = fields.some((field) => field.type === "password");
    const sensitive = fields.some((field) => {
      const descriptor = [field.name, field.id, field.placeholder, field.autocomplete, field.getAttribute("aria-label")]
        .filter(Boolean).join(" ");
      return /guard|auth|token|otp|2fa|recovery|恢复码|令牌|验证码|password|passwd|密码/i.test(descriptor);
    });
    const qr = Boolean(document.querySelector('img[src*="qr" i], img[alt*="qr" i], canvas')) &&
      /扫码|scan|qr|steam mobile/i.test((document.body && document.body.innerText || "").slice(0, 24000));
    return { password, sensitive, qr, detected: password || sensitive || qr };
  }

  function removeBanner() {
    if (bannerHost) bannerHost.remove();
    bannerHost = null;
  }

  function showBanner(kind, title, reasons, formGuard) {
    if (bannerHost || !document.documentElement) return;
    bannerHost = document.createElement("div");
    bannerHost.id = "steam-defender-root";
    const shadow = bannerHost.attachShadow({ mode: "closed" });
    const panel = document.createElement("div");
    panel.className = `sd-panel sd-${kind}`;
    panel.innerHTML = `
      <style>
        :host{all:initial}.sd-panel{position:fixed;z-index:2147483647;top:16px;left:50%;transform:translateX(-50%);width:min(720px,calc(100vw - 32px));box-sizing:border-box;background:#0b1420;color:#f4f7f8;border:1px solid #34475c;border-left:5px solid #f0b84b;box-shadow:0 18px 60px rgba(0,0,0,.45);padding:16px 18px;font-family:"Noto Sans SC","Microsoft YaHei",sans-serif;line-height:1.45}.sd-danger{border-left-color:#ff5b62}.sd-kicker{color:#8fa2b7;font:700 11px/1.2 ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase}.sd-title{font-size:17px;font-weight:750;margin:5px 0}.sd-reason{color:#c1ccd8;font-size:13px}.sd-actions{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}.sd-btn{appearance:none;border:1px solid #50657b;background:transparent;color:#fff;padding:8px 12px;font-weight:700;cursor:pointer}.sd-primary{background:#ffcc66;border-color:#ffcc66;color:#101821}.sd-danger .sd-primary{background:#ff5b62;border-color:#ff5b62;color:#fff}.sd-close{position:absolute;right:9px;top:7px;background:transparent;border:0;color:#95a6b8;font-size:20px;cursor:pointer}
      </style>
      <div class="sd-kicker">Steam Defender · 浏览器扩展提示</div>
      <button class="sd-close" type="button" aria-label="关闭">×</button>
      <div class="sd-title"></div>
      <div class="sd-reason"></div>
      <div class="sd-actions">
        <button class="sd-btn sd-primary sd-leave" type="button">离开此页</button>
        <button class="sd-btn sd-details" type="button">打开链接预检</button>
        ${formGuard ? '<button class="sd-btn sd-continue" type="button">我了解风险，仅本页继续</button>' : ""}
      </div>`;
    panel.querySelector(".sd-title").textContent = title;
    panel.querySelector(".sd-reason").textContent = reasons.join("；");
    panel.querySelector(".sd-close").addEventListener("click", removeBanner);
    panel.querySelector(".sd-leave").addEventListener("click", () => location.replace("about:blank"));
    panel.querySelector(".sd-details").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "OPEN_PRECHECK", url: location.href });
    });
    const continueButton = panel.querySelector(".sd-continue");
    if (continueButton) continueButton.addEventListener("click", () => {
      allowFormSubmitOnce = true;
      removeBanner();
    });
    shadow.appendChild(panel);
    document.documentElement.appendChild(bannerHost);
  }

  function scanPage() {
    if (!document.body) return;
    chrome.runtime.sendMessage({ type: "CLASSIFY_URL", url: location.href }, (verdict) => {
      if (chrome.runtime.lastError || !verdict) return;
      if (verdict.risk === "warning") showBanner("warning", "这个网址与 Steam 官方域名相似", verdict.reasons, false);

      if (!verdict.credentialHost && hasSteamContext()) {
        const signals = credentialSignals();
        if (signals.detected) {
          const reasons = [];
          if (signals.password) reasons.push("页面正在索取密码");
          if (signals.sensitive) reasons.push("页面可能索取令牌或恢复信息");
          if (signals.qr) reasons.push("页面包含 Steam 扫码登录特征");
          reasons.push("当前主机不是 Steam 官方登录入口");
          showBanner("danger", "不要在此页面输入 Steam 凭据", reasons, true);
          if (!formWarningRecorded) {
            formWarningRecorded = true;
            chrome.runtime.sendMessage({ type: "FORM_WARNING_SHOWN" });
          }
        }
      }
    });
  }

  document.addEventListener("submit", (event) => {
    if (allowFormSubmitOnce) {
      allowFormSubmitOnce = false;
      return;
    }
    const verdict = SteamDefender.classify(location.href);
    if (!verdict.credentialHost && hasSteamContext() && credentialSignals().detected) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showBanner("danger", "已暂停提交 Steam 凭据", ["确认网站身份后再决定是否继续"], true);
    }
  }, true);

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanPage, 180);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scanPage, { once: true });
  else scanPage();

  const observer = new MutationObserver((mutations) => {
    const relevant = mutations.some((mutation) => Array.from(mutation.addedNodes).some((node) => {
      if (node.nodeType === Node.TEXT_NODE) return Boolean(node.parentElement && node.parentElement.closest("form"));
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      return node.matches("form,input,img,canvas") || Boolean(node.querySelector("form,input,img,canvas"));
    }));
    if (relevant) scheduleScan();
  });
  observer.observe(document.documentElement, { subtree: true, childList: true });
})();
