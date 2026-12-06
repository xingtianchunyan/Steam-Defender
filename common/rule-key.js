/*
 * Steam Defender - F5 规则源公钥（Ed25519，SPKI DER 格式，hex 编码）
 * 私钥离线保存，仅用于发布签名规则。密钥轮换 = 扩展更新时替换本文件。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SDRuleKey = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return {
    // SPKI DER (0x30 0x2a ... )，44 字节
    PUBLIC_KEY_HEX: '302a300506032b65700321003676b39e9a6bd7ea3f2f34142b3a7e38902283f84d26c03ff2ffa375b5828fd8',
    ALGORITHM: 'Ed25519'
  };
});
