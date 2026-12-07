/*
 * Steam Defender - 0.1.5 多信号内容判定引擎（纯函数）
 * 原则：仅出现 Steam/蒸汽/蒸气字样不报警；必须组合出现
 * "软件冒充 + 下载诱导 / 官方品牌特征" 等多个信号才触发。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SDSignals = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 1) Steam 语境（必要但不充分）
  const STEAM_CONTEXT = ['steam', '蒸汽', '蒸气'];

  // 2) 软件冒称（自称 Steam/蒸汽 相关软件/平台）。模式匹配，覆盖变体：
  //    steam管家 / 蒸汽智能管家 / steam游戏中心 / STEAM国际版游戏平台 / Steam下载器 等
  const IMPERSONATION_RE = /(steam|蒸汽|蒸气)[\s\S]{0,12}?(管家|游戏中心|游戏平台|下载器|工具箱|加速器|管理器|启动器|助手|插件|游戏站|宝库|游戏库|盒子)/gi;
  const IMPERSONATION_FALLBACK = [
    'steam管家', 'steam游戏中心', 'steam助手', 'steam下载器', 'steam工具箱',
    'steam加速器', 'steam平台管家', 'steam管理器', 'steam插件', 'steam游戏平台'
  ];

  // 3) 官方身份声称
  const OFFICIAL_CLAIM = ['官方唯一指定', '官方app', '官方app下载', '官方客户端', 'steam官方', '唯一官方', '官方正版', '国际版官方', '官方版', 'steam正版', '正版steam'];

  // 4) 下载诱导 CTA（支撑信号，可出现在页面任何位置）
  const DOWNLOAD_CTA = ['直接下载', '立即下载', '免费下载', '高速下载', '下载安装', '安装到电脑', '点击下载',
    'app下载', 'android 下载', 'ios 下载', '客户端下载', '立即开始使用', '开始使用', '下载'];

  // 5) 品牌/logo 图像特征（启发式：图片/图标资源名或 alt 含 steam 与 logo 语义）
  function logoSignal(images) {
    return (images || []).some(function (src) {
      if (!src) return false;
      const s = src.toLowerCase();
      return (s.indexOf('steam') !== -1 || s.indexOf('蒸汽') !== -1) &&
             (s.indexOf('logo') !== -1 || /favicon|icon/.test(s) || /\.(png|svg|ico|jpg|jpeg|webp)([?#]|$)/.test(s));
    });
  }

  function includesAny(text, terms) {
    const t = (text || '').toLowerCase();
    return terms.filter(function (k) { return t.indexOf(k.toLowerCase()) !== -1; });
  }

  function impersonationMatches(text) {
    const t = (text || '');
    const out = t.match(IMPERSONATION_RE) || [];
    IMPERSONATION_FALLBACK.forEach(function (k) {
      if (t.toLowerCase().indexOf(k.toLowerCase()) !== -1 && out.indexOf(k) === -1) out.push(k);
    });
    return out;
  }

  /*
   * scan({pageUrl, title, bodyText, headlineText, imageSrcs, faviconUrl, domainIsOfficial})
   * headlineText = 标题 + h1/h2 大标题文本 —— 冒称与官方声称等"自述"强信号
   * 必须出现在其中，仅出现在正文/摘要（如搜索结果页）不算。
   */
  function scan(data) {
    const body = (data.bodyText || '').slice(0, 30000);
    const title = data.title || '';
    const headline = (data.headlineText || title) || '';
    const text = title + '\n' + body;

    const ctx = includesAny(text, STEAM_CONTEXT);
    const hasContext = ctx.length > 0;

    const imp = impersonationMatches(headline);
    const claim = includesAny(headline, OFFICIAL_CLAIM);
    const cta = includesAny(text, DOWNLOAD_CTA);
    // 官方声称出现在正文（非标题自述）作为支撑信号，不算强信号
    const bodyClaim = includesAny((body || '').slice(0, 20000), OFFICIAL_CLAIM);
    const logo = logoSignal([].concat(data.imageSrcs || [], data.faviconUrl ? [data.faviconUrl] : []));

    const reasons = [];
    if (imp.length) reasons.push('页面自称 Steam 相关软件：' + imp.join('、'));
    if (claim.length) reasons.push('官方身份声称：' + claim.join('、'));
    if (cta.length) reasons.push('下载诱导按钮：' + cta.join('、'));
    if (logo) reasons.push('页面使用疑似 Steam 品牌图像/图标');

    // 多信号判定（三层与门）：
    //   1. Steam 语境词（页面任何位置）
    //   2. 自述强信号：冒称词或官方声称出现在标题/大标题（搜索摘要、正文讨论不算）
    //   3. 生态行为信号：下载诱导 / 品牌图像 / 正文官方声称
    const strongCount = (imp.length ? 1 : 0) + (claim.length ? 1 : 0);
    const supportCount = (cta.length ? 1 : 0) + (logo ? 1 : 0) + (bodyClaim.length ? 1 : 0);
    const triggered = !data.domainIsOfficial && hasContext && strongCount > 0 && supportCount > 0;

    return {
      triggered: triggered,
      score: strongCount * 2 + supportCount,
      reasons: reasons,
      contextTerms: ctx,
      impersonationTerms: imp,
      headlineClaim: claim,
      downloadCta: cta,
      logo: logo
    };
  }

  return { STEAM_CONTEXT: STEAM_CONTEXT, OFFICIAL_CLAIM: OFFICIAL_CLAIM,
    DOWNLOAD_CTA: DOWNLOAD_CTA, scan: scan, logoSignal: logoSignal, impersonationMatches: impersonationMatches };
});
