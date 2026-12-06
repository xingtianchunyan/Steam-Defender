(function (root) {
  "use strict";

  const rules = Object.freeze({
    version: 1,
    releasedAt: "2026-10-06T00:00:00Z",

    // Steam 官方支持页面列出的登录入口。仅这些精确主机可索取凭据。
    officialLoginHosts: Object.freeze([
      "www.steampowered.com",
      "store.steampowered.com",
      "steamcommunity.com",
      "help.steampowered.com"
    ]),

    // Valve 控制的域名。子域名只标记为 Valve 网络，不自动获得登录权限。
    valveDomains: Object.freeze([
      "steampowered.com",
      "steamcommunity.com",
      "steamstatic.com",
      "steamusercontent.com",
      "steamcontent.com",
      "steamserver.net",
      "valvesoftware.com"
    ]),

    brandTokens: Object.freeze([
      "steam",
      "steamcommunity",
      "steampowered"
    ]),

    // 首个公开版本不附带未经复核的第三方黑名单。
    knownMaliciousHosts: Object.freeze([]),

    // 仅用于本地演示和测试；.invalid 由标准保留，不会解析到真实网站。
    demonstrationHosts: Object.freeze([
      "steam-login.invalid"
    ]),

    // 已识别的品牌/技术域名关系。仅用于解释跨域 OpenID 流程，不授予白名单信任。
    openIdRelationships: Object.freeze([
      Object.freeze({
        sourceDomain: "c5game.com",
        relyingDomain: "imbastar.com",
        label: "C5GAME / Imbastar",
        assurance: "recognized-not-trusted"
      })
    ])
  });

  root.SteamDefenderRules = rules;
  if (typeof module !== "undefined" && module.exports) module.exports = rules;
})(typeof globalThis !== "undefined" ? globalThis : this);
