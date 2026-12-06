(function () {
  "use strict";

  if (window.top !== window) return;
  let bannerHost = null;
  let allowFormSubmitOnce = false;
  let downloadAcknowledged = false;
  let formWarningRecorded = false;
  let scanTimer = 0;
  let bannerSeverity = 0;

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

  function hasSteamSoftwareContext() {
    const body = document.body ? (document.body.innerText || "").slice(0, 30000) : "";
    const text = `${document.title || ""} ${body}`;
    return /steam\s*(管家|游戏中心|助手|工具箱|客户端|辅助|插件|加速器)|(?:管家|游戏中心|助手|工具箱|客户端|辅助|插件|加速器)\s*steam|steam\s*(manager|helper|tool|client|assistant|utility)/i.test(text);
  }

  function downloadCandidate(trigger) {
    if (!trigger) return null;
    const link = trigger.closest && trigger.closest("a[href]");
    const rawUrl = link ? link.href : "";
    const target = rawUrl ? SteamDefender.inspectDownloadTarget(rawUrl, location.href) : null;
    const image = trigger.querySelector && trigger.querySelector("img");
    const descriptor = [
      trigger.textContent,
      trigger.getAttribute && trigger.getAttribute("aria-label"),
      trigger.getAttribute && trigger.getAttribute("title"),
      trigger.getAttribute && trigger.getAttribute("download"),
      trigger.getAttribute && trigger.getAttribute("data-url"),
      trigger.getAttribute && trigger.getAttribute("onclick"),
      image && image.alt
    ].filter(Boolean).join(" ");
    const labeledDownload = /下载|立即安装|安装包|download|installer|setup/i.test(descriptor);
    if ((!target || !target.fileLike) && !labeledDownload) return null;
    if (target && target.valveTarget) return null;
    return { trigger, target, labeledDownload };
  }

  function findThirdPartyDownload() {
    const pageVerdict = SteamDefender.classify(location.href);
    if (pageVerdict.status === "valve" || pageVerdict.status === "official-login" || !hasSteamContext()) return null;
    const softwareContext = hasSteamSoftwareContext();
    const triggers = Array.from(document.querySelectorAll("a[href],button,[role='button']")).slice(0, 400);
    return triggers.map(downloadCandidate).find((candidate) =>
      candidate && ((candidate.target && candidate.target.fileLike) || softwareContext)
    ) || null;
  }

  function thirdPartyDownloadReasons(candidate) {
    const reasons = [`当前页面 ${location.hostname} 不属于 Valve 官方域名`];
    if (candidate.target && candidate.target.fileLike) {
      reasons.push(`检测到第三方文件：${candidate.target.filename || `.${candidate.target.extension}`}`);
      if (candidate.target.hostname && candidate.target.hostname !== location.hostname) reasons.push(`文件由 ${candidate.target.hostname} 提供`);
    } else {
      reasons.push("页面包含 Steam 第三方软件的下载或安装入口");
    }
    reasons.push("扩展无法验证安装包内容、发布者签名或后续更新行为");
    return reasons;
  }

  function removeBanner() {
    if (bannerHost) bannerHost.remove();
    bannerHost = null;
    bannerSeverity = 0;
  }

  function showBanner(kind, title, reasons, formGuard, options) {
    const severity = kind === "danger" ? 2 : 1;
    if (bannerHost && severity <= bannerSeverity) return;
    if (bannerHost) removeBanner();
    if (!document.documentElement) return;
    bannerSeverity = severity;
    const settings = options || {};
    bannerHost = document.createElement("div");
    bannerHost.id = "steam-defender-root";
    const shadow = bannerHost.attachShadow({ mode: "closed" });
    const panel = document.createElement("div");
    panel.className = `sd-panel sd-${kind}`;
    panel.innerHTML = `
      <style>
        :host{all:initial}.sd-panel{position:fixed;z-index:2147483647;top:16px;left:50%;transform:translateX(-50%);width:min(720px,calc(100vw - 32px));box-sizing:border-box;background:#0b1420;color:#f4f7f8;border:1px solid #34475c;border-left:5px solid #f0b84b;box-shadow:0 18px 60px rgba(0,0,0,.45);padding:16px 18px;font-family:"Noto Sans SC","Microsoft YaHei",sans-serif;line-height:1.45}.sd-danger{border-left-color:#ff5b62}.sd-kicker{color:#8fa2b7;font:700 11px/1.2 ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase}.sd-title{font-size:17px;font-weight:750;margin:5px 0}.sd-reason{color:#c1ccd8;font-size:13px}.sd-official{display:none;margin-top:12px;padding:10px 12px;border:1px solid #2d6b50;background:#0d211a}.sd-official span{display:block;color:#58e3a2;font-size:11px;font-weight:800;margin-bottom:4px}.sd-official a{display:flex;justify-content:space-between;gap:12px;color:#e9f8f0;text-decoration:none;font:600 12px/1.4 ui-monospace,monospace;overflow-wrap:anywhere}.sd-official a:hover{text-decoration:underline}.sd-official b{color:#58e3a2;white-space:nowrap}.sd-actions{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}.sd-btn{appearance:none;border:1px solid #50657b;background:transparent;color:#fff;padding:8px 12px;font-weight:700;cursor:pointer}.sd-primary{background:#ffcc66;border-color:#ffcc66;color:#101821}.sd-danger .sd-primary{background:#ff5b62;border-color:#ff5b62;color:#fff}.sd-close{position:absolute;right:9px;top:7px;background:transparent;border:0;color:#95a6b8;font-size:20px;cursor:pointer}
      </style>
      <div class="sd-kicker">Steam Defender · 浏览器扩展提示</div>
      <button class="sd-close" type="button" aria-label="关闭">×</button>
      <div class="sd-title"></div>
      <div class="sd-reason"></div>
      <div class="sd-official">
        <span>Steam 官方客户端</span>
        <a target="_blank" rel="noopener noreferrer"><code></code><b>打开官网 ↗</b></a>
      </div>
      <div class="sd-actions">
        <button class="sd-btn sd-primary sd-leave" type="button">离开此页</button>
        <button class="sd-btn sd-details" type="button">打开链接预检</button>
        ${formGuard ? '<button class="sd-btn sd-continue" type="button">我了解风险，仅本页继续</button>' : ""}
      </div>`;
    panel.querySelector(".sd-title").textContent = title;
    panel.querySelector(".sd-reason").textContent = reasons.join("；");
    const officialBox = panel.querySelector(".sd-official");
    if (settings.officialUrl) {
      const officialLink = officialBox.querySelector("a");
      officialBox.style.display = "block";
      officialLink.href = settings.officialUrl;
      officialLink.querySelector("code").textContent = settings.officialUrl;
    }
    panel.querySelector(".sd-close").addEventListener("click", removeBanner);
    panel.querySelector(".sd-leave").textContent = settings.leaveLabel || "离开此页";
    panel.querySelector(".sd-details").textContent = settings.detailsLabel || "打开链接预检";
    panel.querySelector(".sd-leave").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "CLOSE_TAB" }, (response) => {
        if (chrome.runtime.lastError || !response || !response.ok) history.length > 1 ? history.back() : location.replace("about:blank");
      });
    });
    panel.querySelector(".sd-details").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "OPEN_PRECHECK", url: settings.inspectUrl || location.href });
    });
    const continueButton = panel.querySelector(".sd-continue");
    if (continueButton) {
      continueButton.textContent = settings.continueLabel || "我了解风险，仅本页继续";
      continueButton.addEventListener("click", () => {
      if (typeof settings.onContinue === "function") settings.onContinue();
      else allowFormSubmitOnce = true;
      removeBanner();
    });
    }
    shadow.appendChild(panel);
    document.documentElement.appendChild(bannerHost);
  }

  function showThirdPartyDownloadWarning(candidate) {
    if (!candidate || downloadAcknowledged) return;
    const inspectUrl = candidate.target ? candidate.target.url : location.href;
    showBanner(
      "warning",
      "检测到非 Steam 官方软件下载",
      thirdPartyDownloadReasons(candidate),
      true,
      {
        inspectUrl,
        detailsLabel: candidate.target ? "检查下载地址" : "检查当前页面",
        leaveLabel: "取消并关闭",
        continueLabel: "我知道这是第三方软件",
        officialUrl: "https://store.steampowered.com/about/",
        onContinue: () => { downloadAcknowledged = true; }
      }
    );
  }

  function scanPage() {
    if (!document.body) return;
    chrome.runtime.sendMessage({ type: "CLASSIFY_URL", url: location.href }, (verdict) => {
      if (chrome.runtime.lastError || !verdict) return;
      if (verdict.risk === "warning") showBanner("warning", "这个网址与 Steam 官方域名相似", verdict.reasons, false);

      const relyingHost = SteamDefender.parseOpenIdRelyingParty(
        location.href,
        (document.body.innerText || "").slice(0, 12000)
      );
      if (relyingHost) {
        chrome.runtime.sendMessage({ type: "GET_OPENID_CONTEXT" }, (context) => {
          if (chrome.runtime.lastError) return;
          const sourceHost = context && context.sourceHost || "";
          const relation = SteamDefender.findOpenIdRelationship(sourceHost, relyingHost);
          const sameDomain = sourceHost && (
            SteamDefender.isDomainOrSubdomain(sourceHost, relyingHost) ||
            SteamDefender.isDomainOrSubdomain(relyingHost, sourceHost)
          );
          const reasons = [];
          if (sourceHost) reasons.push(`登录发起页：${sourceHost}`);
          reasons.push(`Steam 显示的授权对象：${relyingHost}`);
          if (relation) reasons.push(`已识别公开关联：${relation.label}；这不是安全背书`);
          else if (sourceHost && !sameDomain) reasons.push("发起域名与授权域名不同，扩展无法确认二者的运营关系");
          else if (!sourceHost) reasons.push("未取得登录发起页信息，请确认你认识该授权对象");
          reasons.push("当前页面属于 Steam 官方，但第三方平台并不因此获得 Valve 背书");
          showBanner(
            "warning",
            sourceHost && !sameDomain ? "Steam 登录将授权给另一个域名" : "请核对 Steam 登录授权对象",
            reasons,
            false,
            {
              inspectUrl: `https://${relyingHost}/`,
              detailsLabel: "检查授权域名",
              leaveLabel: "取消并关闭"
            }
          );
        });
      }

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

      if (!downloadAcknowledged) showThirdPartyDownloadWarning(findThirdPartyDownload());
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

  document.addEventListener("click", (event) => {
    const trigger = event.target && event.target.closest && event.target.closest("a,button,[role='button']");
    if (!trigger) return;
    const pageVerdict = SteamDefender.classify(location.href);
    const candidate = downloadCandidate(trigger);
    const thirdPartyPage = pageVerdict.status !== "valve" && pageVerdict.status !== "official-login";
    if (!downloadAcknowledged && thirdPartyPage && hasSteamContext() && candidate &&
        ((candidate.target && candidate.target.fileLike) || hasSteamSoftwareContext())) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showThirdPartyDownloadWarning(candidate);
      return;
    }
    if (downloadAcknowledged && thirdPartyPage && hasSteamContext() && candidate) {
      chrome.runtime.sendMessage({
        type: "TRACK_THIRD_PARTY_DOWNLOAD",
        targetUrl: candidate.target ? candidate.target.url : "",
        filename: candidate.target ? candidate.target.filename : "",
        pageUrl: location.href
      });
    }
    const image = trigger.querySelector("img");
    const descriptor = [
      trigger.textContent,
      trigger.getAttribute("aria-label"),
      trigger.getAttribute("title"),
      trigger.getAttribute("href"),
      image && image.alt,
      image && image.src
    ].filter(Boolean).join(" ");
    const verdict = SteamDefender.classify(location.href);
    if (!verdict.credentialHost && /steam/i.test(descriptor)) {
      chrome.runtime.sendMessage({ type: "REGISTER_LOGIN_ORIGIN", url: location.href });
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
      return node.matches("form,input,img,canvas,a,button,[role='button']") ||
        Boolean(node.querySelector("form,input,img,canvas,a,button,[role='button']"));
    }));
    if (relevant) scheduleScan();
  });
  observer.observe(document.documentElement, { subtree: true, childList: true });
})();
