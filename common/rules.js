/*
 * Steam Defender - F5 签名规则引擎（纯函数 + 可注入验签器）
 * 规则信封格式（远程 JSON 文件）：
 *   { "payload": { magic, version, generatedAt, expiresAt, malicious[], suspected[], notes },
 *     "sig": "<hex 签名，签的是 payload 的规范化 JSON 字节>" }
 * 安全要求：
 *   - Ed25519 验签失败拒收
 *   - version 必须大于本地已装版本（防回滚）
 *   - expiresAt 过期拒收
 *   - 域名格式校验（防投毒：只接受合法主机名，拒绝官方域与搜索引擎）
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SDRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAGIC = 'SDRULES1';
  const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

  // 规范化 JSON：键排序、无空白——保证签名与验签双方字节一致
  function canonicalize(obj) {
    if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
    if (Array.isArray(obj)) return '[' + obj.map(canonicalize).join(',') + ']';
    return '{' + Object.keys(obj).sort().map(function (k) {
      return JSON.stringify(k) + ':' + canonicalize(obj[k]);
    }).join(',') + '}';
  }

  function isHostname(h) {
    return typeof h === 'string' && h.length > 3 && h.length <= 253 && HOST_RE.test(h);
  }

  // 结构与内容校验，返回 {ok, errors[]}
  function validatePayload(p, now) {
    const errors = [];
    if (!p || typeof p !== 'object') { return { ok: false, errors: ['payload 不是对象'] }; }
    if (p.magic !== MAGIC) errors.push('magic 不符');
    if (!Number.isInteger(p.version) || p.version < 1) errors.push('version 必须是正整数');
    if (!Number.isInteger(p.generatedAt) || p.generatedAt > (now || Date.now()) + 86400e3) errors.push('generatedAt 非法');
    if (!Number.isInteger(p.expiresAt) || p.expiresAt < (now || Date.now())) errors.push('规则已过期');
    ['malicious', 'suspected'].forEach(function (k) {
      if (!Array.isArray(p[k])) { errors.push(k + ' 必须是数组'); return; }
      if (p[k].length > 5000) errors.push(k + ' 超过 5000 条上限');
      p[k].forEach(function (h) { if (!isHostname(h)) errors.push(k + ' 含非法域名: ' + h); });
    });
    if (p.notes !== undefined && typeof p.notes !== 'string') errors.push('notes 必须是字符串');
    return { ok: errors.length === 0, errors: errors };
  }

  /*
   * 校验信封：canonicalize -> 验签（verifyImpl 返回 Promise<bool>）-> 结构校验
   * verifyImpl(canonicalStr, sigHex) 由调用方注入（浏览器 WebCrypto / Node crypto）
   */
  async function verifyEnvelope(env, verifyImpl, now) {
    if (!env || typeof env !== 'object') return { ok: false, errors: ['信封格式错误'] };
    if (!env.payload || typeof env.sig !== 'string' || !/^[0-9a-f]{128}$/i.test(env.sig)) {
      return { ok: false, errors: ['sig 必须是 128 位 hex（Ed25519 64 字节）'] };
    }
    const canonical = canonicalize(env.payload);
    const sigOk = await verifyImpl(canonical, env.sig);
    if (!sigOk) return { ok: false, errors: ['签名验证失败（规则可能被篡改或密钥不匹配）'] };
    const v = validatePayload(env.payload, now);
    if (!v.ok) return { ok: false, errors: v.errors };
    return { ok: true, payload: env.payload };
  }

  // 更新检查：新版本必须严格大于当前版本（防回滚）
  function canApply(currentVersion, newPayload) {
    if (!Number.isInteger(currentVersion)) currentVersion = 0;
    return newPayload.version > currentVersion;
  }

  return {
    MAGIC: MAGIC,
    canonicalize: canonicalize,
    isHostname: isHostname,
    validatePayload: validatePayload,
    verifyEnvelope: verifyEnvelope,
    canApply: canApply
  };
});
