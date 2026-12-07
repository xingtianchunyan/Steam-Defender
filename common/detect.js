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
  // 注意：这些域名也豁免"域名含 steam"的启发式仿冒判定（如 steamdb.info 是知名正经网站）
  const KNOWN_THIRD_PARTY = {
    'c5game.com': { related: 'imbastar.com', note: 'C5GAME 与 Imbastar 存在公开关联' },
    'imbastar.com': { related: 'c5game.com', note: 'Imbastar 与 C5GAME 存在公开关联' },
    'buff.163.com': {},
    'igxe.cn': {},
    'youpin898.com': {},
    'steamdb.info': { note: 'SteamDB，知名第三方 Steam 数据库' }
  };

  // 搜索引擎豁免：只豁免真正的搜索结果页（SERP）。
  // google：sites.google.com 等内容子域不豁免（那里的页面可能是仿冒站）；
  // baidu：只豁免 www./m. 搜索域，zhidao/tieba 内容子域不豁免。
  const SEARCH_SUFFIX_HOSTS = [
    'duckduckgo.com', 'sogou.com', 'so.com', 'yandex.com',
    'yahoo.com', 'sm.cn', 'startpage.com', 'brave.com', 'ecosia.org'
  ];
  function isSearchPage(host, path) {
    if (!host) return false;
    if (/^(\w+\.)*google\.[a-z.]+$/.test(host)) {
      return path === '/' || path.indexOf('/search') === 0;
    }
    if (/^(\w+\.)*bing\.[a-z.]+$/.test(host)) return true;
    if (host === 'www.baidu.com' || host === 'm.baidu.com') return true;
    return SEARCH_SUFFIX_HOSTS.some((s) => host === s || host.endsWith('.' + s));
  }

  // 疑似名单键：普通站点 = 去 www 的主机名；
  // 多租户平台（sites.google.com、blogspot 等）= 主机名 + 前两个路径段，
  // 避免 view/site-xxx 一个仿冒站连坐整个 sites.google.com
  function suspectedKey(host, path) {
    const s = siteHost(host);
    const p = (path || '').split('?')[0].split('#')[0];
    if (/^sites\.google\.com$/.test(s)) {
      const segs = p.split('/').filter(Boolean).slice(0, 2).join('/');
      return segs ? s + '/' + segs : s;
    }
    if (/\.blogspot\./.test(s) || /^blogspot\.com$/.test(s)) {
      const seg = p.split('/').filter(Boolean)[0] || '';
      return seg ? s + '/' + seg : s;
    }
    return s;
  }

  // 盗版分发特征词：无 Steam 文字的资源站页面，logo 检测的替代门槛
  const PIRACY_RE = /网盘|夸克|迅雷|百度网|天翼云|破解|免安装|绿色版|学习版|激活码|解压码|资源站|单机游戏下载|免费下载游戏/;

  // 站点键：去掉 www 前缀的完整主机名。
  // 疑似名单按它记录（而非注册域），避免把 zhidao.baidu.com 的问题算到整个 baidu.com 头上。
  function siteHost(host) {
    return (host || '').replace(/^www\./, '');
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

  // Steam 品牌色板像素判定（供后台 logo 图像分析使用，纯函数可测试）
  // 深海军蓝 #171a21/#1b2838/#2a475e + 钢蓝 #66c0f4 + 浅蓝白 #c7d5e0 + 纯白
  function isSteamBrandPixel(r, g, b) {
    const navy = r < 70 && g < 90 && b < 110 && (b - r) >= 8;          // 深蓝底（明显偏蓝，排除纯灰）
    const steel = Math.abs(r - 0x66) < 40 && Math.abs(g - 0xc0) < 40 && Math.abs(b - 0xf4) < 45; // #66c0f4
    const light = r > 180 && g > 200 && b > 210 && b >= r;            // 浅蓝白
    const white = r > 235 && g > 235 && b > 235;                      // 白色图形
    return navy || steel || light || white;
  }

  /* ---------- Steam logo 形状识别（颜色无关，抓"改色版"logo） ----------
   * Steam logo 的结构特征：近圆形主体 + 内部活塞挖空（小圆+连杆）。
   * 红底白活塞、白底红活塞等改色仿冒与官方 logo 同构，都能命中。 */
  function shapeMatchesSteamLogo(d, w, h) {
    const total = w * h;
    const lum = new Float32Array(total);
    const opaque = new Uint8Array(total);
    let n = 0, lumSum = 0;
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      if (d[i + 3] < 32) continue;
      opaque[p] = 1; n++;
      lum[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      lumSum += lum[p];
    }
    if (n < total * 0.5) return false;            // 需要实心主体
    const mean = lumSum / n;
    let dark = 0;
    for (let p = 0; p < total; p++) if (opaque[p] && lum[p] < mean) dark++;
    const diskIsDark = dark > n / 2;
    const diskCount = diskIsDark ? dark : n - dark;
    const cov = diskCount / n;
    if (cov < 0.55 || cov > 0.95) return false;   // 主体占比：圆盘为主，可有小凸出

    let minX = w, maxX = 0, minY = h, maxY = 0, count = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!opaque[p]) continue;
      if ((lum[p] < mean) === diskIsDark) {
        count++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (bw < 12 || bh < 12) return false;
    const ar = bw / bh;
    if (ar < 0.85 || ar > 1.18) return false;     // 近圆形外轮廓
    const fill = count / (bw * bh);
    if (fill < 0.6 || fill > 0.95) return false;  // 圆盘填充率（含活塞挖空的损耗）

    // 内部挖空（活塞结构）：内切圆 80% 区域内，非主体像素占比
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const R = Math.min(bw, bh) / 2 * 0.8;
    let innerDisk = 0, innerHole = 0;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > R * R) continue;
      const p = y * w + x;
      if (!opaque[p]) continue;
      if ((lum[p] < mean) === diskIsDark) innerDisk++; else innerHole++;
    }
    if (innerDisk < 50) return false;
    const holeFrac = innerHole / (innerDisk + innerHole);
    return holeFrac >= 0.04 && holeFrac <= 0.32;  // 挖空占 4%~32%：活塞在，纯圆盘不在
  }

  /* ---------- Steam logo 图像分析（后台调用） ----------
   * opts.strict = true：页面无 Steam 文字、仅凭盗版特征词送检时，用更高置信度
   * （大横幅路径阈值 0.55->0.72，且禁用形状路径），控制误报。 */
  async function analyzeSteamLogo(url, fetchImpl, canvasFactory, opts) {
    const strict = !!(opts && opts.strict);
    try {
      const resp = await fetchImpl(url, { credentials: 'omit' });
      if (!resp || !resp.ok) return false;
      const blob = await resp.blob();
      if (!blob || blob.size > 1024 * 1024) return false;
      const bmp = await createImageBitmap(blob);
      const w = bmp.width, h = bmp.height;
      const ar = w / h;
      const isIcon = (w >= 16 && w <= 320 && h >= 16 && h <= 320 && ar >= 0.5 && ar <= 2);
      const isBanner = (w > 320 && w <= 2000 && h > 60 && ar >= 0.7 && ar <= 2.6);
      if (!isIcon && !isBanner) { bmp.close(); return false; }
      const size = 48;
      const cv = canvasFactory(size, size);
      const ctx = cv.getContext('2d');
      ctx.drawImage(bmp, 0, 0, size, size);
      const d = ctx.getImageData(0, 0, size, size).data;
      bmp.close();
      let brand = 0, total = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 32) continue; // 透明像素不计
        total++;
        if (isSteamBrandPixel(d[i], d[i + 1], d[i + 2])) brand++;
      }
      if (total < 40) return false;
      if (isIcon) {
        // 小图标：路径一品牌色板（≥0.55），或路径二形状识别（改色版；strict 下禁用）
        if (brand / total >= 0.55) return true;
        return !strict && shapeMatchesSteamLogo(d, size, size);
      }
      // 大横幅：仅色板路径，阈值 0.55（有 Steam 文字语境）/ 0.72（strict）
      const threshold = strict ? 0.72 : 0.55;
      return brand / total >= threshold;
    } catch (e) { return false; }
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

    // 已知第三方生态平台（如 steamdb.info）：豁免"域名含 steam"启发式，
    // 内容脚本会以"第三方平台"横幅提醒，不作为仿冒拦截
    if (KNOWN_THIRD_PARTY[out.registered] || KNOWN_THIRD_PARTY[host]) { return out; }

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
    isSearchPage: isSearchPage,
    PIRACY_RE: PIRACY_RE,
    siteHost: siteHost,
    suspectedKey: suspectedKey,
    matchThirdParty: matchThirdParty,
    isSteamBrandPixel: isSteamBrandPixel,
    shapeMatchesSteamLogo: shapeMatchesSteamLogo,
    analyzeSteamLogo: analyzeSteamLogo,
    SEARCH_SUFFIX_HOSTS: SEARCH_SUFFIX_HOSTS,
    levenshtein: levenshtein,
    similarToSteam: similarToSteam,
    embeddedOfficial: embeddedOfficial,
    isExecutableDownload: isExecutableDownload,
    domainVerdict: domainVerdict,
    extractOpenIDReturnTo: extractOpenIDReturnTo,
    classifyDownloadClick: classifyDownloadClick
  };
});
