"use strict";

importScripts("shared/rules.js", "shared/detector.js");

const bypassOnce = new Map();
const lastHosts = new Map();
const pendingDownloadBuffer = [];
const STEAM_OFFICIAL_DOWNLOAD_PAGE = "https://store.steampowered.com/about/";
const BADGE = {
  safe: { text: "✓", color: "#27d17f" },
  neutral: { text: "·", color: "#76859a" },
  warning: { text: "!", color: "#f0b84b" },
  danger: { text: "×", color: "#ff5b62" }
};

function setBadge(tabId, risk) {
  const badge = BADGE[risk] || BADGE.neutral;
  chrome.action.setBadgeText({ tabId, text: badge.text });
  chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color });
}

async function incrementStat(key) {
  const current = await chrome.storage.local.get({ [key]: 0 });
  await chrome.storage.local.set({ [key]: Number(current[key] || 0) + 1 });
}

function comparableDownloadUrl(raw) {
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.hostname.toLowerCase()}${url.pathname}`;
  } catch (_) { return ""; }
}

function createPendingDownload(message, sender) {
  let pageHost = "";
  try { pageHost = new URL(sender.url || message.pageUrl).hostname.toLowerCase(); } catch (_) { /* ignore */ }
  return {
    id: crypto.randomUUID(),
    targetUrl: comparableDownloadUrl(message.targetUrl),
    pageHost,
    filename: String(message.filename || "").slice(0, 200),
    createdAt: Date.now()
  };
}

async function registerPendingDownload(entry) {
  const key = "pending-third-party-downloads";
  const stored = await chrome.storage.session.get({ [key]: [] });
  const pending = stored[key].filter((entry) => Date.now() - entry.createdAt < 60 * 1000);
  pending.push(entry);
  await chrome.storage.session.set({ [key]: pending.slice(-8) });
}

async function matchPendingDownload(item) {
  const key = "pending-third-party-downloads";
  const stored = await chrome.storage.session.get({ [key]: [] });
  const now = Date.now();
  const unique = new Map([...stored[key], ...pendingDownloadBuffer].map((entry) => [entry.id, entry]));
  const candidates = Array.from(unique.values()).filter((entry) => now - entry.createdAt < 60 * 1000);
  const itemUrls = [item.finalUrl, item.url].map(comparableDownloadUrl).filter(Boolean);
  let referrerHost = "";
  try { referrerHost = new URL(item.referrer).hostname.toLowerCase(); } catch (_) { /* ignore */ }
  let index = candidates.findIndex((entry) => entry.targetUrl && itemUrls.includes(entry.targetUrl));
  if (index < 0) index = candidates.findIndex((entry) => entry.pageHost && entry.pageHost === referrerHost);
  if (index < 0) index = candidates.findIndex((entry) => !entry.targetUrl && now - entry.createdAt < 20 * 1000);
  if (index < 0) {
    await chrome.storage.session.set({ [key]: candidates });
    return null;
  }
  const [match] = candidates.splice(index, 1);
  const bufferedIndex = pendingDownloadBuffer.findIndex((entry) => entry.id === match.id);
  if (bufferedIndex >= 0) pendingDownloadBuffer.splice(bufferedIndex, 1);
  await chrome.storage.session.set({ [key]: candidates });
  return match;
}

async function notifyThirdPartyDownload(downloadId) {
  const [item] = await chrome.downloads.search({ id: downloadId });
  const filename = item && item.filename ? item.filename.split(/[\\/]/).pop() : "第三方 Steam 软件";
  await chrome.notifications.create(`third-party-download:${downloadId}`, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("assets/icon-128.png"),
    title: "该应用不是 Steam 官方应用，请谨慎使用！",
    message: `${filename}\n安装或运行前，请核对发布者和数字签名；不要关闭安全软件。`,
    priority: 2,
    requireInteraction: true,
    buttons: [{ title: "打开 Steam 官方网站" }]
  });
}

async function finalizeThirdPartyDownload(downloadId) {
  const key = `third-party-download:${downloadId}`;
  const stored = await chrome.storage.session.get(key);
  if (!stored[key]) return;
  await chrome.storage.session.remove(key);
  await notifyThirdPartyDownload(downloadId);
}

async function stageNavigation(url, result, tabId) {
  const token = crypto.randomUUID();
  await chrome.storage.session.set({
    [`pending:${token}`]: {
      url,
      tabId,
      result,
      createdAt: Date.now()
    }
  });
  await incrementStat("blockedCount");
  await chrome.tabs.update(tabId, { url: chrome.runtime.getURL(`warning.html#${token}`) });
}

async function syncKnownMaliciousRules(enabled = true) {
  if (!chrome.declarativeNetRequest) return;
  const current = await chrome.declarativeNetRequest.getDynamicRules();
  const managedIds = current
    .filter((rule) => rule.id >= 10000 && rule.id < 20000)
    .map((rule) => rule.id);
  const addRules = (enabled ? SteamDefenderRules.knownMaliciousHosts : []).slice(0, 9000).map((host, index) => ({
    id: 10000 + index,
    priority: 100,
    action: { type: "block" },
    condition: {
      urlFilter: `||${host}^`,
      resourceTypes: ["main_frame"]
    }
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: managedIds, addRules });
}

chrome.runtime.onInstalled.addListener(async () => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "steam-defender-check-link",
      title: "用 Steam Defender 检查此链接",
      contexts: ["link"]
    });
  });
  const current = await chrome.storage.local.get(["enabled", "installedAt"]);
  await chrome.storage.local.set({
    enabled: current.enabled !== false,
    installedAt: current.installedAt || Date.now(),
    rulesVersion: SteamDefenderRules.version
  });
  await syncKnownMaliciousRules(current.enabled !== false);
});

chrome.runtime.onStartup.addListener(async () => {
  const { enabled = true } = await chrome.storage.local.get({ enabled: true });
  await syncKnownMaliciousRules(enabled).catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.enabled) syncKnownMaliciousRules(changes.enabled.newValue !== false).catch(() => {});
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "steam-defender-check-link" || !info.linkUrl) return;
  const token = crypto.randomUUID();
  await chrome.storage.session.set({ [`precheck:${token}`]: info.linkUrl });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`index.html#${token}`) });
});

chrome.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {
  try {
    const sourceTab = await chrome.tabs.get(details.sourceTabId);
    if (!sourceTab.url || !/^https?:/i.test(sourceTab.url)) return;
    const explicitKey = `login-source:${details.sourceTabId}`;
    const explicitValue = await chrome.storage.session.get(explicitKey);
    const explicit = explicitValue[explicitKey];
    const sourceHost = explicit && Date.now() - explicit.createdAt < 2 * 60 * 1000
      ? explicit.sourceHost
      : new URL(sourceTab.url).hostname.toLowerCase();
    await chrome.storage.session.set({
      [`openid-origin:${details.tabId}`]: { sourceHost, createdAt: Date.now() }
    });
  } catch (_) { /* source tab may have closed */ }
});

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0 || !/^https?:/i.test(details.url)) return;
  const target = new URL(details.url);
  const previousHost = lastHosts.get(details.tabId);
  if (target.hostname === "steamcommunity.com" && /^\/openid\/login\/?$/i.test(target.pathname) && previousHost) {
    const key = `openid-origin:${details.tabId}`;
    const existing = await chrome.storage.session.get(key);
    if (!existing[key]) {
      const explicitKey = `login-source:${details.tabId}`;
      const explicitValue = await chrome.storage.session.get(explicitKey);
      const explicit = explicitValue[explicitKey];
      const sourceHost = explicit && Date.now() - explicit.createdAt < 2 * 60 * 1000 ? explicit.sourceHost : previousHost;
      await chrome.storage.session.set({ [key]: { sourceHost, createdAt: Date.now() } });
    }
  }
  lastHosts.set(details.tabId, target.hostname.toLowerCase());
  const { enabled = true } = await chrome.storage.local.get({ enabled: true });
  if (!enabled) return;

  const bypassKey = `${details.tabId}:${details.url}`;
  const bypassExpiry = bypassOnce.get(bypassKey);
  if (bypassExpiry && bypassExpiry > Date.now()) {
    bypassOnce.delete(bypassKey);
    return;
  }

  const verdict = SteamDefender.classify(details.url);
  setBadge(details.tabId, verdict.risk);
  if (verdict.risk === "danger") {
    try { await stageNavigation(details.url, verdict, details.tabId); } catch (_) { /* tab may have closed */ }
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return false;

  if (message.type === "CLASSIFY_URL") {
    const verdict = SteamDefender.classify(message.url);
    if (sender.tab && sender.tab.id != null) setBadge(sender.tab.id, verdict.risk);
    sendResponse(verdict);
    return false;
  }

  if (message.type === "GET_PENDING") {
    chrome.storage.session.get(`pending:${message.token}`).then((value) => {
      sendResponse(value[`pending:${message.token}`] || null);
    });
    return true;
  }

  if (message.type === "CONTINUE_PENDING") {
    chrome.storage.session.get(`pending:${message.token}`).then(async (value) => {
      const key = `pending:${message.token}`;
      const pending = value[key];
      if (!pending || Date.now() - pending.createdAt > 10 * 60 * 1000) {
        sendResponse({ ok: false });
        return;
      }
      bypassOnce.set(`${pending.tabId}:${pending.url}`, Date.now() + 15000);
      await chrome.storage.session.remove(key);
      await chrome.tabs.update(pending.tabId, { url: pending.url });
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === "LEAVE_PENDING") {
    chrome.storage.session.get(`pending:${message.token}`).then(async (value) => {
      const key = `pending:${message.token}`;
      const pending = value[key];
      if (pending) {
        await chrome.storage.session.remove(key);
        try { await chrome.tabs.remove(pending.tabId); }
        catch (_) { await chrome.tabs.update(pending.tabId, { url: chrome.runtime.getURL("index.html") }); }
      }
      sendResponse({ ok: Boolean(pending) });
    });
    return true;
  }

  if (message.type === "GET_PRECHECK") {
    chrome.storage.session.get(`precheck:${message.token}`).then(async (value) => {
      const key = `precheck:${message.token}`;
      sendResponse(value[key] || "");
      await chrome.storage.session.remove(key);
    });
    return true;
  }

  if (message.type === "OPEN_PRECHECK") {
    const token = crypto.randomUUID();
    chrome.storage.session.set({ [`precheck:${token}`]: message.url }).then(() =>
      chrome.tabs.create({ url: chrome.runtime.getURL(`index.html#${token}`) })
    );
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "GET_OPENID_CONTEXT") {
    const tabId = sender.tab && sender.tab.id;
    if (tabId == null) {
      sendResponse({ sourceHost: "" });
      return false;
    }
    const key = `openid-origin:${tabId}`;
    chrome.storage.session.get(key).then((value) => {
      const context = value[key];
      if (!context || Date.now() - context.createdAt > 15 * 60 * 1000) sendResponse({ sourceHost: "" });
      else sendResponse({ sourceHost: context.sourceHost });
    });
    return true;
  }

  if (message.type === "REGISTER_LOGIN_ORIGIN") {
    const tabId = sender.tab && sender.tab.id;
    if (tabId == null) {
      sendResponse({ ok: false });
      return false;
    }
    try {
      const sourceHost = new URL(sender.url || message.url).hostname.toLowerCase();
      chrome.storage.session.set({ [`login-source:${tabId}`]: { sourceHost, createdAt: Date.now() } });
      sendResponse({ ok: true });
    } catch (_) {
      sendResponse({ ok: false });
    }
    return false;
  }

  if (message.type === "CLOSE_TAB") {
    const tabId = sender.tab && sender.tab.id;
    if (tabId == null) {
      sendResponse({ ok: false });
      return false;
    }
    chrome.tabs.remove(tabId).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "TRACK_THIRD_PARTY_DOWNLOAD") {
    const entry = createPendingDownload(message, sender);
    pendingDownloadBuffer.push(entry);
    registerPendingDownload(entry)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "FORM_WARNING_SHOWN") {
    incrementStat("formWarningCount");
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  lastHosts.delete(tabId);
  chrome.storage.session.remove([`openid-origin:${tabId}`, `login-source:${tabId}`]).catch(() => {});
});

chrome.downloads.onCreated.addListener(async (item) => {
  const match = await matchPendingDownload(item).catch(() => null);
  if (!match) return;
  await chrome.storage.session.set({
    [`third-party-download:${item.id}`]: {
      pageHost: match.pageHost,
      filename: match.filename,
      createdAt: Date.now()
    }
  });
  const [latest] = await chrome.downloads.search({ id: item.id });
  if (latest && latest.state === "complete") await finalizeThirdPartyDownload(item.id).catch(() => {});
});

chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state || delta.state.current !== "complete") return;
  await new Promise((resolve) => setTimeout(resolve, 250));
  await finalizeThirdPartyDownload(delta.id).catch(() => {});
});

chrome.notifications.onClicked.addListener((notificationId) => {
  if (notificationId.startsWith("third-party-download:")) chrome.tabs.create({ url: STEAM_OFFICIAL_DOWNLOAD_PAGE });
});

chrome.notifications.onButtonClicked.addListener((notificationId) => {
  if (notificationId.startsWith("third-party-download:")) chrome.tabs.create({ url: STEAM_OFFICIAL_DOWNLOAD_PAGE });
});
