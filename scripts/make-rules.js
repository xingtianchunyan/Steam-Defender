#!/usr/bin/env node
/*
 * Steam Defender - F5 规则签名工具（开发者本地使用，不打包进扩展）
 *
 * 用法：
 *   1) 生成密钥对（首次）：
 *      node scripts/make-rules.js keygen --out-dir ./keys
 *      -> 生成 keys/private.pem（离线保存！）和 keys/public.hex（贴进 common/rule-key.js）
 *
 *   2) 签名规则：
 *      node scripts/make-rules.js sign --in rules-input.json --key keys/private.pem --out rules-signed.json
 *      rules-input.json 格式：
 *      { "version": 1, "expiresAt": 1800000000000, "malicious": ["a.com"], "suspected": ["b.com"], "notes": "" }
 *      （generatedAt 自动填充当前时间；magic 自动填充）
 *      输出 rules-signed.json = { payload: {...}, sig: "..." }，发布到静态托管即可
 *
 *   3) 自验（确认签好的文件能被引擎接受）：
 *      node scripts/make-rules.js selfcheck --in rules-signed.json
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const SDRules = require(path.join(__dirname, '..', 'common', 'rules.js'));
const SDRuleKey = require(path.join(__dirname, '..', 'common', 'rule-key.js'));

const cmd = process.argv[2];

function nodeVerify(canonical, sigHex) {
  const pub = crypto.createPublicKey({ key: Buffer.from(SDRuleKey.PUBLIC_KEY_HEX, 'hex'), format: 'der', type: 'spki' });
  return Promise.resolve(crypto.verify(null, Buffer.from(canonical, 'utf8'), pub, Buffer.from(sigHex, 'hex')));
}

function fail(msg) { console.error('错误: ' + msg); process.exit(1); }

if (cmd === 'keygen') {
  const outDir = process.argv[3] === '--out-dir' ? process.argv[4] : './keys';
  fs.mkdirSync(outDir, { recursive: true });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(path.join(outDir, 'private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const pubHex = Buffer.from(publicKey.export({ type: 'spki', format: 'der' })).toString('hex');
  fs.writeFileSync(path.join(outDir, 'public.hex'), pubHex + '\n');
  console.log('已生成密钥对：');
  console.log('  ' + path.join(outDir, 'private.pem') + '  <- 离线保存，绝不提交/上传');
  console.log('  ' + path.join(outDir, 'public.hex') + '  <- 替换 common/rule-key.js 中的 PUBLIC_KEY_HEX');
  console.log('注意：更换公钥后需要重新签名现有规则并发布扩展更新。');
  process.exit(0);
}

if (cmd === 'sign') {
  const args = {};
  for (let i = 3; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
  const inPath = args.in, keyPath = args.key, outPath = args.out;
  if (!inPath || !keyPath || !outPath) fail('用法: sign --in <规则输入.json> --key <private.pem> --out <签名输出.json>');
  const input = JSON.parse(fs.readFileSync(inPath, 'utf8'));
  const payload = {
    magic: SDRules.MAGIC,
    version: input.version,
    generatedAt: Date.now(),
    expiresAt: input.expiresAt,
    malicious: input.malicious || [],
    suspected: input.suspected || [],
    notes: input.notes || ''
  };
  const v = SDRules.validatePayload(payload);
  if (!v.ok) fail('规则输入不合规：\n  ' + v.errors.join('\n  '));
  const canonical = SDRules.canonicalize(payload);
  const priv = crypto.createPrivateKey(fs.readFileSync(keyPath));
  const sig = crypto.sign(null, Buffer.from(canonical, 'utf8'), priv).toString('hex');
  const envelope = { payload: payload, sig: sig };
  fs.writeFileSync(outPath, JSON.stringify(envelope, null, 2));
  console.log('已签名: ' + outPath + ' (version=' + payload.version + ', malicious=' + payload.malicious.length + ', suspected=' + payload.suspected.length + ')');
  process.exit(0);
}

if (cmd === 'selfcheck') {
  const inPath = process.argv[3] === '--in' ? process.argv[4] : fail('用法: selfcheck --in <签名文件.json>');
  const env = JSON.parse(fs.readFileSync(inPath, 'utf8'));
  SDRules.verifyEnvelope(env, nodeVerify).then((r) => {
    if (r.ok) {
      console.log('自验通过 ✓  version=' + r.payload.version + '  expiresAt=' + new Date(r.payload.expiresAt).toISOString());
      process.exit(0);
    } else {
      console.error('自验失败: ' + r.errors.join('; '));
      process.exit(1);
    }
  });
} else {
  console.error('未知命令: ' + cmd + '\n可用: keygen | sign | selfcheck');
  process.exit(1);
}
