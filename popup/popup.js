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

  /* ---- 内置平台列表 ---- */
  const builtinTitle = document.createElement('p');
  builtinTitle.className = 'wl-note';
  builtinTitle.textContent = '内置平台（静态，随扩展更新）：';
  panel.appendChild(builtinTitle);

  Object.keys(SD.KNOWN_THIRD_PARTY).forEach(function (d) {
    const row = document.createElement('div');
    row.className = 'wl-item wl-third';
    const tag = SD.KNOWN_THIRD_PARTY[d].related ? '与 ' + SD.KNOWN_THIRD_PARTY[d].related + ' 公开关联' : '内置';
    row.innerHTML = '<span>' + d + '</span><span class="tag">' + tag + '</span>';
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
