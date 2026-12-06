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
    ['home', 'whitelist', 'blocked', 'suspected'].forEach((t) => {
      $('tab-' + t).hidden = (btn.dataset.tab !== t);
    });
    if (btn.dataset.tab === 'blocked') renderBlocked();
    if (btn.dataset.tab === 'suspected') renderSuspected();
  });
});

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
$('c-third').textContent = Object.keys(SD.KNOWN_THIRD_PARTY).length + ' 个平台';
$('c-search').textContent = SD.SEARCH_HOSTS.length + ' 个域名';

const WL_META = {
  official: {
    title: 'Valve 官方域名',
    note: '这些域名属于 Valve 官方体系，可以安全输入 Steam 凭据（账号密码、令牌）。',
    cls: 'wl-official', tag: 'Valve 官方',
    items: SD.OFFICIAL_DOMAINS
  },
  third: {
    title: '已识别第三方平台',
    note: '这些是已知的第三方游戏交易平台。进入时会收到"第三方平台"风险提醒。扩展只表示"已识别"，不对其安全性背书——即使与 Steam 账号打通登录，也请自行评估交易风险。',
    cls: 'wl-third', tag: '第三方平台',
    items: Object.keys(SD.KNOWN_THIRD_PARTY).map(function (d) {
      return { domain: d, tag: SD.KNOWN_THIRD_PARTY[d].related ? '与 ' + SD.KNOWN_THIRD_PARTY[d].related + ' 公开关联' : '已识别' };
    })
  },
  search: {
    title: '搜索引擎豁免',
    note: '搜索结果摘要中会出现任意关键词，这些域名不参与内容仿冒判定，也永远不会被记入疑似名单。',
    cls: '', tag: '搜索引擎',
    items: SD.SEARCH_HOSTS
  }
};

document.querySelectorAll('.tile').forEach((tile) => {
  tile.addEventListener('click', () => {
    const key = tile.dataset.wl;
    const expanded = !tile.classList.contains('active');
    document.querySelectorAll('.tile').forEach((t) => t.classList.remove('active'));
    const panel = $('wl-panel');
    if (!expanded) { panel.hidden = true; return; }
    tile.classList.add('active');
    const meta = WL_META[key];
    panel.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = meta.title;
    const note = document.createElement('p');
    note.className = 'wl-note';
    note.textContent = meta.note;
    panel.appendChild(h); panel.appendChild(note);
    meta.items.forEach(function (it) {
      const item = (typeof it === 'string') ? { domain: it, tag: meta.tag } : it;
      const row = document.createElement('div');
      row.className = 'wl-item ' + meta.cls;
      row.innerHTML = '<span>' + item.domain + '</span><span class="tag">' + item.tag + '</span>';
      panel.appendChild(row);
    });
    panel.hidden = false;
  });
});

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
