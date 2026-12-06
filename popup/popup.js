/* Steam Defender - popup 逻辑（主页 / 白名单 / 黑名单 / 疑似名单 四标签） */
'use strict';
/* global chrome, SD */

const $ = (id) => document.getElementById(id);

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
    if (btn.dataset.tab === 'whitelist') renderWhitelist();
  });
});

const HAS_CHROME = typeof chrome !== 'undefined' && chrome.storage;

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

/* ---------- 白名单（静态内置数据） ---------- */
function renderWhitelist() {
  const off = $('wl-official');
  if (off.childElementCount) return;
  SD.OFFICIAL_DOMAINS.forEach((d) => {
    const row = document.createElement('div');
    row.className = 'wl-item wl-official';
    row.innerHTML = '<span>' + d + '</span><span class="tag">Valve 官方</span>';
    off.appendChild(row);
  });
  const third = $('wl-third');
  Object.keys(SD.KNOWN_THIRD_PARTY).forEach((d) => {
    const row = document.createElement('div');
    row.className = 'wl-item wl-third';
    const note = SD.KNOWN_THIRD_PARTY[d].related ? '与 ' + SD.KNOWN_THIRD_PARTY[d].related + ' 公开关联' : '已识别平台';
    row.innerHTML = '<span>' + d + '</span><span class="tag">' + note + '</span>';
    third.appendChild(row);
  });
  const search = $('wl-search');
  SD.SEARCH_HOSTS.forEach((d) => {
    const row = document.createElement('div');
    row.className = 'wl-item';
    row.innerHTML = '<span>' + d + '</span><span class="tag">搜索引擎</span>';
    search.appendChild(row);
  });
}

/* ---------- 名单渲染 ---------- */
function fmtTs(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('zh-CN');
}

function renderList(container, key, removeType, isBlocked) {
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
