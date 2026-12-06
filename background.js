/*
 * Steam Defender - MV3 Service Worker
 * 职责：导航前判定与拦截、右键链接预检、下载跟踪与完成通知、统计。
 */
'use strict';
importScripts('common/detect.js');
const SD = self.SD;

const SUSPECTED_KEY = 'sdSuspected';      // 0.1.5 本地疑似仿冒名单
const STATS_KEY = 'sdStats';
const PAUSE_KEY = 'sdPaused';
const SOFTWARE_DL_KEY = 'sdSoftwareDownloads'; // 0.1.4 已确认的第三方 Steam 软件下载

async function getState() {
  const data = await chrome.storage.local.get([STATS_KEY, PAUSE_KEY, SUSPECTED_KEY, SOFTWARE_DL_KEY]);
  return {
    stats: data[STATS_KEY] || { blocked: 0, warned: 0, prechecks: 0, suspected: 0 },
    paused: !!data[PAUSE_KEY],
    suspected: data[SUSPECTED_KEY] || {},
    softwareDownloads: data[SOFTWARE_DL_KEY] || {}
  };
}

async function bumpStats(field) {
  const s = await chrome.storage.local.get(STATS_KEY);
  const stats = s[STATS_KEY] || { blocked: 0, warned: 0, prechecks: 0, suspected: 0 };
  stats[field] = (stats[field] || 0) + 1;
  await chrome.storage.local.set({ [STATS_KEY]: stats });
}

/* ---------- 导航判定（webNavigation 兜底，document_start 之外的最后防线） ---------- */
chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0 || details.transitionType === 'auto_subframe') return;
  const { paused, suspected } = await getState();
  if (paused) return;

  const v = SD.domainVerdict(details.url);
  const rd = v.registered;

  if (v.level === 'suspect' && v.reasons.length) {
    await bumpStats('blocked');
    chrome.tabs.update(details.tabId, {
      url: chrome.runtime.getURL('pages/blocked.html') + '?url=' + encodeURIComponent(details.url)
    });
    return;
  }

  // 0.1.5: 疑似仿冒名单 —— 不拦截，仅提醒
  if (rd && suspected[rd]) {
    await bumpStats('warned');
    chrome.tabs.sendMessage(details.tabId, {
      type: 'SD_SUSPECTED_LIST_HIT', domain: rd, record: suspected[rd], url: details.url
    }).catch(() => {});
  }
}, { url: [{ urlPrefix: 'http://' }, { urlPrefix: 'https://' }] });

/* ---------- 右键链接预检 ---------- */
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'sd-precheck',
    title: '检查此链接（Steam Defender）',
    contexts: ['link']
  });
  chrome.contextMenus.create({
    id: 'sd-precheck-page',
    title: '检查当前页面（Steam Defender）',
    contexts: ['page']
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'sd-precheck' && info.menuItemId !== 'sd-precheck-page') return;
  await bumpStats('prechecks');
  const target = info.menuItemId === 'sd-precheck' ? info.linkUrl : (tab && tab.url);
  if (!target) return;
  chrome.tabs.create({
    url: chrome.runtime.getURL('pages/precheck.html') + '?url=' + encodeURIComponent(target)
  });
});

/* ---------- 0.1.4: 下载跟踪与完成通知 ---------- */
chrome.downloads.onCreated.addListener(async (item) => {
  const { softwareDownloads } = await getState();
  const host = SD.hostOf(item.finalUrl || item.url || '');
  const rd = SD.registeredDomain(host);
  if (rd && softwareDownloads[rd]) {
    await chrome.storage.local.set({
      [SOFTWARE_DL_KEY]: Object.assign({}, softwareDownloads, {
        [rd]: Object.assign({}, softwareDownloads[rd], { downloadId: item.id, filename: item.filename || '' })
      })
    });
  }
});

chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state || delta.state.current !== 'complete') return;
  const { softwareDownloads } = await getState();
  for (const rd of Object.keys(softwareDownloads)) {
    const rec = softwareDownloads[rd];
    if (rec.downloadId === delta.id) {
      chrome.notifications.create('sd-dl-' + delta.id, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: 'Steam Defender 提醒',
        message: '刚刚完成的下载（' + (rec.name || rd) + '）不是 Steam 官方应用，请谨慎使用！',
        buttons: [{ title: '打开 Steam 官网' }]
      });
      rec.notified = true;
      await chrome.storage.local.set({ [SOFTWARE_DL_KEY]: softwareDownloads });
      break;
    }
  }
});

chrome.notifications.onButtonClicked.addListener(async (notifId, btnIdx) => {
  if (notifId.indexOf('sd-dl-') === 0 && btnIdx === 0) {
    chrome.tabs.create({ url: SD.OFFICIAL_ABOUT });
  }
  chrome.notifications.clear(notifId);
});

/* ---------- 消息通道：content script <-> background ---------- */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'SD_GET_STATE') {
      sendResponse(await getState());
    } else if (msg.type === 'SD_DOMAIN_VERDICT') {
      sendResponse(SD.domainVerdict(msg.url));
    } else if (msg.type === 'SD_FLAG_SUSPECTED') {
      // 0.1.5: 内容仿冒检测命中 -> 记入本地疑似仿冒名单
      const { suspected, stats } = await getState();
      const rd = SD.registeredDomain(msg.host);
      if (rd && !SD.isOfficialHost(msg.host) && !SD.isSearchHost(msg.host)) {
        suspected[rd] = { ts: Date.now(), reasons: msg.reasons || [], url: msg.url || '' };
        await chrome.storage.local.set({ [SUSPECTED_KEY]: suspected });
        stats.suspected = Object.keys(suspected).length;
        await chrome.storage.local.set({ [STATS_KEY]: stats });
        sendResponse({ ok: true, domain: rd });
        return;
      }
      sendResponse({ ok: false });
    } else if (msg.type === 'SD_REMOVE_SUSPECTED') {
      const { suspected } = await getState();
      delete suspected[msg.domain];
      await chrome.storage.local.set({ [SUSPECTED_KEY]: suspected });
      sendResponse({ ok: true });
    } else if (msg.type === 'SD_THIRD_PARTY_SOFTWARE') {
      // 0.1.2/0.1.3: 用户确认在某第三方域下载 Steam 相关软件
      const { softwareDownloads } = await getState();
      const rd = SD.registeredDomain(msg.host);
      if (rd) {
        softwareDownloads[rd] = Object.assign({}, softwareDownloads[rd], { ts: Date.now(), name: msg.name || '' });
        await chrome.storage.local.set({ [SOFTWARE_DL_KEY]: softwareDownloads });
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'SD_BUMP') {
      await bumpStats(msg.field);
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false });
    }
  })();
  return true; // async
});
