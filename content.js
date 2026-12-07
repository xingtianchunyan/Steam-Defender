/*
 * Steam Defender - Content Script（document_start 注入）
 * 覆盖：登录表单守门（0.1.0）、OpenID 授权主体提示（0.1.1）、
 * 第三方 Steam 软件下载提醒 + 官网入口（0.1.2/0.1.3）、
 * 多信号内容判定 + 疑似名单（0.1.5）、假下载按钮跳转拦截（0.1.5）。
 */
'use strict';
(function () {
  const SD = self.SD;
  const SDS = self.SDSignals;
  if (!SD) return;

  const pausedKey = 'sdPaused';
  let paused = false;
  chrome.storage.local.get(pausedKey).then((d) => { paused = !!d[pausedKey]; });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[pausedKey]) paused = !!changes[pausedKey].newValue;
  });

  function sendMsg(msg) {
    return new Promise((resolve) => {
      try { chrome.runtime.sendMessage(msg, (r) => resolve(r)); } catch (e) { resolve(null); }
    });
  }

  /* ================= 通用 UI：页面顶部横幅 ================= */
  // 用户点 × 关闭后，本次页面访问内不再重建该类型横幅
  // （重新进入页面会重新提醒；SPA 路由切换时重置）
  const dismissedKinds = new Set();

  function banner(kind, html, actions) {
    if (dismissedKinds.has(kind)) return;
    if (document.getElementById('sd-banner-' + kind)) return;
    const bar = document.createElement('div');
    bar.id = 'sd-banner-' + kind;
    bar.className = 'sd-banner sd-' + kind;
    const span = document.createElement('span');
    span.className = 'sd-banner-text';
    span.innerHTML = html; // 只使用本扩展构造的字符串，不注入页面数据
    bar.appendChild(span);
    (actions || []).forEach((a) => {
      const b = document.createElement('button');
      b.className = 'sd-banner-btn';
      b.textContent = a.text;
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); a.onClick(b); });
      bar.appendChild(b);
    });
    const close = document.createElement('button');
    close.className = 'sd-banner-close';
    close.textContent = '×';
    close.title = '本次访问内关闭提醒';
    close.addEventListener('click', () => {
      dismissedKinds.add(kind);
      bar.remove();
    });
    bar.appendChild(close);
    document.documentElement.appendChild(bar);
    // 白色闪烁两段式：前 5 秒快闪 15 次（CSS animation 15 次迭代），
    // 之后切换为每秒闪烁一次的常闪模式
    setTimeout(() => {
      if (bar.isConnected) bar.style.animation = 'sd-flash 1s linear infinite';
    }, 5000);
    return bar;
  }

  function injectCss() {
    // content.css 由 manifest 注入，无需动态插入
  }

  /* ================= 0.1.0 F2: 可疑登录表单守门 ================= */
  const PASS_FIELDS = /password|passwd|pwd|密码/i;
  const STEAM_BRAND = /steam|蒸汽|蒸气/i;

  function watchForms() {
    document.addEventListener('submit', (e) => {
      if (paused) return;
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      const hasPass = Array.from(form.elements).some(
        (el) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && PASS_FIELDS.test(el.name || el.id || el.type || '')
      );
      const v = SD.domainVerdict(location.href);
      const looksSteam = STEAM_BRAND.test(document.title + ' ' + (document.body ? document.body.innerText.slice(0, 5000) : ''));
      if (hasPass && looksSteam && v.level !== 'official') {
        e.preventDefault(); e.stopPropagation();
        confirmDialog(
          '检测到疑似 Steam 登录表单',
          '<p>当前网站 <b>' + SD.registeredDomain(v.host) + '</b> 不是 Valve 官方域名，却在收集看起来像 Steam 凭据的密码输入。</p>' +
          '<p>Steam 官方登录只应发生在 steampowered.com / steamcommunity.com。</p>',
          [
            { text: '仍要提交', style: 'danger', onClick: () => { form.submit(); } },
            { text: '取消', style: 'safe', onClick: () => {} }
          ]
        );
      }
    }, true);
  }

  /* ================= 第三方平台进入提醒 ================= */
  // 平台名单 = 内置 KNOWN_THIRD_PARTY + 用户自定义 sdCustomThirdParty
  // 匹配用完整主机名后缀（buff.163.com 的注册域是 163.com，不能按注册域匹配）
  let customThirdList = null;
  function getCustomThirdList() {
    if (customThirdList) return Promise.resolve(customThirdList);
    return new Promise((resolve) => {
      chrome.storage.local.get('sdCustomThirdParty').then((d) => {
        customThirdList = d.sdCustomThirdParty || [];
        resolve(customThirdList);
      }).catch(() => resolve([]));
    });
  }

  function thirdPartyBanner() {
    if (paused) return;
    if (SD.isOfficialHost(location.hostname)) return;
    getCustomThirdList().then((extra) => {
      const m = SD.matchThirdParty(location.hostname, extra);
      if (!m) return;
      const rec = m.record;
      banner('thirdparty',
        '你正在访问已识别的第三方平台 <b>' + m.domain + '</b>。它与 Valve 官方无关' +
        (rec.related ? '（与 ' + rec.related + ' 存在公开关联）' : '') +
        '。平台交易、充值与账号授权均有风险，本扩展不对其安全性背书。');
      sendMsg({ type: 'SD_BUMP', field: 'warned' });
    });
  }

  /* ================= 0.1.1: Steam OpenID 授权主体提示 ================= */
  function openIdBanner() {
    const info = SD.extractOpenIDReturnTo(location.href);
    if (!info) return;
    const pageHost = SD.registeredDomain(location.hostname);
    const isOfficialPage = SD.isOfficialHost(location.hostname);
    if (!isOfficialPage) return;

    const authHost = info.returnToHost || info.realmHost;
    if (!authHost) return;
    if (SD.isOfficialHost(authHost)) return; // Valve 自家回跳

    const third = SD.KNOWN_THIRD_PARTY[SD.registeredDomain(authHost)];
    const rel = third && third.related;
    let text;
    if (rel && SD.registeredDomain(location.referrer ? SD.hostOf(location.referrer) : '') === rel) {
      text = '这是 Steam 官方登录页。登录发起域名与授权对象 <b>' + SD.registeredDomain(authHost) +
        '</b> 存在公开关联（' + (third.note || '') + '）。页面本身是官方的，但扩展不替第三方平台背书。';
    } else {
      text = '这是 Steam 官方登录页，但授权对象是第三方网站 <b>' + SD.registeredDomain(authHost) +
        '</b>。请确认你是否认识并信任该网站，再输入 Steam 凭据。';
    }
    banner('openid', text);
    sendMsg({ type: 'SD_BUMP', field: 'warned' });
  }

  /* ================= 0.1.2/0.1.3: 第三方 Steam 软件下载提醒 ================= */
  function softwareReminder() {
    if (paused) return;
    if (SD.isSearchPage(location.hostname, location.pathname)) return; // 搜索结果摘要不算软件分发页
    const v = SD.domainVerdict(location.href);
    if (v.level === 'official') return;

    // 与多信号共用扫描，但"软件语境 + 下载入口"即可触发提示（非判恶意）
    const data = collectPageData();
    const hasImp = data.impersonation.length > 0 || data.claim.length > 0;
    const hasCta = data.cta.length > 0 || data.executableLinks.length > 0;
    if (!data.context || !hasImp || !hasCta) return;

    banner('software',
      '此页面在分发与 Steam 相关的第三方软件（<b>' + SD.registeredDomain(v.host) + '</b>），不是 Valve 官方程序。' +
      '官方 Steam 客户端下载地址：<a href="' + SD.OFFICIAL_ABOUT + '" target="_blank" rel="noopener noreferrer">' + SD.OFFICIAL_ABOUT + '</a>',
      [{ text: '打开官网', onClick: () => window.open(SD.OFFICIAL_ABOUT, '_blank', 'noopener') }]
    );
    watchSoftwareDownloads();
  }

  function watchSoftwareDownloads() {
    document.addEventListener('click', (e) => {
      if (paused) return;
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      const href = a.href;
      if (!SD.isExecutableDownload(href)) return;
      if (SD.isOfficialHost(SD.hostOf(href))) return; // 官方目标不触发
      e.preventDefault(); e.stopPropagation();
      confirmDialog(
        '即将下载非 Steam 官方程序',
        '<p>目标：<b>' + href.slice(0, 120) + '</b></p><p>该文件来自第三方网站，不是 Valve 官方 Steam 客户端。确定要下载吗？</p>' +
        '<p>官方下载：<a href="' + SD.OFFICIAL_ABOUT + '" target="_blank" rel="noopener noreferrer">store.steampowered.com/about</a></p>',
        [
          { text: '仍然下载', style: 'danger', onClick: () => {
              sendMsg({ type: 'SD_THIRD_PARTY_SOFTWARE', host: location.hostname, name: href.split('/').pop() });
              window.location.href = href;
            } },
          { text: '取消', style: 'safe', onClick: () => {} }
        ]
      );
    }, true);
  }

  /* ================= 0.1.5: 多信号内容仿冒判定 + 本地疑似名单 ================= */
  function collectPageData() {
    const text = document.body ? document.body.innerText : '';
    const title = document.title || '';
    // 冒称类强信号只认"自述"位置：页面标题 + h1/h2 大标题
    // （不含 h3 —— 搜索引擎结果标题大量使用 h3，仅出现在正文/摘要不算）
    const headlineText = title + '\n' + Array.from(document.querySelectorAll('h1, h2'))
      .slice(0, 20).map((h) => h.textContent).join('\n');
    const images = Array.from(document.images || []).slice(0, 80).map((img) =>
      img.currentSrc || img.src || img.getAttribute('data-src') || '');
    const favicon = Array.from(document.querySelectorAll('link[rel*="icon"]')).map((l) => l.href || '').pop() || '';
    const DSDL = SDS.scan({
      pageUrl: location.href, title: title, bodyText: text, headlineText: headlineText,
      imageSrcs: images, faviconUrl: favicon,
      domainIsOfficial: SD.isOfficialHost(location.hostname)
    });
    return {
      context: DSDL.contextTerms.length > 0,
      impersonation: DSDL.impersonationTerms,
      claim: DSDL.headlineClaim,
      cta: DSDL.downloadCta,
      logo: DSDL.logo,
      reasons: DSDL.reasons
    };
  }

  function contentImpersonationCheck() {
    if (paused) return;
    // 搜索引擎/门户结果页永不参与内容冒称判定（摘要里会出现任意关键词）
    if (SD.isSearchPage(location.hostname, location.pathname)) return;
    const v = SD.domainVerdict(location.href);
    if (v.level === 'official') return;

    const data = collectPageData();
    const strong = data.impersonation.length > 0 || data.claim.length > 0;
    const support = data.cta.length > 0 || data.logo;
    if (!(data.context && strong && support)) return; // 多信号组合，视频站纯文字不触发

    const skey = SD.suspectedKey(location.hostname, location.pathname);
    // 登录入口检测：有登录入口 -> 账号风险提示；无登录入口 -> 盗版资源病毒提示
    const hasLogin = hasLoginEntry();
    if (hasLogin) {
      banner('impersonation',
        '<b>页面内有仿冒内容。</b>当前网址与 Steam 正版网址不同，但页面出现 Steam 相关软件冒称及品牌/下载特征（' +
        data.reasons.join('；') + '）。已将 <b>' + skey + '</b> 记入本地疑似仿冒名单：仍可访问，但后续将以不安全方式持续提醒。');
    } else {
      banner('impersonation',
        '<b>盗版资源风险提醒。</b>该网站以 Steam 相关名义分发疑似破解/盗版资源（' +
        data.reasons.join('；') + '），且页面没有官方登录入口。' +
        '<b>破解版资源可能带有病毒或捆绑木马</b>，请谨慎下载和运行；正版游戏请通过 Steam 官方客户端购买。' +
        '已将 <b>' + skey + '</b> 记入本地疑似仿冒名单。');
    }
    sendMsg({ type: 'SD_FLAG_SUSPECTED', host: location.hostname, path: location.pathname, reasons: data.reasons, url: location.href });
    sendMsg({ type: 'SD_BUMP', field: 'warned' });
  }

  // 登录入口检测：密码输入框，或页面可见"登录/注册"类文案/链接
  function hasLoginEntry() {
    if (document.querySelector('input[type=password]')) return true;
    const text = document.body ? document.body.innerText : '';
    return /(登录|登入|注 ?册|login|register|sign ?in)/i.test(text);
  }

  // 疑似名单命中提醒（键 = 站点键；多租户平台含路径段）
  function suspectedListReminder() {
    if (paused) return;
    const skey = SD.suspectedKey(location.hostname, location.pathname);
    chrome.storage.local.get('sdSuspected').then((d) => {
      const rec = d.sdSuspected && d.sdSuspected[skey];
      if (rec) {
        banner('suspected',
          '<b>不安全网站提醒。</b>' + skey + ' 此前被本机标记为疑似仿冒 Steam 的网站' +
          (rec.reasons && rec.reasons.length ? '（' + rec.reasons.join('；') + '）' : '') +
          '。请谨慎输入任何账号信息。');
      }
    });
  }

  // 黑名单域名重进提醒：域名级仿冒判定曾拦截过该站，用户选过"仍要访问"后
  // 放行期内不重复拦截，但每次进入都持续警示
  function blockedListReminder() {
    if (paused) return;
    if (SD.isOfficialHost(location.hostname)) return;
    const rd = SD.registeredDomain(location.hostname);
    const skey = SD.suspectedKey(location.hostname, location.pathname);
    chrome.storage.local.get('sdBlocked').then((d) => {
      const blocked = d.sdBlocked || {};
      const rec = blocked[rd] || blocked[skey];
      if (!rec) return;
      // 已识别第三方平台另有横幅，不叠加
      if (SD.KNOWN_THIRD_PARTY[rd]) return;
      banner('blockedremind',
        '<b>风险网站提醒。</b>' + (rd || skey) + ' 此前被 Steam Defender 判定为疑似仿冒域名并拦截' +
        '（共 ' + (rec.count || 1) + ' 次）。你选择过继续访问，请勿在本站输入 Steam 账号、密码或令牌。');
    });
  }

  /* ================= 0.1.5: 假下载按钮跳转拦截 ================= */
  function fakeDownloadGuard() {
    document.addEventListener('click', (e) => {
      if (paused) return;
      // 搜索结果页不拦：搜索结果的链接本来就是跳转到对应页面的，
      // 标题含"下载"字样不代表它是下载按钮
      if (SD.isSearchPage(location.hostname, location.pathname)) return;
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      const text = (a.textContent || a.innerText || a.title || '').trim();
      // 文章/标题式长文案不是下载按钮（真实下载按钮文案都很短）
      if (text.length > 40) return;
      const cls = SD.classifyDownloadClick(location.href, a.href, text);
      if (!cls.looksLikeFakeDownload) return;
      if (sessionStorage.getItem('sdAllow-' + a.href) === '1') { sessionStorage.removeItem('sdAllow-' + a.href); return; }
      e.preventDefault(); e.stopPropagation();
      confirmDialog(
        '这不是下载，而是跳转',
        '<p>你点击了名为"下载"的按钮，但它不会下载文件，而是会跳转到另一个网站：<b>' + cls.targetHost + '</b>。</p>' +
        '<p>这是仿冒/诱导网站的常见手法。确认了解后仍要访问吗？</p>',
        [
          { text: '仍要访问', style: 'danger', onClick: () => {
              sessionStorage.setItem('sdAllow-' + a.href, '1');
              window.location.href = a.href;
            } },
          { text: '取消，留在本页', style: 'safe', onClick: () => {} }
        ]
      );
      sendMsg({ type: 'SD_BUMP', field: 'warned' });
    }, true);
  }

  /* ================= 0.2.2: Steam logo 品牌图像检测 =================
   * 场景：标题干净的仿冒站（如 coolplay.cc），正文可能一个 steam 字都没有，
   * 却贴着 Steam 品牌横幅/logo。
   * 门槛：页面有 Steam 语境词（标准模式），或有盗版分发特征词（strict 模式，
   * 后台用更高置信度判定）。候选图含懒加载 data-src；小图标走色板+形状双路径，
   * 大横幅走高阈值色板路径。 */
  let logoChecked = false;
  function logoBrandCheck() {
    if (paused || flagged || logoChecked) return;
    if (SD.isOfficialHost(location.hostname) || SD.isSearchPage(location.hostname, location.pathname)) return;
    logoChecked = true; // 每页只查一次（图片加载靠重扫序列等待）

    const text = document.title + ' ' + (document.body ? document.body.innerText.slice(0, 30000) : '');
    const hasContext = /steam|蒸汽|蒸气/i.test(text);
    const hasPiracy = SD.PIRACY_RE.test(text);
    if (!hasContext && !hasPiracy) return; // 既无 Steam 语境也无盗版分发特征，不判

    // 候选：favicon + 图片（含懒加载 data-src；未加载的按未知尺寸放行，后台按位图尺寸分级）
    const cands = [];
    const fav = document.querySelector('link[rel*="icon"]');
    if (fav && fav.href) cands.push(fav.href);
    for (const img of Array.from(document.images).slice(0, 200)) {
      const raw = (img.currentSrc && img.currentSrc.indexOf('data:') !== 0 && img.currentSrc) ||
                  (img.src && img.src.indexOf('data:') !== 0 && img.src) ||
                  img.getAttribute('data-src') || '';
      if (!raw) continue;
      let u;
      try { u = new URL(raw, location.href).href; } catch (e) { continue; }
      const w = img.naturalWidth || 0, h = img.naturalHeight || 0;
      if (w > 0 && h > 0) {
        const ar = w / h;
        if (ar < 0.4 || ar > 2.6) continue; // 已知极端长条图（如 9:16 竖图）排除
      }
      if (cands.indexOf(u) === -1) cands.push(u);
      if (cands.length >= 12) break;
    }
    if (!cands.length) return;

    chrome.runtime.sendMessage({ type: 'SD_CHECK_LOGOS', urls: cands, strict: !hasContext }, (res) => {
      if (!res || !res.matched || !res.matched.length) return;
      if (document.getElementById('sd-banner-impersonation')) { flagged = true; return; }
      flagged = true;
      const skey = SD.suspectedKey(location.hostname, location.pathname);
      const reason = hasContext
        ? '页面使用疑似 Steam 品牌图像（logo 色板/形状比对命中）'
        : '页面使用疑似 Steam 品牌横幅，且具有盗版资源分发特征';
      if (hasLoginEntry()) {
        banner('impersonation',
          '<b>页面内有仿冒内容。</b>当前域名不是 Steam 官方，但页面使用了疑似 Steam 品牌图像（含改色版）。' +
          '已将 <b>' + skey + '</b> 记入本地疑似仿冒名单：仍可访问，但以不安全方式提醒。');
      } else {
        banner('impersonation',
          '<b>盗版资源风险提醒。</b>该网站使用 Steam 品牌图像分发疑似破解/盗版资源，页面无官方登录入口。' +
          '<b>破解版资源可能带有病毒或捆绑木马</b>，请谨慎下载运行；正版请通过 Steam 官方客户端购买。' +
          '已将 <b>' + skey + '</b> 记入本地疑似仿冒名单。');
      }
      sendMsg({ type: 'SD_FLAG_SUSPECTED', host: location.hostname, path: location.pathname, reasons: [reason], url: location.href });
      sendMsg({ type: 'SD_BUMP', field: 'warned' });
    });
  }

  /* ================= 通用确认对话框 ================= */
  let overlay = null;
  function confirmDialog(title, html, buttons) {
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.className = 'sd-overlay';
    const box = document.createElement('div');
    box.className = 'sd-dialog';
    const h = document.createElement('h2');
    h.textContent = title;
    const body = document.createElement('div');
    body.className = 'sd-dialog-body';
    body.innerHTML = html; // 全部为扩展构造文案
    const btns = document.createElement('div');
    btns.className = 'sd-dialog-btns';
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.className = 'sd-btn sd-' + (b.style || 'safe');
      el.textContent = b.text;
      el.addEventListener('click', () => { overlay.remove(); overlay = null; b.onClick(el); });
      btns.appendChild(el);
    });
    box.appendChild(h); box.appendChild(body); box.appendChild(btns);
    overlay.appendChild(box);
    (document.body || document.documentElement).appendChild(overlay);
  }

  /* ================= 疑似名单命中消息（来自 background 导航钩子） ================= */
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SD_SUSPECTED_LIST_HIT') suspectedListReminder();
  });

  /* ================= 启动 ================= */
  function start() {
    try { openIdBanner(); } catch (e) {}
    try { suspectedListReminder(); } catch (e) {}
    try { thirdPartyBanner(); } catch (e) {}
    try { blockedListReminder(); } catch (e) {}
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      start();
      try { watchForms(); } catch (e) {}
      try { fakeDownloadGuard(); } catch (e) {}
      scheduleContentScans();
    });
  } else {
    start();
    try { watchForms(); fakeDownloadGuard(); } catch (e) {}
    scheduleContentScans();
  }

  /* ================= SPA 内容重扫（核心） =================
   * 现代仿冒站多为前端渲染：DOMContentLoaded 时正文/图片/下载区尚未出现，
   * 只扫一次必然漏检。策略：
   *   1. 固定延迟重试序列（0.5s ~ 24s），覆盖渐进渲染；
   *   2. MutationObserver 防抖 800ms，DOM 变化即重扫；
   *   3. 命中后或 60s 后停止，控制开销。
   * banner() 按类型去重，疑似名单写入是幂等的，重复扫描无副作用。 */
  let flagged = false;
  let contentScanTimer = null;
  let contentObserver = null;

  function runContentScans() {
    if (paused || flagged) return;
    try { softwareReminder(); } catch (e) {}
    try { contentImpersonationCheck(); } catch (e) {}
    try { thirdPartyBanner(); } catch (e) {} // 覆盖加载后才跳转到平台域名的情况
    try { blockedListReminder(); } catch (e) {}
    try { logoBrandCheck(); } catch (e) {}
    if (document.getElementById('sd-banner-impersonation')) flagged = true;
  }

  function scheduleContentScans() {
    [500, 1500, 3000, 6000, 10000, 16000, 24000].forEach((d) => setTimeout(runContentScans, d));

    const startObs = () => {
      if (!document.body) { setTimeout(startObs, 200); return; }
      contentObserver = new MutationObserver(() => {
        if (contentScanTimer) return;
        contentScanTimer = setTimeout(() => {
          contentScanTimer = null;
          runContentScans();
          if (flagged && contentObserver) { contentObserver.disconnect(); }
        }, 800);
      });
      contentObserver.observe(document.body, { childList: true, subtree: true });
      // 60 秒后停止观察，避免长期开销
      setTimeout(() => { if (contentObserver) contentObserver.disconnect(); }, 60000);
    };
    startObs();
  }

  // SPA 路由变化：URL 变化时重新做内容级检测与 OpenID 提示
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      flagged = false; // 新页面重新检测
      logoChecked = false;
      dismissedKinds.clear(); // 新页面重新允许提醒
      try { openIdBanner(); } catch (e) {}
      try { thirdPartyBanner(); } catch (e) {}
      try { blockedListReminder(); } catch (e) {}
      runContentScans();
    }
  }, 1500);
})();
