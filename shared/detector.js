(function (root) {
  "use strict";

  const rules = root.SteamDefenderRules;
  if (!rules) throw new Error("SteamDefenderRules must be loaded first");

  const CONFUSABLES = Object.freeze({
    "а": "a", "ɑ": "a", "α": "a", "Ꭺ": "a",
    "с": "c", "ϲ": "c", "ⅽ": "c",
    "е": "e", "ε": "e", "ҽ": "e",
    "і": "i", "ı": "i", "ɩ": "i", "ι": "i", "ӏ": "i",
    "ⅼ": "l", "Ӏ": "l", "Ɩ": "l",
    "м": "m", "ｍ": "m",
    "ո": "n", "п": "n",
    "о": "o", "ο": "o", "օ": "o", "૦": "o",
    "р": "p", "ρ": "p", "⍴": "p",
    "ѕ": "s", "ꜱ": "s", "ｓ": "s",
    "т": "t", "τ": "t", "ｔ": "t",
    "υ": "u", "ս": "u",
    "ѡ": "w", "ԝ": "w",
    "х": "x", "χ": "x",
    "у": "y", "ү": "y"
  });

  function decodePunycodeLabel(input) {
    if (!input.startsWith("xn--")) return input;
    const source = input.slice(4).toLowerCase();
    const output = [];
    const delimiter = source.lastIndexOf("-");
    let index = 0;
    if (delimiter >= 0) {
      for (const char of source.slice(0, delimiter)) output.push(char.codePointAt(0));
      index = delimiter + 1;
    }
    let n = 128;
    let i = 0;
    let bias = 72;
    const base = 36;

    const digit = (code) => {
      if (code >= 48 && code <= 57) return code - 22;
      if (code >= 97 && code <= 122) return code - 97;
      return base;
    };
    const adapt = (delta, points, first) => {
      delta = first ? Math.floor(delta / 700) : delta >> 1;
      delta += Math.floor(delta / points);
      let k = 0;
      while (delta > 455) {
        delta = Math.floor(delta / 35);
        k += base;
      }
      return k + Math.floor((base + 1) * delta / (delta + 38));
    };

    while (index < source.length) {
      const oldI = i;
      let weight = 1;
      for (let k = base; ; k += base) {
        if (index >= source.length) throw new Error("Invalid punycode");
        const value = digit(source.charCodeAt(index++));
        if (value >= base) throw new Error("Invalid punycode digit");
        i += value * weight;
        const threshold = k <= bias ? 1 : (k >= bias + 26 ? 26 : k - bias);
        if (value < threshold) break;
        weight *= base - threshold;
      }
      const points = output.length + 1;
      bias = adapt(i - oldI, points, oldI === 0);
      n += Math.floor(i / points);
      i %= points;
      output.splice(i, 0, n);
      i += 1;
    }
    return String.fromCodePoint(...output);
  }

  function unicodeHostname(hostname) {
    return hostname.split(".").map((label) => {
      try { return decodePunycodeLabel(label); } catch (_) { return label; }
    }).join(".");
  }

  function skeleton(value) {
    return value.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "")
      .split("").map((char) => CONFUSABLES[char] || char).join("")
      .replace(/[^a-z0-9.-]/g, "");
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      let previous = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const saved = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
        previous = saved;
      }
    }
    return row[b.length];
  }

  function isDomainOrSubdomain(hostname, domain) {
    return hostname === domain || hostname.endsWith(`.${domain}`);
  }

  function sanitizeUrl(raw) {
    try {
      const url = new URL(raw);
      url.username = "";
      url.password = "";
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch (_) {
      return String(raw || "").slice(0, 180);
    }
  }

  function parseOpenIdRelyingParty(raw, pageText) {
    let url;
    try { url = new URL(raw); } catch (_) { return null; }
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    if (hostname !== "steamcommunity.com" || !/^\/openid\/login\/?$/i.test(url.pathname)) return null;

    for (const key of ["openid.realm", "openid.return_to"]) {
      const value = url.searchParams.get(key);
      if (!value) continue;
      try {
        const relying = new URL(value);
        if (/^https?:$/.test(relying.protocol)) return relying.hostname.toLowerCase().replace(/\.$/, "");
      } catch (_) { /* fall back to visible page text */ }
    }

    const match = String(pageText || "").match(/(?:登录到|sign\s+in\s+to)\s+([a-z0-9.-]+\.[a-z]{2,})/i);
    return match ? match[1].toLowerCase().replace(/\.$/, "") : null;
  }

  function findOpenIdRelationship(sourceHost, relyingHost) {
    const source = String(sourceHost || "").toLowerCase().replace(/\.$/, "");
    const relying = String(relyingHost || "").toLowerCase().replace(/\.$/, "");
    return rules.openIdRelationships.find((entry) =>
      isDomainOrSubdomain(source, entry.sourceDomain) && isDomainOrSubdomain(relying, entry.relyingDomain)
    ) || null;
  }

  function inspectDownloadTarget(raw, base) {
    let url;
    try { url = new URL(raw, base); } catch (_) { return null; }
    if (!/^https?:$/.test(url.protocol)) return null;
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    let pathname = url.pathname;
    try { pathname = decodeURIComponent(pathname); } catch (_) { /* keep encoded path */ }
    const filename = pathname.split("/").filter(Boolean).pop() || "";
    const match = filename.toLowerCase().match(/\.(exe|msi|msix|appx|appxbundle|zip|rar|7z|dmg|pkg|apk|bat|cmd|scr)$/);
    const valveTarget = rules.valveDomains.some((domain) => isDomainOrSubdomain(hostname, domain));
    return {
      url: sanitizeUrl(url.toString()),
      hostname,
      filename,
      extension: match ? match[1] : "",
      fileLike: Boolean(match),
      valveTarget
    };
  }

  function result(status, risk, url, reasons, extra) {
    return Object.assign({
      status,
      risk,
      normalizedUrl: sanitizeUrl(url),
      reasons,
      rulesVersion: rules.version
    }, extra || {});
  }

  function classify(raw) {
    let url;
    try {
      url = new URL(String(raw).trim());
    } catch (_) {
      return result("invalid", "danger", raw, ["不是有效的网址"]);
    }

    if (!/^https?:$/.test(url.protocol)) {
      return result("invalid", "danger", raw, [`不允许的协议：${url.protocol}`]);
    }

    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const unicode = unicodeHostname(hostname);
    const hostSkeleton = skeleton(unicode);
    const reasons = [];

    if (rules.officialLoginHosts.includes(hostname)) {
      return result("official-login", "safe", url.toString(), ["Steam 官方登录主机"], {
        hostname, unicodeHostname: unicode, credentialHost: true
      });
    }

    const valveDomain = rules.valveDomains.find((domain) => isDomainOrSubdomain(hostname, domain));
    if (valveDomain) {
      return result("valve", "safe", url.toString(), [
        hostname === valveDomain ? "Valve 官方域名" : "Valve 网络下的子域名；不是已核验的登录入口"
      ], { hostname, unicodeHostname: unicode, credentialHost: false });
    }

    if (rules.knownMaliciousHosts.includes(hostname) || rules.demonstrationHosts.includes(hostname)) {
      return result("blocked", "danger", url.toString(), [
        rules.demonstrationHosts.includes(hostname) ? "命中内置安全演示规则" : "命中已复核恶意域名"
      ], { hostname, unicodeHostname: unicode, credentialHost: false });
    }

    if (url.username || url.password) reasons.push("网址包含容易隐藏真实主机的用户信息");
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) && /steam/i.test(url.href)) reasons.push("Steam 相关页面使用裸 IP 地址");

    const labels = hostSkeleton.split(".");
    const officialFragments = ["steamcommunity", "steampowered"];
    for (const fragment of officialFragments) {
      if (hostSkeleton.includes(`${fragment}.com`) || hostSkeleton.includes(fragment)) {
        reasons.push(`主机名模仿 ${fragment}`);
        break;
      }
    }

    let closest = null;
    for (const label of labels) {
      for (const token of rules.brandTokens) {
        const distance = levenshtein(label, token);
        const limit = token.length >= 10 ? 2 : 1;
        if (distance > 0 && distance <= limit && (!closest || distance < closest.distance)) {
          closest = { label, token, distance };
        }
      }
    }
    if (closest) reasons.push(`域名片段“${closest.label}”与“${closest.token}”高度相似`);
    if (hostname.includes("xn--") && rules.brandTokens.some((token) => hostSkeleton.includes(token))) {
      reasons.push("国际化域名包含与 Steam 相似的 Unicode 字符");
    }

    const highConfidence = reasons.some((reason) =>
      reason.includes("用户信息") || reason.includes("裸 IP") || reason.includes("Unicode") || reason.includes("模仿 steamcommunity") || reason.includes("模仿 steampowered")
    );
    if (reasons.length) {
      return result(highConfidence ? "blocked" : "suspicious", highConfidence ? "danger" : "warning", url.toString(), reasons, {
        hostname, unicodeHostname: unicode, credentialHost: false
      });
    }

    return result("unknown", "neutral", url.toString(), ["未发现明显仿冒特征，但这不代表网站可信"], {
      hostname, unicodeHostname: unicode, credentialHost: false
    });
  }

  const api = Object.freeze({
    classify,
    sanitizeUrl,
    skeleton,
    levenshtein,
    unicodeHostname,
    isDomainOrSubdomain,
    parseOpenIdRelyingParty,
    findOpenIdRelationship,
    inspectDownloadTarget
  });
  root.SteamDefender = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
