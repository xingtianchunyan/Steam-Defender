/*
 * Steam Defender - F3 交易前置核验守卫（仅在 steamcommunity.com 注入）
 * 职责：
 *   1. 识别 tradeoffer 页面，解析伙伴身份与双方物品（MAIN world 数据优先，DOM 降级）
 *   2. 进入页面时与本地交易卡档案比对（R1/R2/R3 规则）
 *   3. 拦截"确认交易"类按钮，弹出预期交易卡（可复制到手机核对）
 *   4. 检测"已取消"状态，标记档案卡片（激活 R3 检测窗口）
 * 原则：解析失败永不阻塞正常交易（熔断降级）。
 */
'use strict';
(function () {
  const SDT = self.SDTrade;
  if (!SDT) return;

  const CARDS_KEY = 'sdTradeCards';
  const MAX_CARDS = 20;
  const CONFIRM_RE = /确认交易|接受交易|在交易中确认|确认报价|Confirm Trade|Accept Trade/i;
  const CANCEL_RE = /已取消|被取消|Trade Canceled|cancelled|no longer available|已过期/i;

  /* ---------- 本地档案 ---------- */
  function getCards() {
    return new Promise((resolve) => {
      chrome.storage.local.get(CARDS_KEY).then((d) => resolve(d[CARDS_KEY] || [])).catch(() => resolve([]));
    });
  }
  function saveCards(cards) {
    return chrome.storage.local.set({ [CARDS_KEY]: cards.slice(-MAX_CARDS) });
  }

  /* ---------- 页面数据（MAIN world + DOM 降级） ---------- */
  let mainData = null;
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.type === 'SD_TRADE_DATA' && e.data.data) {
      mainData = e.data.data;
      try { onTradeData(); } catch (err) {}
    }
  });

  function currentSummary() {
    const out = {
      ts: Date.now(),
      offerUrl: location.href,
      partnerName: '', steamId64: '',
      myItems: [], theirItems: [], degraded: false
    };
    // 伙伴 SteamID：优先 URL ?partner=（创建报价页），其次 DOM 中的对方资料链接
    const m = location.href.match(/[?&]partner=(\d+)/);
    if (m) out.steamId64 = SDT.accountIdToSteamID64(m[1]);
    if (!out.steamId64 || !out.partnerName) {
      const links = Array.from(document.querySelectorAll('a[href*="/profiles/"], a[href*="/id/"]'));
      const selfId = mainData && mainData.selfSteamId;
      for (const a of links) {
        const pm = (a.getAttribute('href') || '').match(/\/profiles\/(\d{17})/);
        if (pm && (!selfId || pm[1] !== selfId)) {
          out.steamId64 = out.steamId64 || pm[1];
          const name = (a.textContent || '').trim();
          if (name && name.length < 40 && !/inventory|库存/i.test(name)) out.partnerName = out.partnerName || name;
        }
      }
    }
    // 名称兜底：头像 alt / trade_partner 区块
    if (!out.partnerName) {
      const el = document.querySelector('.trade_partner_headline, .offerhead .player_name, [class*="trade_partner"] .playerAvatar img, .playerAvatar img');
      if (el) out.partnerName = (el.alt || el.textContent || '').trim().slice(0, 40);
    }
    // 物品：MAIN world 数据优先
    if (mainData) {
      out.myItems = mainData.myItems || [];
      out.theirItems = mainData.theirItems || [];
    }
    if (!out.myItems.length && !out.theirItems.length) {
      // DOM 降级：物品槽数量 + alt 名称
      const slots = document.querySelectorAll('.trade_item, .inventory_item, [class*="trade_slot"] img, .tradeoffer_item_items img');
      let mine = [], theirs = [];
      slots.forEach((img) => {
        const name = (img.getAttribute && (img.getAttribute('alt') || '')) || '';
        const side = img.closest('[class*="me"], [class*="your"]');
        (side ? mine : theirs).push(name || '未命名物品');
      });
      if (mine.length || theirs.length) { out.myItems = mine; out.theirItems = theirs; }
    }
    out.degraded = !out.steamId64 && !out.partnerName;
    return out;
  }

  /* ---------- 比对横幅 ---------- */
  function tradeBanner(kind, html, links) {
    if (document.getElementById('sd-tb-' + kind)) return;
    const bar = document.createElement('div');
    bar.id = 'sd-tb-' + kind;
    bar.className = 'sd-banner sd-' + kind;
    const span = document.createElement('span');
    span.className = 'sd-banner-text';
    span.innerHTML = html;
    bar.appendChild(span);
    (links || []).forEach((l) => {
      const a = document.createElement('a');
      a.className = 'sd-banner-btn';
      a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = l.text;
      bar.appendChild(a);
    });
    const close = document.createElement('button');
    close.className = 'sd-banner-close';
    close.textContent = '×';
    close.title = '本次访问内关闭提醒';
    close.addEventListener('click', () => bar.remove());
    bar.appendChild(close);
    document.documentElement.appendChild(bar);
    setTimeout(() => { if (bar.isConnected) bar.style.animation = 'sd-flash 1s linear infinite'; }, 5000);
  }

  const RESCUE_LINKS = [
    { text: '撤销 API Key', url: 'https://steamcommunity.com/my/apikey' },
    { text: '修改密码', url: 'https://store.steampowered.com/account/' },
    { text: '交易保护说明', url: 'https://help.steampowered.com/zh-cn/faqs/view/365F-4BEE-2AE2-7BDD' }
  ];

  let checked = false;
  function onTradeData() { checkPage(); }

  async function checkPage() {
    if (checked) return;
    if (!/\/tradeoffer(\/|$|\?)/.test(location.pathname + location.search)) return;
    const cur = currentSummary();
    if (cur.degraded) return; // 解析失败熔断：不干扰
    const cards = await getCards();

    // 标记"已取消"：当前页显示取消状态时，更新档案里同伙伴的卡
    const pageText = (document.body ? document.body.innerText : '').slice(0, 3000);
    if (CANCEL_RE.test(pageText)) {
      let changed = false;
      cards.forEach((c) => {
        if (c.status !== 'canceled' && SDT.normalizeName(c.partnerName) === SDT.normalizeName(cur.partnerName)) {
          c.status = 'canceled'; changed = true;
        }
      });
      if (changed) await saveCards(cards);
    }

    const verdicts = SDT.compareCards(cur, cards);
    checked = true; // 比对一次即可（卡片快照另行触发）
    if (!verdicts.length) return;
    const hasRed = verdicts.some((v) => v.level === 'red');
    tradeBanner(hasRed ? 'impersonation' : 'software',
      '<b>' + (hasRed ? '⚠ 交易风险警告' : '交易核对提醒') + '。</b>' +
      verdicts.map((v) => '[' + v.rule + '] ' + v.reason).join('<br>') +
      (hasRed ? '<br><b>建议：不要确认本交易。若已泄露过账号，请立即修改密码并撤销 API Key。</b>' : ''),
      hasRed ? RESCUE_LINKS : []);
  }

  /* ---------- 交易卡覆盖层 ---------- */
  let verified = false;
  function tradeCardOverlay(cur, onProceed) {
    const overlay = document.createElement('div');
    overlay.className = 'sd-overlay';
    const box = document.createElement('div');
    box.className = 'sd-tradecard';
    const items = (arr) => SDT.normalizeItems(arr);
    const my = items(cur.myItems), their = items(cur.theirItems);
    box.innerHTML =
      '<h2>预期交易卡</h2>' +
      '<div class="tc-row"><span>交易对象</span><b>' + (cur.partnerName || '未知') + '</b></div>' +
      '<div class="tc-row"><span>SteamID64</span><b class="tc-id">' + (cur.steamId64 || '未知') +
      '（末8位 ' + SDT.shortId(cur.steamId64) + '）</b></div>' +
      '<div class="tc-row"><span>你给出</span><b>' + my.length + ' 件：' + (my.join('、') || '无') + '</b></div>' +
      '<div class="tc-row"><span>对方给出</span><b>' + their.length + ' 件：' + (their.join('、') || '无') + '</b></div>' +
      '<div class="tc-check">📱 手机确认前逐项对照：<br>1. 对方名字完全一致 2. SteamID64 末8位一致 3. 物品数量与名称逐项一致<br>' +
      '任何一项不符 → 立即取消，修改密码并撤销 API Key。</div>' +
      '<div class="tc-tip">在 Steam 客户端内交易无法被扩展覆盖：贵重交易建议复制链接到浏览器中操作。</div>';
    const btns = document.createElement('div');
    btns.className = 'sd-dialog-btns';
    const mk = (text, cls, fn) => {
      const b = document.createElement('button');
      b.className = 'sd-btn sd-' + cls; b.textContent = text;
      b.addEventListener('click', fn);
      btns.appendChild(b);
    };
    mk('复制交易卡', 'safe', () => {
      const text = SDT.formatCardText(cur);
      if (navigator.clipboard) navigator.clipboard.writeText(text);
      const b = btns.children[0]; b.textContent = '已复制到剪贴板';
      setTimeout(() => { b.textContent = '复制交易卡'; }, 1500);
    });
    mk('我已核对，继续确认', 'danger', () => {
      overlay.remove();
      verified = true;
      saveCard(cur);
      onProceed();
    });
    mk('取消交易操作', 'safe', () => overlay.remove());
    box.appendChild(btns);
    overlay.appendChild(box);
    (document.body || document.documentElement).appendChild(overlay);
  }

  async function saveCard(cur) {
    const cards = await getCards();
    cards.push({
      ts: cur.ts, partnerName: cur.partnerName, steamId64: cur.steamId64,
      offerUrl: cur.offerUrl, myItems: cur.myItems, theirItems: cur.theirItems,
      status: 'confirmed'
    });
    await saveCards(cards);
  }

  /* ---------- 拦截确认按钮 ---------- */
  document.addEventListener('click', (e) => {
    if (verified) return;
    const btn = e.target.closest && e.target.closest('button, .btn_green_steamui, .DialogButton, div[class*="confirm"]');
    if (!btn) return;
    const text = (btn.textContent || '').trim();
    if (!CONFIRM_RE.test(text)) return;
    if (!/\/tradeoffer(\/|$|\?)/.test(location.pathname + location.search)) return;

    const cur = currentSummary();
    if (cur.degraded) return; // 熔断：解析失败不拦截

    e.preventDefault(); e.stopPropagation();
    tradeCardOverlay(cur, () => {
      // 放行：重放一次点击（verified 已置位，拦截层放行）
      btn.click();
    });
  }, true);

  /* ---------- 启动 ---------- */
  function start() {
    try { window.postMessage({ type: 'SD_TRADE_DATA_REQ' }, '*'); } catch (e) {}
    setTimeout(checkPage, 800);
    setTimeout(checkPage, 3000);
    setTimeout(checkPage, 8000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
