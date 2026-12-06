/* Steam Defender - popup 逻辑（主页 / 白名单 / 黑名单 / 疑似名单 四标签） */
'use strict';
/* global chrome, SD */

const $ = (id) => document.getElementById(id);
const HAS_CHROME = typeof chrome !== 'undefined' && chrome.storage;

/* ---------- 标签切换 ---------- */
document.querySelectorAll('nav.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    ['home', 'whitelist', 'blocked', 'suspected', 'rules'].forEach((t) => {
      $('tab-' + t).hidden = (btn.dataset.tab !== t);
    });
    if (btn.dataset.tab === 'blocked') renderBlocked();
    if (btn.dataset.tab === 'suspected') renderSuspected();
    if (btn.dataset.tab === 'rules') renderRulesTab();
  });
});

/* ---------- 规则源标签页 ---------- */
function renderRulesTab() {
  if (!HAS_CHROME) { $('rules-status').textContent = '（浏览器预览模式）'; return; }
  chrome.runtime.sendMessage({ type: 'SD_GET_RULES_STATE' }, (r) => {
    if (!r) return;
    $('rules-url').value = r.url || '';
    renderRulesStatus(r.state, r.url);
  });
}

function renderRulesStatus(state, url) {
  const box = $('rules-status');
  if (!state) {
    box.innerHTML = '<div class="meta">未安装远程规则' + (url ? '（已配置 URL，等待检查）' : '（未配置 URL）') +
      '<br>本地启发式检测（域名相似度/内容多信号/logo 识别）不依赖远程规则，始终可用。</div>';
    return;
  }
  box.innerHTML = '<div class="meta"><b style="color:#dce8ee">规则 v' + state.version + '</b>' +
    ' · 恶意 ' + (state.malicious || []).length + ' 个 · 疑似 ' + (state.suspected || []).length + ' 个' +
    '<br>安装时间：' + new Date(state.installedAt).toLocaleString('zh-CN') +
    '<br>来源：' + (state.source || url || '') + '</div>';
}

$('rules-update').addEventListener('click', () => {
  const url = $('rules-url').value.trim();
  $('rules-update').textContent = '检查中…';
  chrome.runtime.sendMessage({ type: 'SD_UPDATE_RULES', url: url }, (r) => {
    $('rules-update').textContent = '保存并检查更新';
    if (!r) { $('rules-status').innerHTML = '<div class="meta" style="color:#ff6b64">无响应</div>'; return; }
    if (r.ok) {
      $('rules-status').innerHTML = '<div class="meta" style="color:#4fbf67">✓ 已安装规则 v' + r.version +
        '（恶意 ' + r.malicious + ' · 疑似 ' + r.suspected + '）</div>';
    } else {
      $('rules-status').innerHTML = '<div class="meta" style="color:#ff6b64">✗ ' + (r.errors || ['未知错误']).join('；') +
        '<br>规则未变更，本地检测不受影响。</div>';
    }
  });
});

/* ---------- 白名单子标签：域名 / 诈骗案例 / 防骗案例 ---------- */
document.querySelectorAll('.subtab').forEach((sub) => {
  sub.addEventListener('click', () => {
    document.querySelectorAll('.subtab').forEach((s) => s.classList.remove('active'));
    sub.classList.add('active');
    const isDomains = sub.dataset.sub === 'domains';
    $('wl-domains').hidden = !isDomains;
    $('wl-cases').hidden = isDomains;
    if (!isDomains) renderCases(sub.dataset.sub);
  });
});

function renderCases(kind) {
  const list = (kind === 'scam') ? SDCases.SCAM_CASES : SDCases.ANTI_CASES;
  $('cases-hint').textContent = (kind === 'scam')
    ? '真实受骗案例与骗局披露（链接为外部站点，本扩展不对其内容负责）。'
    : 'Steam 官方与社区整理的防骗/识别/自救指南。';
  const box = $('case-list');
  box.innerHTML = '';
  list.forEach((c) => {
    const row = document.createElement('div');
    row.className = 'case';
    const title = document.createElement('div');
    title.className = 'case-title';
    title.textContent = c.title;
    const meta = document.createElement('div');
    meta.className = 'case-meta';
    const tags = document.createElement('div');
    tags.className = 'case-tags';
    const s = document.createElement('span');
    s.className = 'case-tag';
    s.textContent = c.source;
    const l = document.createElement('span');
    l.className = 'case-tag' + (c.lang === '中文' ? ' zh' : '');
    l.textContent = c.lang;
    tags.appendChild(s); tags.appendChild(l);
    const open = document.createElement('button');
    open.className = 'case-open';
    open.textContent = '打开';
    open.addEventListener('click', () => window.open(c.url, '_blank', 'noopener'));
    meta.appendChild(tags); meta.appendChild(open);
    row.appendChild(title); row.appendChild(meta);
    box.appendChild(row);
  });
}

/* ---------- 域名行：域名 + 用途（直接可见）+ 快捷复制 + 快捷跳转 ---------- */
function domainRow(domain, usage) {
  const row = document.createElement('div');
  row.className = 'wl-item';
  const left = document.createElement('div');
  left.className = 'wl-item-left';
  const name = document.createElement('div');
  name.className = 'wl-item-domain';
  name.textContent = domain;
  const use = document.createElement('div');
  use.className = 'wl-item-usage';
  use.textContent = usage || '';
  left.appendChild(name); left.appendChild(use);
  const ops = document.createElement('div');
  ops.className = 'ops';
  const copy = document.createElement('button');
  copy.textContent = '复制';
  copy.title = '复制 https://' + domain + '/';
  copy.addEventListener('click', () => {
    const text = 'https://' + domain + '/';
    if (navigator.clipboard) navigator.clipboard.writeText(text);
    copy.textContent = '已复制';
    setTimeout(() => { copy.textContent = '复制'; }, 1200);
  });
  const jump = document.createElement('button');
  jump.textContent = '跳转';
  jump.title = '打开 https://' + domain + '/';
  jump.addEventListener('click', () => window.open('https://' + domain + '/', '_blank', 'noopener'));
  ops.appendChild(copy); ops.appendChild(jump);
  row.appendChild(left); row.appendChild(ops);
  return row;
}

/* ---------- 主页 ---------- */
if (HAS_CHROME) chrome.storage.local.get(['sdStats', 'sdPaused', 'sdSuspected', 'sdBlocked']).then((data) => {
  const stats = data.sdStats || {};
  $('s-blocked').textContent = stats.blocked || 0;
  $('s-warned').textContent = stats.warned || 0;
  $('s-prechecks').textContent = stats.prechecks || 0;
  $('s-suspected').textContent = Object.keys(data.sdSuspected || {}).length;
  $('n-sus').textContent = Object.keys(data.sdSuspected || {}).length;
  $('n-blk').textContent = Object.keys(data.sdBlocked || {}).length;
  $('pause').checked = !!data.sdPaused;
});
$('pause').addEventListener('change', (e) => {
  if (HAS_CHROME) chrome.storage.local.set({ sdPaused: e.target.checked });
});

/* ---------- 白名单：模块化展开 ---------- */
$('c-official').textContent = SD.OFFICIAL_DOMAINS.length + ' 个域名';
$('c-third').textContent = (Object.keys(SD.KNOWN_THIRD_PARTY).length + (HAS_CHROME ? 0 : 0)) + ' 个平台（可增删）';
const SEARCH_DISPLAY = ['google.com（仅搜索页）', 'bing.com', 'www.baidu.com', 'm.baidu.com'].concat(SD.SEARCH_SUFFIX_HOSTS);
$('c-search').textContent = SEARCH_DISPLAY.length + ' 个域名';

const WL_META = {
  official: {
    title: 'Valve 官方域名',
    note: '这些域名属于 Valve 官方体系，可以安全输入 Steam 凭据（账号密码、令牌）。',
    cls: 'wl-official', tag: 'Valve 官方',
    items: SD.OFFICIAL_DOMAINS
  },
  search: {
    title: '搜索引擎豁免',
    note: '搜索结果摘要中会出现任意关键词，这些域名不参与内容仿冒判定，也永远不会被记入疑似名单。',
    cls: '', tag: '搜索引擎',
    items: SEARCH_DISPLAY
  }
};

/* 第三方平台面板：内置 + 用户自定义，支持增删 */
function getCustomThird() {
  if (!HAS_CHROME) return Promise.resolve([]);
  return chrome.storage.local.get('sdCustomThirdParty').then((d) => d.sdCustomThirdParty || []);
}

function saveCustomThird(list) {
  return chrome.storage.local.set({ sdCustomThirdParty: list });
}

function renderThirdPanel(panel) {
  const h = document.createElement('h3');
  h.textContent = '已识别第三方平台';
  const note = document.createElement('p');
  note.className = 'wl-note';
  note.textContent = '进入这些平台时会收到"第三方平台"风险提醒。扩展只表示"已识别"，不对其安全性背书。';
  panel.innerHTML = '';
  panel.appendChild(h); panel.appendChild(note);

  /* ---- 添加入口置于最上方，便于发现 ---- */
  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.gap = '6px';
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = '添加平台域名，如 example.com';
  input.style.cssText = 'flex:1; padding:6px 9px; border-radius:6px; border:1px solid #3a4f58; background:#171d21; color:#dce8ee; font-size:12.5px;';
  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.textContent = '添加';
  addBtn.style.cssText = 'padding:6px 14px; border-radius:6px; border:none; background:#1a6dd6; color:#fff; cursor:pointer; font-size:12.5px;';
  form.appendChild(input); form.appendChild(addBtn);
  panel.appendChild(form);

  /* ---- 我添加的平台（紧跟添加框，防止找不到） ---- */
  const customTitle = document.createElement('p');
  customTitle.className = 'wl-note';
  customTitle.textContent = '我添加的平台（进入时同样提醒）：';
  panel.appendChild(customTitle);

  const customBox = document.createElement('div');
  customBox.id = 'custom-third-box';
  panel.appendChild(customBox);

  /* ---- 内置平台列表（用途 + 复制/跳转） ---- */
  const builtinTitle = document.createElement('p');
  builtinTitle.className = 'wl-note';
  builtinTitle.textContent = '内置平台（静态，随扩展更新）：';
  panel.appendChild(builtinTitle);

  const THIRD_USAGE = {
    'c5game.com': '游戏饰品交易平台（与 Imbastar 关联运营）',
    'imbastar.com': 'C5GAME 关联运营站点',
    'buff.163.com': '网易旗下饰品交易平台',
    'igxe.cn': '饰品交易平台',
    'youpin898.com': '悠悠有品，饰品交易平台',
    'steamdb.info': '第三方 Steam 数据库（非官方，只读数据）'
  };
  Object.keys(SD.KNOWN_THIRD_PARTY).forEach(function (d) {
    const row = domainRow(d, THIRD_USAGE[d] || '第三方游戏平台');
    row.classList.add('wl-third');
    panel.appendChild(row);
  });

  function renderCustom() {
    getCustomThird().then((list) => {
      customBox.innerHTML = '';
      if (!list.length) {
        const empty = document.createElement('div');
        empty.className = 'wl-note';
        empty.textContent = '（暂无自定义平台）';
        customBox.appendChild(empty);
        return;
      }
      list.forEach((d) => {
        const row = document.createElement('div');
        row.className = 'wl-item wl-third';
        const name = document.createElement('span');
        name.textContent = d;
        const del = document.createElement('button');
        del.className = 'remove';
        del.textContent = '移除';
        del.style.cssText = 'background:none;border:1px solid #5b3535;color:#ff6b64;border-radius:6px;padding:2px 9px;cursor:pointer;font-size:11px;';
        del.addEventListener('click', () => {
          saveCustomThird(list.filter((x) => x !== d)).then(renderCustom);
        });
        row.appendChild(name); row.appendChild(del);
        customBox.appendChild(row);
      });
    });
  }
  renderCustom();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    let v = input.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[\/\s]/)[0];
    if (!v || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) { input.placeholder = '域名格式不对，如 example.com'; input.value = ''; return; }
    if (SD.isOfficialHost(v)) { input.placeholder = '这是官方域名，无需加入第三方'; input.value = ''; return; }
    getCustomThird().then((list) => {
      if (list.indexOf(v) === -1 && !SD.KNOWN_THIRD_PARTY[v]) {
        saveCustomThird(list.concat([v])).then(renderCustom);
      }
      input.value = '';
    });
  });
}

document.querySelectorAll('.tile').forEach((tile) => {
  tile.addEventListener('click', () => {
    const key = tile.dataset.wl;
    const expanded = !tile.classList.contains('active');
    document.querySelectorAll('.tile').forEach((t) => t.classList.remove('active'));
    const panel = $('wl-panel');
    if (!expanded) { panel.hidden = true; return; }
    tile.classList.add('active');
    if (key === 'third') {
      renderThirdPanel(panel);
      panel.hidden = false;
      return;
    }
    const meta = WL_META[key];
    panel.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = meta.title;
    const note = document.createElement('p');
    note.className = 'wl-note';
    note.textContent = meta.note;
    panel.appendChild(h); panel.appendChild(note);
    const usage = USAGE_MAP[key] || {};
    meta.items.forEach(function (it) {
      const item = (typeof it === 'string') ? { domain: it } : it;
      const row = domainRow(item.domain, usage[item.domain] || (item.tag || ''));
      if (meta.cls) row.classList.add(meta.cls);
      panel.appendChild(row);
    });
    panel.hidden = false;
  });
});

/* 各域名用途说明 */
const USAGE_MAP = {
  official: {
    'steampowered.com': 'Steam 商店/客户端官网（购买游戏、下载客户端）',
    'steamchina.com': '蒸汽平台（Steam 中国官方商店）',
    'steamgames.com': 'Steam 合作伙伴后台（游戏开发者/发行商）',
    'steamcommunity.com': '社区/市场/个人主页/交易报价',
    'steamstatic.com': '官方静态资源 CDN',
    'steamchat.com': '官方好友聊天服务',
    'valvesoftware.com': 'Valve 公司官网',
    'valve.net': 'Valve 网络服务',
    'steampipe.akamaized.net': '官方游戏下载 CDN',
    'steamserver.net': '官方游戏服务器网络',
    'steampowered.com.cn': 'Steam 中国门户（上海蒸汽周官网等）'
  },
  search: {}
};

/* ---------- 名单渲染 ---------- */
function fmtTs(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('zh-CN');
}

function renderList(container, key, removeType, isBlocked) {
  if (!HAS_CHROME) { container.innerHTML = '<div class="empty">暂无记录</div>'; return; }
  chrome.storage.local.get(key).then((data) => {
    const map = data[key] || {};
    container.innerHTML = '';
    if (!Object.keys(map).length) {
      container.innerHTML = '<div class="empty">暂无记录</div>';
      return;
    }
    Object.keys(map).sort((a, b) => (map[b].ts || 0) - (map[a].ts || 0)).forEach((d) => {
      const rec = map[d];
      const entry = document.createElement('div');
      entry.className = 'entry';
      const head = document.createElement('div');
      head.className = 'entry-head';
      const name = document.createElement('b');
      name.textContent = d;
      const del = document.createElement('button');
      del.className = 'remove';
      del.textContent = '移除';
      del.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: removeType, domain: d }, () => {
          if (isBlocked) renderBlocked(); else renderSuspected();
        });
      });
      head.appendChild(name); head.appendChild(del);
      entry.appendChild(head);
      const meta = document.createElement('div');
      meta.className = 'meta';
      const reasons = (rec.reasons || []).map((r) => '· ' + r).join('<br>');
      meta.innerHTML = (reasons ? '<div class="reasons">' + reasons + '</div>' : '') +
        (isBlocked
          ? '<div>拦截 ' + (rec.count || 1) + ' 次，最近：' + fmtTs(rec.ts) + '</div>'
          : '<div>首次记录：' + fmtTs(rec.ts) + '</div>');
      entry.appendChild(meta);
      container.appendChild(entry);
    });
  });
}

function renderBlocked() { renderList($('blocked-list'), 'sdBlocked', 'SD_REMOVE_BLOCKED', true); }
function renderSuspected() { renderList($('sus-list'), 'sdSuspected', 'SD_REMOVE_SUSPECTED', false); }
