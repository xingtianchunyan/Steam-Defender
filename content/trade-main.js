/*
 * Steam Defender - F3 MAIN world 桥（运行在页面主世界）
 * 读取 Steam 交易页面的全局变量（g_rgCurrentTradeStatus / g_rgAssets / g_steamID），
 * 通过 postMessage 提供给扩展的 ISOLATED 脚本（content/trade-guard.js）。
 * 读取失败时返回 null，由守卫侧降级到 DOM 解析。
 */
(function () {
  'use strict';

  function sideItems(x) {
    try {
      if (!x || !x.assets) return [];
      return x.assets.map(function (a) {
        const A = window.g_rgAssets;
        const ctx = A && A[a.appid] && A[a.appid][a.contextid];
        const info = ctx && (ctx[a.assetid] || ctx[a.classid]);
        return info ? (info.name || info.market_hash_name || info.market_name || null) : null;
      }).filter(Boolean);
    } catch (e) { return []; }
  }

  function extract() {
    try {
      const st = window.g_rgCurrentTradeStatus;
      if (!st) return null;
      return {
        myItems: sideItems(st.me),
        theirItems: sideItems(st.them),
        selfSteamId: window.g_steamID || null
      };
    } catch (e) { return null; }
  }

  window.addEventListener('message', function (e) {
    if (e.source === window && e.data && e.data.type === 'SD_TRADE_DATA_REQ') {
      window.postMessage({ type: 'SD_TRADE_DATA', data: extract() }, '*');
    }
  });

  // 页面渲染后主动广播（兜底，覆盖被动请求失败的情况）
  [1000, 3000, 6000, 10000].forEach(function (d) {
    setTimeout(function () { window.postMessage({ type: 'SD_TRADE_DATA', data: extract() }, '*'); }, d);
  });
})();
