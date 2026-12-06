/* Steam Defender - 检测测试套件（Node 运行，纯函数级） */
'use strict';
const path = require('path');
const SD = require(path.join(__dirname, '..', 'common', 'detect.js'));
const SDS = require(path.join(__dirname, '..', 'common', 'content-signals.js'));
const SDT = require(path.join(__dirname, '..', 'common', 'trade.js'));

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}

console.log('T1 官方域名识别');
t('store.steampowered.com 是官方', SD.domainVerdict('https://store.steampowered.com/').level === 'official');
t('login.steampowered.com 是官方', SD.domainVerdict('https://login.steampowered.com/openid/').level === 'official');
t('steamcommunity.com 是官方', SD.domainVerdict('https://steamcommunity.com/trade').level === 'official');

console.log('T2 拼写仿冒');
t('steamcommunlty.com 判 suspect', SD.domainVerdict('https://steamcommunlty.com/').level === 'suspect');
t('stearn.com 判 suspect', SD.domainVerdict('https://stearn.com/login').level === 'suspect');
t('example.com 判 unknown', SD.domainVerdict('https://example.com/').level === 'unknown');

console.log('T3 Unicode/Punycode 与子域名伪装');
t('含 xn-- 的域名判 suspect', SD.domainVerdict('https://xn--stem-7na.com/').level === 'suspect');
t('steamcommunity.com.evil.com 判 suspect（子域伪装）', SD.domainVerdict('https://steamcommunity.com.evil.com/').level === 'suspect');
t('sub.steampowered.com 仍是官方', SD.domainVerdict('https://sub.steampowered.com/').level === 'official');
t('steampowered.com.cn（Steam 中国官网）是官方', SD.domainVerdict('https://steampowered.com.cn/').level === 'official');

console.log('T4 可执行文件判定');
t('.exe 是可执行下载', SD.isExecutableDownload('https://x.com/a.exe'));
t('.zip?query 是可执行下载', SD.isExecutableDownload('https://x.com/a.zip?from=web'));
t('.html 不是可执行下载', !SD.isExecutableDownload('https://x.com/a.html'));

console.log('T5 OpenID 授权解析');
const oi = SD.extractOpenIDReturnTo('https://login.steampowered.com/openid/?return_to=https%3A%2F%2Fwww.imbastar.com%2Fopenid%2Fcallback&openid.realm=https%3A%2F%2Fwww.imbastar.com');
t('解析出授权域名 imbastar.com', oi && oi.returnToHost === 'www.imbastar.com');
t('非 OpenID 页返回 null', SD.extractOpenIDReturnTo('https://store.steampowered.com/') === null);

console.log('T6 中文关键词（蒸汽/蒸气）');
t('蒸汽 属于 Steam 语境词', SDS.scan({ bodyText: '蒸汽平台全新客户端', imageSrcs: [], domainIsOfficial: false }).contextTerms.length > 0);
t('蒸气 属于 Steam 语境词', SDS.STEAM_CONTEXT.indexOf('蒸气') !== -1 && SD.STEAM_CONTEXT_TERMS.indexOf('蒸汽') !== -1);

console.log('T7 多信号判定：视频网站纯文字不触发');
const video = SDS.scan({
  title: '蒸汽时代最佳游戏推荐',
  bodyText: '今天聊聊蒸汽朋克风格游戏，主角开着蒸汽火车冒险，视频下期讲 Steam 夏促。',
  imageSrcs: [], domainIsOfficial: false
});
t('纯提及 Steam/蒸汽 不触发', video.triggered === false);
t('无冒称词', video.impersonationTerms.length === 0);

console.log('T8 多信号判定：仿冒软件下载页触发');
const fake = SDS.scan({
  title: 'Steam管家 - 官方唯一指定下载',
  bodyText: 'Steam管家官方App，Steam游戏中心直达，高速下载安装，立即下载体验。更多Steam资讯。',
  imageSrcs: ['https://cdn.example.org/img/steam-logo.png'], domainIsOfficial: false
});
t('多信号组合触发', fake.triggered === true);
t('识别冒称词 steam管家', fake.impersonationTerms.indexOf('steam管家') !== -1);
t('识别下载诱导', fake.downloadCta.length > 0);
t('识别品牌图像特征', fake.logo === true);

console.log('T9 官方域名不触发内容判定');
const onOfficial = SDS.scan({
  title: 'Steam管家教程', bodyText: 'steam管家 立即下载',
  imageSrcs: [], domainIsOfficial: true
});
t('官方域名排除', onOfficial.triggered === false);

console.log('T10 单信号不触发（只有下载诱导没有冒称）');
const single = SDS.scan({
  title: '游戏网', bodyText: 'Steam冬促开始了，立即下载游戏榜单 excel。蒸汽史低。',
  imageSrcs: [], domainIsOfficial: false
});
t('仅下载 CTA 不触发', single.triggered === false);

console.log('T11 假下载按钮跳转判定');
const fd = SD.classifyDownloadClick('https://steamguanjia.example.com/download', 'https://adult-games.example.net/landing', '直接下载');
t('名为下载实为跨域跳转 -> 判定拦截', fd.looksLikeFakeDownload === true);
const realDl = SD.classifyDownloadClick('https://steamguanjia.example.com/download', 'https://mirror.example.net/files/setup.exe', '直接下载');
t('跨域但确为可执行文件 -> 不拦截', realDl.looksLikeFakeDownload === false);
const sameDomain = SD.classifyDownloadClick('https://a.com/x', 'https://a.com/y', '下载');
t('同域跳转 -> 不按假下载拦截', sameDomain.looksLikeFakeDownload === false);
const notCta = SD.classifyClick = SD.classifyDownloadClick('https://a.com/x', 'https://b.com/y', '了解更多');
t('非下载按钮文案 -> 不拦截', notCta.looksLikeFakeDownload === false);

console.log('T12 相似度引擎');
t('steamcommunlty 与 steamcommunity 编辑距离小', SD.levenshtein('steamcommunlty', 'steamcommunity') <= 2);
t('bank 与 steam 差异大', SD.levenshtein('bank', 'steam') > 2);

console.log('T13 已知第三方平台映射');
t('c5game.com 与 imbastar.com 关联', SD.KNOWN_THIRD_PARTY['c5game.com'].related === 'imbastar.com');

console.log('T14 搜索引擎豁免与 SERP 不误报');
t('google.com 搜索页豁免', SD.isSearchPage('www.google.com', '/search?q=steam'));
t('baidu 搜索页豁免', SD.isSearchPage('m.baidu.com', '/s?wd=x'));
t('普通网站不是搜索页', !SD.isSearchPage('steamguanjia.example.com', '/'));
// 分层说明：Google 等搜索页在 content.js/background.js 层由 isSearchPage 豁免；
// 此处验证扫描层规则：关键词仅出现在正文（不在标题/大标题）时不触发
const serp = SDS.scan({
  title: '游戏资讯聚合',
  headlineText: '游戏资讯聚合\n本周推荐',
  bodyText: 'Steam管家 官方App 立即下载 www.steamguanjia.example.com Steam游戏中心直通车 高速下载安装 Steam资讯汇总。',
  imageSrcs: [], domainIsOfficial: false
});
t('关键词仅在正文/结果摘要 -> 不触发', serp.triggered === false);
t('正文提及不算冒称强信号（标题/大标题不含）', serp.impersonationTerms.length === 0 && serp.headlineClaim.length === 0);

console.log('T15 蒸汽智能管家等变体冒称词');
const variant = SDS.scan({
  title: '蒸汽智能管家 - 官方唯一指定下载',
  headlineText: '蒸汽智能管家 官方版\nSteam游戏中心一键直达',
  bodyText: '蒸汽智能管家提供Steam加速服务，立即下载安装，高速下载体验。',
  imageSrcs: [], domainIsOfficial: false
});
t('蒸汽智能管家（变体）触发', variant.triggered === true);
t('模式匹配捕获 蒸汽智能管家', variant.impersonationTerms.some((m) => m.indexOf('蒸汽智能管家') !== -1));
// 同站正文提及但标题/大标题不含 -> 不触发
const article = SDS.scan({
  title: '游戏资讯周报',
  headlineText: '游戏资讯周报\n本周要闻',
  bodyText: '有玩家被假冒的蒸汽智能管家骗了，提醒大家警惕Steam管家类仿冒软件，不要点立即下载。',
  imageSrcs: [], domainIsOfficial: false
});
t('资讯文章讨论仿冒软件（非自称）-> 不触发', article.triggered === false);

console.log('T16 蒸汽平台（Steam 中国官网）域名');
t('store.steamchina.com 是官方域名', SD.domainVerdict('https://store.steamchina.com/').level === 'official');

console.log('T17 实战案例：simpleshq.99box.com（STEAM国际版游戏平台）');
const box = SDS.scan({
  title: 'STEAM国际版游戏平台-STEAM...',
  headlineText: 'STEAM国际版游戏平台-STEAM...\n游戏平台\n共享·好游戏',
  bodyText: 'Steam游戏免费玩，官方正版，支持联机，支持存档，独家推荐平台，STEAM UPLAY EPIC GOG EA。在线客服，客户端下载。',
  imageSrcs: [], domainIsOfficial: false
});
t('标签页标题"STEAM国际版游戏平台"命中冒称强信号', box.impersonationTerms.length > 0);
t('正文"官方正版/客户端下载"提供支撑信号', box.triggered === true);

console.log('T18 实战案例：yougame.solinkup.com（蒸汽智能管家）');
const yg = SDS.scan({
  title: '蒸汽智能管家_Steam挂卡_挂时...',
  headlineText: '蒸汽智能管家\n面向 Steam 账号批量运营',
  bodyText: '蒸汽智能管家面向 Steam 使用场景。多账号统一管理、成就智能解锁、刷时长和挂卡。DOWNLOAD 立即开始使用 Android 下载 iOS 下载 最新版 v2.3.3。',
  imageSrcs: [], domainIsOfficial: false
});
t('"蒸汽智能管家"命中冒称强信号', yg.impersonationTerms.some((m) => m.indexOf('蒸汽智能管家') !== -1));
t('下载区域（Android/iOS 下载、立即开始使用）提供支撑信号', yg.triggered === true);

console.log('T19 正版语境回归：Steam 官网/商店不受影响');
t('steamchina.com 子域名也是官方', SD.domainVerdict('https://login.steamchina.com/').level === 'official');

console.log('T20 partner.steamgames.com（Steam 合作伙伴官网）');
t('partner.steamgames.com 是官方域名', SD.domainVerdict('https://partner.steamgames.com/').level === 'official');

console.log('T21 实战案例：m.99box.com（标签页含 steam游戏管家）');
const box2 = SDS.scan({
  title: '99box首页 - steam游戏管家',
  headlineText: '99box首页 - steam游戏管家\n游戏管家 Play more Save more',
  bodyText: 'steam游戏管家，使命召唤19 限时特惠187元，游戏下载，客户端。',
  imageSrcs: [], domainIsOfficial: false
});
t('标题"steam游戏管家"命中冒称强信号', box2.impersonationTerms.length > 0);
t('触发并记入疑似名单', box2.triggered === true);

console.log('T22 域名级仿冒与内容级疑似不冲突');
t('99box.com 域名本身 unknown（内容级走疑似名单）', SD.domainVerdict('https://m.99box.com/').level === 'unknown');
t('solinkup.com 域名本身 unknown', SD.domainVerdict('https://yougame.solinkup.com/').level === 'unknown');

console.log('T23 第三方平台完整主机名后缀匹配（buff.163.com 修复）');
t('buff.163.com 命中第三方平台', SD.matchThirdParty('buff.163.com').domain === 'buff.163.com');
t('www.buff.163.com 命中第三方平台', SD.matchThirdParty('www.buff.163.com').domain === 'buff.163.com');
t('163.com 本身不命中（门户而非交易平台）', SD.matchThirdParty('163.com') === null);
t('www.163.com 不命中', SD.matchThirdParty('www.163.com') === null);
t('mail.163.com 不命中', SD.matchThirdParty('mail.163.com') === null);
t('c5game.com 命中并带关联信息', SD.matchThirdParty('c5game.com').record.related === 'imbastar.com');
t('用户自定义平台可命中', SD.matchThirdParty('shop.example.com', ['example.com']).record.custom === true);
t('自定义平台按后缀命中子域', SD.matchThirdParty('a.b.example.com', ['example.com']).domain === 'example.com');

console.log('T24 steamdb.info 误报修复（知名第三方生态站）');
t('steamdb.info 不再判 suspect', SD.domainVerdict('https://steamdb.info/').level === 'unknown');
t('steamdb.info 是已识别第三方平台', SD.matchThirdParty('steamdb.info').domain === 'steamdb.info');

console.log('T25 百度豁免范围收窄（搜索页豁免，内容子域不豁免）');
t('www.baidu.com 搜索页仍豁免', SD.isSearchPage('www.baidu.com', '/s?wd=x') === true);
t('m.baidu.com 搜索页仍豁免', SD.isSearchPage('m.baidu.com', '/') === true);
t('zhidao.baidu.com 内容页不豁免', SD.isSearchPage('zhidao.baidu.com', '/question/x') === false);
t('tieba.baidu.com 内容页不豁免', SD.isSearchPage('tieba.baidu.com', '/p/x') === false);
t('站点键：zhidao.baidu.com 独立记录', SD.siteHost('zhidao.baidu.com') === 'zhidao.baidu.com');
t('站点键：去 www 前缀', SD.siteHost('www.19yxw.com') === '19yxw.com');

console.log('T29 Google 内容子域不豁免（sites.google.com 仿冒站）');
t('sites.google.com/view 页面不豁免', SD.isSearchPage('sites.google.com', '/view/site-1iut2uyp') === false);
t('sites.google.com 根路径仍豁免（登录中转）', SD.isSearchPage('sites.google.com', '/') === true);
t('google.com 首页豁免', SD.isSearchPage('google.com', '/') === true);
t('google.co.jp 搜索页豁免', SD.isSearchPage('www.google.co.jp', '/search?q=x') === true);
t('googleapis.com 不豁免', SD.isSearchPage('storage.googleapis.com', '/x') === false);

console.log('T30 盗版特征词门槛（无 Steam 文字的资源站）');
t('网盘/激活码类特征词命中', SD.PIRACY_RE.test('密码就是激活码也是解压码，网盘里游戏版本很多') === true);
t('破解/免安装命中', SD.PIRACY_RE.test('学习版免安装绿色版') === true);
t('正常文章不命中', SD.PIRACY_RE.test('今天天气不错，聊聊游戏设计') === false);
t('多租户键：sites.google.com 按 view/site-id 记录', SD.suspectedKey('sites.google.com', '/view/site-1iut2uyp?pli=1') === 'sites.google.com/view/site-1iut2uyp');
t('普通站点键仍是主机名', SD.suspectedKey('www.19yxw.com', '/ruanjian/282148.html') === '19yxw.com');

console.log('T31 大横幅路径与 strict 高置信度（coolplay 式 Steam 品牌横幅）');
(async () => {
  // 1024x576 位图，按列填充 navy 比例
  function bannerPainter(frac) {
    return (x, y) => (x < 48 * frac) ? [0x17, 0x1a, 0x21] : [90, 90, 90];
  }
  function runBmp(w, h, painter, strict) {
    const fakeFetch = () => Promise.resolve({ ok: true, blob: async () => ({ size: 102400 }) });
    const fakeCanvas = (cw, ch) => ({ getContext: () => ({ drawImage: () => {}, getImageData: () => ({ data: mkPixels(cw, ch, painter) }) }) });
    const saved = global.createImageBitmap;
    global.createImageBitmap = async () => ({ width: w, height: h, close: () => {} });
    return SD.analyzeSteamLogo('u', fakeFetch, fakeCanvas, { strict: strict }).then((r) => {
      global.createImageBitmap = saved;
      return r;
    });
  }
  t('大横幅 navy 65%（有 Steam 文字语境）命中', (await runBmp(1024, 576, bannerPainter(0.65), false)) === true);
  t('大横幅 navy 65%（strict 模式）不命中', (await runBmp(1024, 576, bannerPainter(0.65), true)) === false);
  t('大横幅 navy 75%（strict 模式）命中', (await runBmp(1024, 576, bannerPainter(0.75), true)) === true);
  t('大横幅 navy 45% 不命中', (await runBmp(1024, 576, bannerPainter(0.45), false)) === false);
  t('9:16 竖图被宽高比过滤拒绝', (await runBmp(1080, 1920, bannerPainter(0.9), false)) === false);
  finishTests();
})();
function finishTests() { return true; }

console.log('T26 实战案例：蒸汽宝库/蒸汽游戏宝库（后缀词扩充）');
const bk1 = SDS.scan({
  title: '蒸汽宝库app下载-蒸汽宝库平台官方版下载v1.1 - 19游戏网',
  headlineText: '蒸汽宝库app下载-蒸汽宝库平台官方版下载v1.1 - 19游戏网\n蒸汽宝库\n▶一款以steam单机游戏为主的游戏资源软件',
  bodyText: '蒸汽宝库是一款非常火爆的手机游戏资源平台，专为喜欢steam单机游戏的用户打造，一键下载安装，安卓下载，电脑端下载。',
  imageSrcs: [], domainIsOfficial: false
});
t('19yxw.com 蒸汽宝库触发', bk1.triggered === true);
const bk2 = SDS.scan({
  title: '蒸汽游戏宝库app下载-steam蒸汽游戏宝库下载v1.1 - 远景手游网',
  headlineText: '蒸汽游戏宝库app下载-steam蒸汽游戏宝库下载v1.1\n蒸汽游戏宝库',
  bodyText: '蒸汽游戏宝库是一款知名游戏平台steam的移动端游戏盒子。安卓手机下载，安全下载。',
  imageSrcs: [], domainIsOfficial: false
});
t('gameyj.com 蒸汽游戏宝库触发', bk2.triggered === true);
const bk3 = SDS.scan({
  title: '蒸汽游戏宝库 | 高质量 Steam 单机游戏下载站 - 白手创业网',
  headlineText: '蒸汽游戏宝库 | 高质量 Steam 单机游戏下载站',
  bodyText: '提供大量 Steam 及经典单机游戏的免费下载资源、MOD、补丁，多网盘分享，无需注册即可高速下载。',
  imageSrcs: [], domainIsOfficial: false
});
t('heishou.org 蒸汽游戏宝库下载站触发', bk3.triggered === true);
const bk4 = SDS.scan({
  title: '蒸汽宝库app安卓版最新版下载-蒸汽宝库App下载-蒸汽游戏库app官方下载最新版本_百度知道',
  headlineText: '蒸汽宝库app安卓版最新版下载-蒸汽宝库App下载-蒸汽宝库下载\n蒸汽宝库',
  bodyText: '点击链接获取网盘内容。蒸汽宝库app安卓版最新版下载。https://pan.baidu.com/s/xxx 下载',
  imageSrcs: [], domainIsOfficial: false
});
t('zhidao.baidu.com 蒸汽宝库问答页触发', bk4.triggered === true);

console.log('T27 Steam 品牌色板像素判定（logo 图像识别的基础）');
t('深海军蓝 #171a21 命中', SD.isSteamBrandPixel(0x17, 0x1a, 0x21) === true);
t('深蓝 #1b2838 命中', SD.isSteamBrandPixel(0x1b, 0x28, 0x38) === true);
t('钢蓝 #66c0f4 命中', SD.isSteamBrandPixel(0x66, 0xc0, 0xf4) === true);
t('浅蓝白 #c7d5e0 命中', SD.isSteamBrandPixel(0xc7, 0xd5, 0xe0) === true);
t('白色（logo 图形部分）命中', SD.isSteamBrandPixel(255, 255, 255) === true);
t('红色不命中', SD.isSteamBrandPixel(200, 30, 30) === false);
t('绿色不命中', SD.isSteamBrandPixel(30, 180, 60) === false);
t('普通深灰不命中（蓝分量需 ≥ 红）', SD.isSteamBrandPixel(50, 50, 50) === false);
t('橙色不命中', SD.isSteamBrandPixel(230, 150, 30) === false);
// 模拟 Steam logo：2/3 深蓝底 + 1/3 白色图形
const px = [];
for (let i = 0; i < 6; i++) px.push([0x17, 0x1a, 0x21]);
for (let i = 0; i < 3; i++) px.push([255, 255, 255]);
t('深蓝底+白图形的像素组合达到命中阈值', px.filter((p) => SD.isSteamBrandPixel(p[0], p[1], p[2])).length / px.length >= 0.55);

console.log('T28 改色 Steam logo 形状识别（颜色无关路径）');
// 合成位图工具
function mkPixels(w, h, painter) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = painter(x, y);
    const i = (y * w + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return data;
}
const inDisk48 = (x, y) => ((x - 24) ** 2 + (y - 24) ** 2) <= 529;
function piston48(x, y) {
  const dx = x - 18, dy = y - 30;
  if (dx * dx + dy * dy < 25) return true;
  const ex = x - 31, ey = y - 17;
  if (ex * ex + ey * ey < 16) return true;
  const t = ((x - 18) * 13 + (y - 30) * -13) / 338;
  if (t > 0 && t < 1) {
    const px = 18 + t * 13, py = 30 - t * 13;
    if ((x - px) ** 2 + (y - py) ** 2 < 4.8) return true;
  }
  return false;
}
function twoTone(diskColor, holeColor, bgColor) {
  return (x, y) => inDisk48(x, y) ? (piston48(x, y) ? holeColor : diskColor) : bgColor;
}
t('红底白活塞（steambk 式改色）形状命中',
  SD.shapeMatchesSteamLogo(mkPixels(48, 48, twoTone([200, 25, 25], [255, 255, 255], [255, 255, 255])), 48, 48) === true);
t('白底红活塞（反色改版）形状命中',
  SD.shapeMatchesSteamLogo(mkPixels(48, 48, twoTone([245, 245, 245], [200, 25, 25], [220, 220, 220])), 48, 48) === true);
t('绿底白活塞（任意改色）形状命中',
  SD.shapeMatchesSteamLogo(mkPixels(48, 48, twoTone([25, 160, 60], [255, 255, 255], [255, 255, 255])), 48, 48) === true);
t('纯色圆盘（无活塞结构）不命中',
  SD.shapeMatchesSteamLogo(mkPixels(48, 48, (x, y) => inDisk48(x, y) ? [200, 25, 25] : [255, 255, 255]), 48, 48) === false);
t('纯色方块不命中',
  SD.shapeMatchesSteamLogo(mkPixels(48, 48, () => [200, 25, 25]), 48, 48) === false);
t('官方配色 logo 走色板路径即命中（形状路径无需参与）',
  SD.shapeMatchesSteamLogo(mkPixels(48, 48, twoTone([0x17, 0x1a, 0x21], [255, 255, 255], [255, 255, 255])), 48, 48) === true);

// 等异步图像管线测试（T31）完成后输出汇总
console.log('T32 F3 交易核验：SteamID 换算');
t('accountId 0 -> 76561197960265728', SDT.accountIdToSteamID64(0) === '76561197960265728');
t('accountId 4 -> 76561197960265732', SDT.accountIdToSteamID64(4) === '76561197960265732');
t('非法输入返回空串', SDT.accountIdToSteamID64('abc') === '');
t('末8位截取', SDT.shortId('76561197960265732') === '…60265732');

console.log('T33 F3 规则引擎 R1（同名不同 ID = 交易重定向）');
const NOW = Date.now();
const friend = { ts: NOW - 3600e3, partnerName: 'Alice', steamId64: '76561198000000001', myItems: ['AK-47 红线'], theirItems: ['蝴蝶刀'], status: 'confirmed' };
const lookalike = { ts: NOW, partnerName: 'Alice', steamId64: '76561198000000099', myItems: ['AK-47 红线'], theirItems: ['蝴蝶刀（劣质）'], status: 'active' };
const v1 = SDT.compareCards(lookalike, [friend]);
t('R1 触发 red', v1.length === 1 && v1[0].level === 'red' && v1[0].rule === 'R1');
t('R1 理由含两个末8位', v1[0].reason.indexOf('…00000001') !== -1 && v1[0].reason.indexOf('…00000099') !== -1);
const samePerson = { ts: NOW, partnerName: 'Alice', steamId64: '76561198000000001', myItems: ['AK-47 红线'], theirItems: ['蝴蝶刀'], status: 'active' };
t('同人同物品不触发', SDT.compareCards(samePerson, [friend]).length === 0);

console.log('T34 F3 规则引擎 R2（同 ID 物品变化）');
const itemChanged = { ts: NOW, partnerName: 'Alice', steamId64: '76561198000000001', myItems: ['AK-47 红线'], theirItems: ['爪子刀'], status: 'active' };
const v2 = SDT.compareCards(itemChanged, [friend]);
t('R2 触发 amber', v2.length === 1 && v2[0].level === 'amber' && v2[0].rule === 'R2');
const itemsSwapped = { ts: NOW, partnerName: 'Alice', steamId64: '76561198000000001', myItems: ['蝴蝶刀'], theirItems: ['AK-47 红线'], status: 'active' };
t('双方物品互换也触发 R2', SDT.compareCards(itemsSwapped, [friend]).some((v) => v.rule === 'R2'));

console.log('T35 F3 规则引擎 R3（取消后顶替）与时间窗');
const canceled = { ts: NOW - 2 * 3600e3, partnerName: 'Bob', steamId64: '76561198000000050', myItems: [], theirItems: [], status: 'canceled' };
const bobNew = { ts: NOW, partnerName: 'Bob', steamId64: '76561198000000050', myItems: ['皮肤'], theirItems: [], status: 'active' };
t('R3 触发 red', SDT.compareCards(bobNew, [canceled]).some((v) => v.rule === 'R3' && v.level === 'red'));
const canceledOld = Object.assign({}, canceled, { ts: NOW - 72 * 3600e3 });
t('超过 48h 不触发 R3', !SDT.compareCards(bobNew, [canceledOld]).some((v) => v.rule === 'R3'));
const canceled60h = Object.assign({}, lookalike, { ts: NOW - 60 * 3600e3 });
t('超过 48h 不触发 R1', !SDT.compareCards(lookalike, [canceled60h]).some((v) => v.rule === 'R1'));

console.log('T36 F3 文本交易卡');
const cardText = SDT.formatCardText({ ts: NOW, partnerName: 'Alice', steamId64: '76561198000000001', myItems: ['AK-47 红线', '手套'], theirItems: ['蝴蝶刀'] });
t('含标题', cardText.indexOf('【Steam 交易核对卡】') === 0);
t('含对象与 ID', cardText.indexOf('交易对象：Alice') !== -1 && cardText.indexOf('76561198000000001') !== -1);
t('含末8位', cardText.indexOf('…00000001') !== -1);
t('含物品与数量', cardText.indexOf('你给出（2 件）') !== -1 && cardText.indexOf('AK-47 红线、手套') !== -1 && cardText.indexOf('对方给出（1 件）：蝴蝶刀') !== -1);
t('含核对清单与自救链接', cardText.indexOf('末8位一致') !== -1 && cardText.indexOf('https://steamcommunity.com/my/apikey') !== -1);

console.log('T37 F3 边界与健壮性');
t('无伙伴名不触发任何规则', SDT.compareCards({ ts: NOW, partnerName: '', steamId64: '1' }, [friend]).length === 0);
t('空档案不触发', SDT.compareCards(lookalike, []).length === 0);
t('同名大小写与空格归一', SDT.normalizeName('  aLiCe ') === 'alice');
t('物品名称归一排序', JSON.stringify(SDT.normalizeItems(['b', 'a'])) === JSON.stringify(['a', 'b']));
t('对象式物品取 name', SDT.normalizeItems([{ name: 'x' }, { market_hash_name: 'y' }]).join() === 'x,y');

console.log('T38 F5 规则引擎：规范化与结构校验');
const SDRules = require(path.join(__dirname, '..', 'common', 'rules.js'));
t('规范化键排序确定性', SDRules.canonicalize({ b: 1, a: { d: 2, c: 3 } }) === SDRules.canonicalize({ a: { c: 3, d: 2 }, b: 1 }));
t('规范化无空白', SDRules.canonicalize({ a: 1, b: [1, 'x'] }) === '{"a":1,"b":[1,"x"]}');
t('合法主机名', SDRules.isHostname('bad-site.com') === true);
t('非法主机名（含路径）', SDRules.isHostname('a.com/x') === false);
t('非法主机名（空）', SDRules.isHostname('') === false);
const FUTURE = Date.now() + 30 * 86400e3;
const goodPayload = { magic: 'SDRULES1', version: 1, generatedAt: Date.now(), expiresAt: FUTURE, malicious: ['evil1.com', 'evil2.com'], suspected: ['maybe.com'], notes: 'test' };
t('合法 payload 通过', SDRules.validatePayload(goodPayload).ok === true);
t('magic 错误拒绝', SDRules.validatePayload(Object.assign({}, goodPayload, { magic: 'X' })).ok === false);
t('过期拒绝', SDRules.validatePayload(Object.assign({}, goodPayload, { expiresAt: Date.now() - 1000 })).ok === false);
t('投毒域名拒绝', SDRules.validatePayload(Object.assign({}, goodPayload, { malicious: ['ok.com', 'a.com/path'] })).ok === false);
t('恶意列表超限拒绝', SDRules.validatePayload(Object.assign({}, goodPayload, { malicious: new Array(5001).fill('x.com') })).ok === false);

console.log('T39 F5 签名验签：防篡改与密钥校验');
const nodeCrypto = require('crypto');
const kp = nodeCrypto.generateKeyPairSync('ed25519');
function makeVerifier(pubKey) {
  return (canonical, sigHex) => Promise.resolve(
    nodeCrypto.verify(null, Buffer.from(canonical, 'utf8'), pubKey, Buffer.from(sigHex, 'hex')));
}
(async () => {
  const canonical = SDRules.canonicalize(goodPayload);
  const sig = nodeCrypto.sign(null, Buffer.from(canonical, 'utf8'), kp.privateKey).toString('hex');
  const env = { payload: goodPayload, sig: sig };
  t('正确签名通过验签', (await SDRules.verifyEnvelope(env, makeVerifier(kp.publicKey))).ok === true);
  const tampered = { payload: Object.assign({}, goodPayload, { malicious: goodPayload.malicious.concat(['added.com']) }), sig: sig };
  t('篡改 payload 拒绝', (await SDRules.verifyEnvelope(tampered, makeVerifier(kp.publicKey))).ok === false);
  const badSig = { payload: goodPayload, sig: sig.replace(/^./, 'f') };
  t('篡改签名拒绝', (await SDRules.verifyEnvelope(badSig, makeVerifier(kp.publicKey))).ok === false);
  const otherKp = nodeCrypto.generateKeyPairSync('ed25519');
  t('密钥不匹配拒绝', (await SDRules.verifyEnvelope(env, makeVerifier(otherKp.publicKey))).ok === false);
  t('签名长度错误拒绝', (await SDRules.verifyEnvelope({ payload: goodPayload, sig: 'abcd' }, makeVerifier(kp.publicKey))).ok === false);
  t('版本回滚拒绝（v1 -> v1）', SDRules.canApply(1, goodPayload) === false);
  t('版本回滚拒绝（v5 -> v1）', SDRules.canApply(5, goodPayload) === false);
  t('版本升级允许（v1 -> v2）', SDRules.canApply(1, Object.assign({}, goodPayload, { version: 2 })) === true);
  t('无本地版本允许（0 -> v1）', SDRules.canApply(undefined, goodPayload) === true);
  const reordered = { notes: 'test', suspected: ['maybe.com'], malicious: ['evil1.com', 'evil2.com'], expiresAt: FUTURE, generatedAt: goodPayload.generatedAt, version: 1, magic: 'SDRULES1' };
  t('键序不同规范化后字节一致', canonical === SDRules.canonicalize(reordered));

  console.log('T40 F5 签名工具链（make-rules.js keygen/sign/selfcheck）');
  const { execSync } = require('child_process');
  const S = path.join(__dirname, '..', 'scripts', 'make-rules.js');
  const TMP = '/tmp/qwenwork/f5-test';
  execSync('rm -rf ' + TMP + ' && mkdir -p ' + TMP);
  execSync('cp -r ' + path.join(__dirname, '..') + ' ' + TMP + '/ext');
  execSync('node ' + S + ' keygen --out-dir ' + TMP + '/keys');
  const pubHex = execSync('cat ' + TMP + '/keys/public.hex').toString().trim();
  const keyFile = TMP + '/ext/common/rule-key.js';
  const patch = 'const fs=require("fs");const p=' + JSON.stringify(keyFile) + ';let s=fs.readFileSync(p,"utf8");s=s.replace(/PUBLIC_KEY_HEX\\s*:\\s*.[0-9a-f]+./, ' + JSON.stringify('PUBLIC_KEY_HEX: \'' + pubHex + '\'') + ');fs.writeFileSync(p,s);';
  execSync('node -e ' + JSON.stringify(patch));
  const input = { version: 3, expiresAt: FUTURE, malicious: ['tool-evil.com'], suspected: ['tool-maybe.com'] };
  execSync('node -e ' + JSON.stringify('require("fs").writeFileSync(' + JSON.stringify(TMP + '/in.json') + ', ' + JSON.stringify(JSON.stringify(input)) + ')'));
  execSync('node ' + TMP + '/ext/scripts/make-rules.js sign --in ' + TMP + '/in.json --key ' + TMP + '/keys/private.pem --out ' + TMP + '/signed.json');
  const out = execSync('node ' + TMP + '/ext/scripts/make-rules.js selfcheck --in ' + TMP + '/signed.json').toString();
  t('sign + selfcheck 全链路通过', out.indexOf('自验通过') !== -1 && out.indexOf('version=3') !== -1);
  const env2 = JSON.parse(require('fs').readFileSync(TMP + '/signed.json', 'utf8'));
  t('签名文件含 hex 签名与完整 payload', /^[0-9a-f]{128}$/.test(env2.sig) && env2.payload.malicious[0] === 'tool-evil.com');
})();

setTimeout(() => {
  console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
}, 300);
