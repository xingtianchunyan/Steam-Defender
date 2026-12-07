/*
 * Steam Defender - F3 交易前置核验：规则引擎（纯函数，无浏览器依赖）
 * 交易卡（TradeCard）：
 *   { ts, partnerName, steamId64, offerUrl, myItems:[], theirItems:[], status }
 *   status: 'confirmed' 用户核对后放行 | 'canceled' 检测到报价被取消 | 'active'
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SDTrade = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BASE = 76561197960265728n; // SteamID64 偏移基数
  const WINDOW_48H = 48 * 3600 * 1000;

  // accountId（URL ?partner= 参数）-> SteamID64 字符串
  function accountIdToSteamID64(accountId) {
    try { return (BASE + BigInt(accountId)).toString(); }
    catch (e) { return ''; }
  }

  function normalizeName(s) { return (s || '').trim().toLowerCase(); }

  function normalizeItems(items) {
    return (items || []).map(function (x) {
      return typeof x === 'string' ? x.trim() : ((x && (x.name || x.market_hash_name || x.market_name)) || '');
    }).filter(Boolean).sort();
  }

  function itemsEqual(a, b) {
    return JSON.stringify(normalizeItems(a)) === JSON.stringify(normalizeItems(b));
  }

  function shortId(id) {
    const s = String(id || '');
    return s ? '…' + s.slice(-8) : '未知';
  }

  /*
   * compareCards(current, archived) -> [{level:'red'|'amber', rule, reason}]
   * R1 相似账号顶替：同名伙伴但 SteamID64 不同（48h 内）-> red
   * R2 物品清单变化：同 SteamID64 但任一方物品集合不同（48h 内）-> amber
   * R3 取消后顶替：同名伙伴此前报价被取消，随后出现新报价（48h 内）-> red
   */
  function compareCards(current, archived) {
    const out = [];
    const curName = normalizeName(current.partnerName);
    const curId = String(current.steamId64 || '');
    const curTs = current.ts || Date.now();
    if (!curName) return out;

    (archived || []).forEach(function (c) {
      if (!c || !normalizeName(c.partnerName)) return;
      const sameName = curName === normalizeName(c.partnerName);
      const sameId = !!curId && curId === String(c.steamId64 || '');
      const dt = Math.abs(curTs - (c.ts || 0));

      if (sameName && !sameId && dt < WINDOW_48H) {
        out.push({
          level: 'red', rule: 'R1',
          reason: '同名账号但 SteamID 不同（历史 ' + shortId(c.steamId64) + ' → 当前 ' + shortId(curId) +
            '）。这是交易重定向骗局的核心特征：仿冒账号顶着同样的名字和头像。'
        });
      }
      if (sameId && dt < WINDOW_48H &&
          (!itemsEqual(current.myItems, c.myItems) || !itemsEqual(current.theirItems, c.theirItems))) {
        out.push({
          level: 'amber', rule: 'R2',
          reason: '对方 SteamID 相同，但物品清单与 ' + new Date(c.ts).toLocaleString('zh-CN') +
            ' 的记录不同。请逐项核对双方物品。'
        });
      }
      if (sameName && c.status === 'canceled' && dt < WINDOW_48H) {
        out.push({
          level: 'red', rule: 'R3',
          reason: '与 ' + normalizeName(c.partnerName) + ' 的上一笔交易在 48 小时内被取消，随后出现了新的同名交易。' +
            '典型手法：骗子用你的 API Key 取消原报价，再发来不等价的仿冒报价。'
        });
      }
    });
    return out;
  }

  // 生成可复制到手机备忘录的纯文本交易卡
  function formatCardText(card) {
    const my = normalizeItems(card.myItems), their = normalizeItems(card.theirItems);
    return [
      '【Steam 交易核对卡】',
      '交易对象：' + (card.partnerName || '未知'),
      'SteamID64：' + (card.steamId64 || '未知') + '（末8位：' + shortId(card.steamId64) + '）',
      '你给出（' + my.length + ' 件）：' + (my.join('、') || '无'),
      '对方给出（' + their.length + ' 件）：' + (their.join('、') || '无'),
      '时间：' + new Date(card.ts || Date.now()).toLocaleString('zh-CN'),
      '',
      '手机确认前逐项核对：',
      '1. 对方名字完全一致',
      '2. SteamID64 末8位一致',
      '3. 物品数量与名称逐项一致',
      '任何一项不符 → 立即取消，并修改密码 + 撤销 API Key：',
      'https://steamcommunity.com/my/apikey'
    ].join('\n');
  }

  return {
    BASE: BASE,
    WINDOW_48H: WINDOW_48H,
    accountIdToSteamID64: accountIdToSteamID64,
    normalizeName: normalizeName,
    normalizeItems: normalizeItems,
    itemsEqual: itemsEqual,
    shortId: shortId,
    compareCards: compareCards,
    formatCardText: formatCardText
  };
});
