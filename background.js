/*
 * Steam Defender - MV3 Service Worker
 * 职责：导航前判定与拦截、右键链接预检、下载跟踪与完成通知、统计。
 */
'use strict';
importScripts('common/detect.js', 'common/rules.js', 'common/rule-key.js');
const SD = self.SD;
const SDRules = self.SDRules;
const SDRuleKey = self.SDRuleKey;

const RULES_URL_KEY = 'sdRulesUrl';           // F5 远程规则源 URL（用户配置）
const RULES_STATE_KEY = 'sdRemoteRules';      // 已安装规则 { version, malicious[], suspected[], installedAt }

const SUSPECTED_KEY = 'sdSuspected';      // 0.1.5 本地疑似仿冒名单
const BLOCKED_KEY = 'sdBlocked';          // 0.1.5b 本地拦截黑名单（域名级仿冒拦截记录）
const STATS_KEY = 'sdStats';
const PAUSE_KEY = 'sdPaused';
const SOFTWARE_DL_KEY = 'sdSoftwareDownloads'; // 0.1.4 已确认的第三方 Steam 软件下载

async function getState() {
  const data = await chrome.storage.local.get([STATS_KEY, PAUSE_KEY, SUSPECTED_KEY, SOFTWARE_DL_KEY]);
  return {
    stats: data[STATS_KEY] || { blocked: 0, warned: 0, prechecks: 0, suspected: 0 },
    paused: !!data[PAUSE_KEY],
    suspected: data[SUSPECTED_KEY] || {},
    blocked: data[BLOCKED_KEY] || {},
    softwareDownloads: data[SOFTWARE_DL_KEY] || {}
  };
}

async function bumpStats(field) {
  const s = await chrome.storage.local.get(STATS_KEY);
  const stats = s[STATS_KEY] || { blocked: 0, warned: 0, prechecks: 0, suspected: 0 };
  stats[field] = (stats[field] || 0) + 1;
  await chrome.storage.local.set({ [STATS_KEY]: stats });
}

/* ---------- 放行（"仍要访问"，本地持久、无时限） ----------
 * 用户确认继续访问后持续放行该注册域；重新进入页面时
 * 由 content 脚本的黑名单警示横幅负责再次提醒。 */
const ALLOW_KEY = 'sdAllow';

async function isAllowed(rd) {
  try {
    const d = await chrome.storage.local.get(ALLOW_KEY);
    const allow = d[ALLOW_KEY] || {};
    return !!allow[rd];
  } catch (e) { return false; }
}

async function setAllowed(rd) {
  try {
    const d = await chrome.storage.local.get(ALLOW_KEY);
    const allow = d[ALLOW_KEY] || {};
    allow[rd] = Date.now();
    await chrome.storage.local.set({ [ALLOW_KEY]: allow });
  } catch (e) {}
}

/* ---------- Steam logo 图像分析 ----------
 * 内容脚本提交候选图 URL（favicon/小尺寸方图），后台用 host 权限抓图并
 * 做像素色板比对（仅本地比对，不上传任何数据）。 */
async function checkSteamLogo(url, opts) {
  return SD.analyzeSteamLogo(url,
    (u, o) => fetch(u, o),
    (w, h) => new OffscreenCanvas(w, h),
    opts);
}

/* ---------- F5: 远程恶意/疑似域名黑名单更新与远程规则判定层 ---------- */

// WebCrypto Ed25519 验签（Chrome 137+）
function hexBytes(h) {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
async function verifySig(canonicalStr, sigHex) {
  try {
    const key = await crypto.subtle.importKey('raw', hexBytes(SDRuleKey.PUBLIC_KEY_HEX), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, hexBytes(sigHex), new TextEncoder().encode(canonicalStr));
  } catch (e) { return false; }
}

async function getRulesState() {
  const d = await chrome.storage.local.get(RULES_STATE_KEY);
  return d[RULES_STATE_KEY] || null;
}

/* 检查并安装远程规则（失败安全：任何异常保持现状） */
async function updateRemoteRules(urlOverride) {
  const u = (await chrome.storage.local.get(RULES_URL_KEY).then((d) => d[RULES_URL_KEY])) || urlOverride;
  if (!u || !/^https:\/\//.test(u)) return { ok: false, errors: ['未配置规则源 URL（必须是 https）'] };
  try {
    const resp = await fetch(u, { credentials: 'omit', cache: 'no-store' });
    if (!resp.ok) return { ok: false, errors: ['规则源 HTTP ' + resp.status] };
    const env = await resp.json();
    const r = await SDRules.verifyEnvelope(env, verifySig);
    if (!r.ok) return { ok: false, errors: r.errors };
    const current = await getRulesState();
    if (!SDRules.canApply(current ? current.version : 0, r.payload)) {
      return { ok: false, errors: ['版本不高于本地（v' + (current ? current.version : 0) + '），拒绝回滚'] };
    }
    const state = {
      version: r.payload.version,
      malicious: r.payload.malicious,
      suspected: r.payload.suspected,
      installedAt: Date.now(),
      source: u
    };
    await chrome.storage.local.set({ [RULES_STATE_KEY]: state });
    return { ok: true, version: state.version, malicious: state.malicious.length, suspected: state.suspected.length };
  } catch (e) {
    return { ok: false, errors: ['更新失败：' + (e && e.message ? e.message : '网络异常')] };
  }
}

// 远程规则命中判定（导航层调用）
function remoteRuleVerdict(host, state) {
  if (!state || !host) return null;
  const rd = SD.registeredDomain(host);
  const inList = (list) => list.some(function (d) { return host === d || host.endsWith('.' + d) || rd === d; });
  if (inList(state.malicious || [])) return { level: 'malicious' };
  if (inList(state.suspected || [])) return { level: 'suspected' };
  return null;
}

/* ---------- 导航判定（webNavigation 兜底，document_start 之外的最后防线） ---------- */
chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0 || details.transitionType === 'auto_subframe') return;
  if (details.url.indexOf('http') !== 0) return;
  const { paused, suspected } = await getState();
  if (paused) return;

  const v = SD.domainVerdict(details.url);
  const rd = v.registered;

  // F5: 远程签名规则优先（恶意=拦截，疑似=提醒）
  const remoteState = await getRulesState();
  const remote = remoteRuleVerdict(v.host, remoteState);

  if (remote && remote.level === 'malicious') {
    if (await isAllowed(rd)) return;
    await bumpStats('blocked');
    const store = await chrome.storage.local.get([BLOCKED_KEY]);
    const blocked = store[BLOCKED_KEY] || {};
    blocked[rd] = { count: (blocked[rd] ? blocked[rd].count : 0) + 1, ts: Date.now(), lastUrl: details.url,
      reasons: ['远程签名规则：已确认恶意域名（规则 v' + (remoteState.version || '?') + '）'] };
    await chrome.storage.local.set({ [BLOCKED_KEY]: blocked });
    chrome.tabs.update(details.tabId, {
      url: chrome.runtime.getURL('pages/blocked.html') + '?url=' + encodeURIComponent(details.url)
    });
    return;
  }

    if (v.level === 'suspect' && v.reasons.length) {
    // 用户已通过拦截页"仍要访问"放行（1 小时内不再拦）
    if (await isAllowed(rd)) return;
    await bumpStats('blocked');
    // 记入本地拦截黑名单（记录次数与时间，可在名单管理页查看）
    // 黑名单与疑似名单互斥：进黑名单时移出疑似名单
    const store = await chrome.storage.local.get([BLOCKED_KEY, SUSPECTED_KEY]);
    const blocked = store[BLOCKED_KEY] || {};
    const suspected = store[SUSPECTED_KEY] || {};
    // 黑名单与疑似名单互斥：该注册域下所有站点键的疑似记录一并移出
    let susChanged = false;
    for (const k of Object.keys(suspected)) {
      if (SD.registeredDomain(k) === rd) { delete suspected[k]; susChanged = true; }
    }
    if (susChanged) await chrome.storage.local.set({ [SUSPECTED_KEY]: suspected });
    blocked[rd] = { count: (blocked[rd] ? blocked[rd].count : 0) + 1, ts: Date.now(), lastUrl: details.url, reasons: v.reasons };
    await chrome.storage.local.set({ [BLOCKED_KEY]: blocked });
    chrome.tabs.update(details.tabId, {
      url: chrome.runtime.getURL('pages/blocked.html') + '?url=' + encodeURIComponent(details.url)
    });
    return;
  }

  // 0.1.5: 疑似仿冒名单 —— 不拦截，仅提醒（按站点键 siteHost 记录）
  // F5: 远程疑似规则同样走提醒路径
  const skey = SD.suspectedKey(v.host, new URL(details.url).pathname);
  const remoteSuspected = remote && remote.level === 'suspected';
  if ((skey && suspected[skey]) || remoteSuspected) {
    await bumpStats('warned');
    chrome.tabs.sendMessage(details.tabId, {
      type: 'SD_SUSPECTED_LIST_HIT',
      domain: skey,
      record: remoteSuspected
        ? { reasons: ['远程签名规则：疑似仿冒域名（规则 v' + (remoteState.version || '?') + '）'] }
        : suspected[skey],
      url: details.url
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
  // F5: 安装/更新时自动检查远程规则（已配置时）
  updateRemoteRules().then((r) => { if (r && r.ok) console.log('规则已更新到 v' + r.version); });
});

/* F5: 每日自动检查规则更新 */
chrome.alarms.create('sd-rules-check', { periodInMinutes: 24 * 60 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'sd-rules-check') updateRemoteRules();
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
      // 0.1.5: 内容仿冒检测命中 -> 记入本地疑似仿冒名单（按站点键 siteHost）
      // 与黑名单互斥：已在拦截黑名单中的域名不再进疑似名单（黑是黑、疑似是疑似）
      const b = await chrome.storage.local.get(BLOCKED_KEY);
      const blocked = b[BLOCKED_KEY] || {};
      const { suspected, stats } = await getState();
      const skey = SD.suspectedKey(msg.host, msg.path);
      if (skey && !SD.isOfficialHost(msg.host) && !SD.isSearchPage(msg.host, msg.path || '/') && !blocked[SD.registeredDomain(msg.host)] && !blocked[skey]) {
        suspected[skey] = { ts: Date.now(), reasons: msg.reasons || [], url: msg.url || '' };
        await chrome.storage.local.set({ [SUSPECTED_KEY]: suspected });
        stats.suspected = Object.keys(suspected).length;
        await chrome.storage.local.set({ [STATS_KEY]: stats });
        sendResponse({ ok: true, domain: skey });
        return;
      }
      sendResponse({ ok: false });
    } else if (msg.type === 'SD_REMOVE_SUSPECTED') {
      const { suspected } = await getState();
      delete suspected[msg.domain];
      await chrome.storage.local.set({ [SUSPECTED_KEY]: suspected });
      sendResponse({ ok: true });
    } else if (msg.type === 'SD_ALLOW_DOMAIN') {
      // 拦截页"仍要访问"：持久放行该注册域（重进页面由警示横幅提醒）
      await setAllowed(SD.registeredDomain(msg.host || SD.hostOf(msg.url)));
      sendResponse({ ok: true });
    } else if (msg.type === 'SD_CHECK_LOGOS') {
      // 0.2.2: Steam logo 图像分析（像素色板比对，仅本地）
      // strict = 页面无 Steam 文字、仅凭盗版特征词送检 -> 高置信度阈值
      const urls = (msg.urls || []).slice(0, 12);
      const opts = { strict: !!msg.strict };
      const results = await Promise.all(urls.map((u) => checkSteamLogo(u, opts)));
      const matched = urls.filter((u, i) => results[i]);
      sendResponse({ ok: true, matched: matched, checked: urls.length });
    } else if (msg.type === 'SD_REMOVE_BLOCKED') {
      const b = await chrome.storage.local.get(BLOCKED_KEY);
      const blocked = b[BLOCKED_KEY] || {};
      delete blocked[msg.domain];
      await chrome.storage.local.set({ [BLOCKED_KEY]: blocked });
      sendResponse({ ok: true });
    } else if (msg.type === 'SD_GET_BLOCKED') {
      const b = await chrome.storage.local.get(BLOCKED_KEY);
      sendResponse({ ok: true, blocked: b[BLOCKED_KEY] || {} });
    } else if (msg.type === 'SD_UPDATE_RULES') {
      // F5: 手动检查规则更新（msg.url 可选：同时保存新 URL）
      if (msg.url !== undefined) {
        await chrome.storage.local.set({ [RULES_URL_KEY]: msg.url });
      }
      const r = await updateRemoteRules();
      sendResponse(r);
    } else if (msg.type === 'SD_GET_RULES_STATE') {
      const d = await chrome.storage.local.get([RULES_STATE_KEY, RULES_URL_KEY]);
      sendResponse({ ok: true, state: d[RULES_STATE_KEY] || null, url: d[RULES_URL_KEY] || '' });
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
