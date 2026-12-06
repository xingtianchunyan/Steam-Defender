"use strict";

require("../shared/rules.js");
const detector = require("../shared/detector.js");

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`✗ ${name}\n  ${error.message}`);
  }
}
function equal(actual, expected) {
  if (actual !== expected) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function includes(value, fragment) {
  if (!String(value).includes(fragment)) throw new Error(`${JSON.stringify(value)} does not include ${JSON.stringify(fragment)}`);
}

test("recognizes exact Steam login host", () => {
  const verdict = detector.classify("https://steamcommunity.com/login/home/");
  equal(verdict.status, "official-login");
  equal(verdict.credentialHost, true);
});

test("does not grant credential permission to arbitrary Valve subdomain", () => {
  const verdict = detector.classify("https://news.steampowered.com/");
  equal(verdict.status, "valve");
  equal(verdict.credentialHost, false);
});

test("blocks deceptive suffix after official host", () => {
  const verdict = detector.classify("https://steamcommunity.com.evil.test/login");
  equal(verdict.risk, "danger");
});

test("warns about a one-character Steam Community typo", () => {
  const verdict = detector.classify("https://steamcommunlty.test/");
  equal(verdict.status, "suspicious");
});

test("blocks unicode homograph of Steam", () => {
  const verdict = detector.classify("https://steаmcommunity.test/"); // Cyrillic а
  equal(verdict.risk, "danger");
  includes(verdict.reasons.join(" "), "Unicode");
});

test("does not treat Steam in a path as an official host", () => {
  const verdict = detector.classify("https://example.test/articles/steam-security");
  equal(verdict.status, "unknown");
});

test("rejects non-web schemes", () => {
  equal(detector.classify("javascript:alert(1)").risk, "danger");
});

test("sanitizes credentials, query and fragment", () => {
  equal(detector.sanitizeUrl("https://user:pass@example.test/path?token=secret#code"), "https://example.test/path");
});

test("extracts relying party from Steam OpenID URL", () => {
  const url = "https://steamcommunity.com/openid/login?openid.realm=https%3A%2F%2Fwww.imbastar.com%2F&openid.return_to=https%3A%2F%2Fwww.imbastar.com%2Flogin";
  equal(detector.parseOpenIdRelyingParty(url), "www.imbastar.com");
});

test("extracts relying party from visible Steam OpenID text", () => {
  const url = "https://steamcommunity.com/openid/login";
  equal(detector.parseOpenIdRelyingParty(url, "使用您的 Steam 帐户登录到 www.imbastar.com"), "www.imbastar.com");
});

test("does not parse OpenID parameters on a third-party host", () => {
  const url = "https://evil.test/openid/login?openid.realm=https%3A%2F%2Fexample.test";
  equal(detector.parseOpenIdRelyingParty(url), null);
});

test("recognizes C5GAME and Imbastar as related without trusting them", () => {
  const relation = detector.findOpenIdRelationship("www.c5game.com", "www.imbastar.com");
  equal(relation.label, "C5GAME / Imbastar");
  equal(relation.assurance, "recognized-not-trusted");
});

test("recognizes third-party executable download target", () => {
  const target = detector.inspectDownloadTarget("https://download.example.test/SteamManagerSetup.exe?token=secret");
  equal(target.extension, "exe");
  equal(target.fileLike, true);
  equal(target.valveTarget, false);
  equal(target.url, "https://download.example.test/SteamManagerSetup.exe");
});

test("recognizes Valve-controlled download target", () => {
  const target = detector.inspectDownloadTarget("https://cdn.steamstatic.com/client/installer/SteamSetup.exe");
  equal(target.fileLike, true);
  equal(target.valveTarget, true);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
