/*
 * Steam Defender - 诈骗/防骗案例库（静态数据，随版本更新）
 * 来源：Reddit r/SteamScams、Steam 官方帮助、卡巴斯基、BUFF、5EPlay、虎嗅、HK01 等
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SDCases = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 诈骗案例：真实受骗经历与骗局披露
  const SCAM_CASES = [
    { title: 'r/SteamScams 社区：持续的 Steam 受骗报告与讨论', source: 'Reddit', lang: '英文', url: 'https://www.reddit.com/r/SteamScams/' },
    { title: '假"账号被举报"私信骗局：点开链接就中招', source: 'Reddit r/Steam', lang: '英文', url: 'https://www.reddit.com/r/Steam/comments/1ws2zsc/scam_warning_if_somebody_messages_you_saying_your/' },
    { title: '新一轮 Steam 钓鱼链接正在传播，切勿点击', source: 'Reddit r/gaming', lang: '英文', url: 'https://www.reddit.com/r/gaming/comments/1i2jghb/new_phishing_link_going_around_on_steam_do_not/' },
    { title: 'Steam 客户端被注入恶意软件的案例视频', source: 'Reddit r/SteamScams', lang: '英文', url: 'https://www.reddit.com/r/SteamScams/comments/1uaifpd/steam_clients_being_injected_with_malware_video/' },
    { title: '假冒 Steam 客服盗取全部 Dota 2 饰品（亲历）', source: 'Reddit r/SteamScams', lang: '中文', url: 'https://www.reddit.com/r/SteamScams/comments/1s0gfq1/my_steam_account_was_hacked_by_fake_steam_support/?tl=zh-hans' },
    { title: '假 PUBG 锦标赛钓鱼：德国系列锦标赛骗局', source: 'Reddit r/SteamScams', lang: '中文', url: 'https://www.reddit.com/r/SteamScams/comments/1lrvb61/steam_phishing_scam_for_fake_pubg_german_series/?tl=zh-hans' },
    { title: '内地 Steam 玩家被钓鱼损失万元：越在意账号越容易被骗', source: 'HK01', lang: '中文', url: 'https://www.hk01.com/%E9%81%8A%E6%88%B2%E5%8B%95%E6%BC%AB/910853/' },
    { title: 'Steam 新骗局再出现，数百万用户处于危险之中', source: '知乎专栏', lang: '中文', url: 'https://zhuanlan.zhihu.com/p/572424919' },
    { title: '比"Steam游戏管家"更缺德的骗子出现了', source: '虎嗅', lang: '中文', url: 'https://m.huxiu.com/aibrief/9694.html' },
    { title: 'Steam API Key 诈骗：交易被悄悄换到别的账号', source: 'SteamVaults', lang: '中文', url: 'https://steamvaults.org/zh-CN/blog/steam-api-key-scam' },
    { title: '卡巴斯基：黑产如何从 Steam 玩家身上赚钱', source: '卡巴斯基', lang: '中文', url: 'https://www.kaspersky.com.cn/blog/enjoy-your-steam-how-criminals-make-money-on-gamers/3935/' },
    { title: '"我差点栽进这辈子见过最狡猾的骗局"', source: 'Reddit r/SteamScams', lang: '英文', url: 'https://www.reddit.com/r/SteamScams/comments/1oul20c/i_almost_fall_for_the_most_tricky_scam_of_my_life/' }
  ];

  // 防骗案例：官方与非官方的识别/自救/防护指南
  const ANTI_CASES = [
    { title: 'Steam 官方：如何举报骗子、盗号者或钓鱼者', source: 'Steam 官方', lang: '中文', url: 'https://help.steampowered.com/zh-cn/faqs/view/4D07-D139-587C-2090' },
    { title: 'Steam 官方：常见诈骗 FAQ（信任诈骗与交易诈骗）', source: 'Steam 官方', lang: '英文', url: 'https://help.steampowered.com/en/faqs/view/70E6-991B-233B-A37B' },
    { title: 'Steam 官方：交易重定向骗局说明', source: 'Steam 官方', lang: '中文', url: 'https://help.steampowered.com/zh-cn/faqs/view/7F4E-1D40-43D0-73FD' },
    { title: 'Steam 官方：假锦标赛欺诈与自救', source: 'Steam 官方', lang: '中文', url: 'https://help.steampowered.com/zh-cn/faqs/view/4081-BACF-CA77-27F0' },
    { title: 'Steam 官方：物品丢失或被盗后的处理流程', source: 'Steam 官方', lang: '中文', url: 'https://help.steampowered.com/zh-cn/faqs/view/3BDC-9523-C02B-7075' },
    { title: 'r/Steam 官方 Wiki：骗局类型大全', source: 'Reddit', lang: '英文', url: 'https://www.reddit.com/r/Steam/wiki/scamtypes/' },
    { title: 'Steam 社区防骗指南（持续更新）', source: 'Steam 社区', lang: '英文', url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=2569847731' },
    { title: 'BUFF 防骗指南：近期短信诈骗案例解析', source: 'BUFF', lang: '中文', url: 'https://buff.163.com/s/news-detail_share.html?article_type=1&from_app=0&article_id=26155&comment_type=211' },
    { title: '5EPlay：骗术更新！Steam 防骗方法一览', source: '5EPlay', lang: '中文', url: 'https://csgo.5eplay.com/article/231128sy31x4' },
    { title: 'Steam 饰品交易防骗指南', source: '狸花工坊', lang: '中文', url: 'https://tabbywork.com/newsDetail/5feae512916296524339aea8' },
    { title: 'CS2 饰品交易中的欺诈识别与防护', source: 'CM Alliance', lang: '英文', url: 'https://www.cm-alliance.com/cybersecurity-blog/how-to-identify-and-prevent-fraud-in-cs2-skin-trading' },
    { title: '游戏诈骗科普：黑客如何欺骗玩家', source: 'KnowledgeFlow', lang: '中文', url: 'https://knowledgeflow.org/zh/gaming-scams-how-hackers-trick-gamers/' }
  ];

  return { SCAM_CASES: SCAM_CASES, ANTI_CASES: ANTI_CASES };
});
