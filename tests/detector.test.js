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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
