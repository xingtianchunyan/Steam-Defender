/*
 * Steam Defender - 核心域名/URL 检测引擎（纯函数，无浏览器依赖）
 * 供 background.js（importScripts）、content.js、precheck 页面与 Node 测试共用。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SD = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Valve 官方登录域名（允许输入 Steam 凭据的唯一等级）
  // steamchina.com = 蒸汽平台（Steam 中国，完美世界与 Valve 合资运营的官方站）
  const OFFICIAL_DOMAINS = [
    'steampowered.com',
    'steamchina.com',
    'steamgames.com',
    'steamcommunity.com',
    'steamstatic.com',
    'steamchat.com',
    'valvesoftware.com',
    'valve.net',
    'steampipe.akamaized.net',
    'steamserver.net'
  ];

  // Steam 官网固定入口
  const OFFICIAL_ABOUT = 'https://store.steampowered.com/about/';

  // Steam 语境关键词（含中文翻译：蒸汽 / 蒸气）
  const STEAM_CONTEXT_TERMS = ['steam', '蒸汽', '蒸气'];

  // 已知第三方生态平台（只表示"已识别平台"，绝不显示"Steam 官方"）
  // 用户可在弹窗"白名单-已识别第三方平台"中自行增删（sdCustomThirdParty）
  const KNOWN_THIRD_PARTY = {
    'c5game.com': { related: 'imbastar.com', note: 'C5GAME 与 Imbastar 存在公开关联' },
    'imbastar.com': { related: 'c5game.com', note: 'Imbastar 与 C5GAME 存在公开关联' },
    'buff.163.com': {},
    'igxe.cn': {},
    'youpin898.com': {}
  };

  // 搜索引擎/门户：结果摘要会包含任意关键词，永不参与内容冒称判定与疑似名单
  const SEARCH_HOSTS = [
    'google.com', 'bing.com', 'baidu.com', 'duckduckgo.com', 'sogou.com',
    'so.com', 'yandex.com', 'yahoo.com', 'sm.cn', 'startpage.com', 'brave.com', 'ecosia.org'
  ];
  function isSearchHost(host) {
    if (!host) return false;
    const rd = registeredDomain(host);
    return SEARCH_HOSTS.indexOf(rd) !== -1;
  }

  /*
   * 第三方平台匹配：按"完整主机名后缀"匹配，而非注册域。
   * buff.163.com 的注册域是 163.com，但平台身份在 buff.163.com 这一整段上。
   */
  function matchThirdParty(host, extraList) {
    if (!host) return null;
    const keys = Object.keys(KNOWN_THIRD_PARTY);
    for (const k of keys) {
      if (host === k || host.endsWith('.' + k)) {
        return { domain: k, record: KNOWN_THIRD_PARTY[k] || {} };
      }
    }
    for (const k of (extraList || [])) {
      if (host === k || host.endsWith('.' + k)) {
        return { domain: k, record: { custom: true } };
      }
    }
    return null;
  }

  function hostOf(url) {
    try { return new URL(url, 'https://example.invalid').hostname.toLowerCase(); }
    catch (e) { return ''; }
  }

  // 两条二级公共后缀下的官方站（如 Steam 中国官网 steampowered.com.cn）
  const OFFICIAL_TWO_PART = ['steampowered.com.cn'];

  const MULTI_SUFFIXES = ['com.cn', 'net.cn', 'org.cn', 'gov.cn', 'co.uk', 'com.au', 'co.jp'];

  function registeredDomain(host) {
    const labels = host.split('.');
    const last2 = labels.slice(-2).join('.');
    if (labels.length > 2 && MULTI_SUFFIXES.indexOf(last2) !== -1) return labels.slice(-3).join('.');
    if (labels.length <= 2) return host;
    return last2;
  }

  function isOfficialHost(host) {
    if (!host) return false;
    for (const d of OFFICIAL_TWO_PART) {
      if (host === d || host.endsWith('.' + d)) return true;
    }
    const rd = registeredDomain(host);
    return OFFICIAL_DOMAINS.indexOf(rd) !== -1;
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      const t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }

  // 相似域名判定：注册域的任一标签与官方根词编辑距离很小、或直接包含
  const STEAM_STEMS = ['steam', 'steampowered', 'steamcommunity'];
  function similarToSteam(host) {
    const rd = registeredDomain(host);
    const labels = rd.split('.');
    const sld = labels[0] || rd;
    for (const stem of STEAM_STEMS) {
      if (sld === stem) continue; // 官方本体由 isOfficialHost 处理
      const d = levenshtein(sld, stem);
      const contains = sld.indexOf(stem) !== -1;
      // steam(5) 允许距离 2；steampowered/steamcommunity 允许 3
      const tol = stem.length <= 6 ? 2 : 3;
      if (contains || d <= tol) {
        return { stem: stem, distance: d, sld: sld, kind: contains ? 'contains' : 'typo' };
      }
    }
    return null;
  }

  // 子域名伪装：官方域作为内部标签出现（如 steamcommunity.com.evil.com）
  function embeddedOfficial(host) {
    const labels = host.split('.');
    for (const d of OFFICIAL_DOMAINS) {
      const parts = d.split('.');
      for (let i = 0; i + parts.length <= labels.length; i++) {
        if (parts.every((p, j) => labels[i + j] === p) && i + parts.length < labels.length) {
          return d;
        }
      }
    }
    return null;
  }

  function hasPunycode(host) {
    return host.split('.').some(function (l) { return l.indexOf('xn--') === 0; });
  }

  function isExecutableDownload(url) {
    try {
      const u = new URL(url, 'https://example.invalid');
      const re = /\.(exe|msi|msix|zip|7z|rar|apk|dmg|pkg|bat|scr)([?#].*)?$/i;
      return re.test(u.pathname + u.search);
    } catch (e) { return false; }
  }

  // 主判定：返回 {level, reasons:[], host, registered}
  // level: official | suspect | unknown
  function domainVerdict(url) {
    const host = hostOf(url);
    const out = { host: host, registered: registeredDomain(host), level: 'unknown', reasons: [] };
    if (!host) { out.reasons.push('无法解析主机名'); return out; }
    if (isOfficialHost(host)) { out.level = 'official'; return out; }

    // 子域名伪装：xxx.steamcommunity.com.evil.com —— 官方域作为内部标签出现
    const embedded = embeddedOfficial(host);
    if (embedded) {
      out.level = 'suspect';
      out.reasons.push('域名中包含官方域名 ' + embedded + ' 但注册主体不同（子域名伪装）');
      return out;
    }

    if (hasPunycode(host)) {
      out.level = 'suspect';
      out.reasons.push('域名使用 Punycode（xn--），可能为 Unicode 同形字仿冒');
    }

    const sim = similarToSteam(host);
    if (sim) {
      out.level = 'suspect';
      if (sim.kind === 'contains') out.reasons.push('域名包含 "steam" 字样但并非 Valve 官方域名');
      else out.reasons.push('域名与官方域名高度相似（疑似拼写仿冒，编辑距离 ' + sim.distance + '）');
    }
    return out;
  }

  // OpenID 授权：login.steampowered.com/openid?...&return_to=xxx
  function extractOpenIDReturnTo(url) {
    try {
      const u = new URL(url, 'https://login.steampowered.com');
      if (u.pathname !== '/openid/') return null;
      const rt = u.searchParams.get('return_to');
      if (!rt) return null;
      const realm = u.searchParams.get('openid.realm') || '';
      return { returnToHost: hostOf(rt), realmHost: hostOf(realm), returnTo: rt, realm: realm };
    } catch (e) { return null; }
  }

  // 0.1.5: 假下载按钮 —— 名称是下载、实际跨域导航
  function classifyDownloadClick(pageUrl, targetUrl, linkText) {
    const t = (linkText || '').toLowerCase();
    const isCta = /直接下载|立即下载|免费下载|高速下载|下载安装|安装到电脑|点击下载|下载/.test(t);
    const targetHost = hostOf(targetUrl);
    const pageHost = hostOf(pageUrl);
    const crossDomain = !!targetHost && !!pageHost && registeredDomain(targetHost) !== registeredDomain(pageHost);
    const executable = isExecutableDownload(targetUrl);
    return { isCta: isCta, crossDomain: crossDomain, executable: executable, targetHost: targetHost,
      looksLikeFakeDownload: isCta && crossDomain && !executable };
  }

  return {
    OFFICIAL_DOMAINS: OFFICIAL_DOMAINS,
    OFFICIAL_ABOUT: OFFICIAL_ABOUT,
    STEAM_CONTEXT_TERMS: STEAM_CONTEXT_TERMS,
    KNOWN_THIRD_PARTY: KNOWN_THIRD_PARTY,
    hostOf: hostOf,
    registeredDomain: registeredDomain,
    isOfficialHost: isOfficialHost,
    isSearchHost: isSearchHost,
    matchThirdParty: matchThirdParty,
    SEARCH_HOSTS: SEARCH_HOSTS,
    levenshtein: levenshtein,
    similarToSteam: similarToSteam,
    embeddedOfficial: embeddedOfficial,
    isExecutableDownload: isExecutableDownload,
    domainVerdict: domainVerdict,
    extractOpenIDReturnTo: extractOpenIDReturnTo,
    classifyDownloadClick: classifyDownloadClick
  };
});
