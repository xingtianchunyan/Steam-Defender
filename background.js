"use strict";

importScripts("shared/rules.js", "shared/detector.js");

const bypassOnce = new Map();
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

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0 || !/^https?:/i.test(details.url)) return;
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
        await chrome.tabs.update(pending.tabId, { url: chrome.runtime.getURL("index.html") });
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

  if (message.type === "FORM_WARNING_SHOWN") {
    incrementStat("formWarningCount");
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
