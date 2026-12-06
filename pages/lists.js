/* Steam Defender - 名单管理页（疑似仿冒名单 / 拦截黑名单） */
'use strict';
/* global chrome */
let mode = 'suspected';

const HINTS = {
  suspected: '多信号判定命中后自动记入（仅保存在本机）。名单内网站仍可访问，但会持续以不安全方式提醒。',
  blocked: '域名级仿冒判定被拦截时自动记录（拦截次数与时间）。在拦截页选择"仍要访问"可临时放行 1 小时。'
};

function fmtTs(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleString('zh-CN');
}

function render() {
  const list = document.getElementById('list');
  list.innerHTML = '';
  document.getElementById('hint').textContent = HINTS[mode];

  chrome.storage.local.get(mode === 'suspected' ? 'sdSuspected' : 'sdBlocked').then((data) => {
    const map = (mode === 'suspected' ? data.sdSuspected : data.sdBlocked) || {};
    const domains = Object.keys(map);
    document.getElementById(mode === 'suspected' ? 'n-sus' : 'n-blk').textContent = domains.length;
    if (!domains.length) {
      list.innerHTML = '<div class="empty">暂无记录</div>';
      return;
    }
    domains.sort((a, b) => (map[b].ts || 0) - (map[a].ts || 0));
    domains.forEach((d) => {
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
        const type = mode === 'suspected' ? 'SD_REMOVE_SUSPECTED' : 'SD_REMOVE_BLOCKED';
        chrome.runtime.sendMessage({ type: type, domain: d }, () => render());
      });
      head.appendChild(name); head.appendChild(del);
      entry.appendChild(head);

      const meta = document.createElement('div');
      meta.className = 'meta';
      if (mode === 'suspected') {
        meta.innerHTML = (rec.reasons && rec.reasons.length
          ? '<div class="reasons">' + rec.reasons.map((r) => '· ' + r).join('<br>') + '</div>' : '') +
          '<div>首次记录：' + fmtTs(rec.ts) + '</div>' + (rec.url ? '<div>' + rec.url.slice(0, 100) + '</div>' : '');
      } else {
        meta.innerHTML = (rec.reasons && rec.reasons.length
          ? '<div class="reasons">' + rec.reasons.map((r) => '· ' + r).join('<br>') + '</div>' : '') +
          '<div>拦截 ' + (rec.count || 1) + ' 次，最近：' + fmtTs(rec.ts) + '</div>' +
          (rec.lastUrl ? '<div>' + rec.lastUrl.slice(0, 100) + '</div>' : '');
      }
      entry.appendChild(meta);
      list.appendChild(entry);
    });
  });
}

document.getElementById('tab-suspected').addEventListener('click', (e) => {
  mode = 'suspected';
  document.getElementById('tab-suspected').classList.add('active');
  document.getElementById('tab-blocked').classList.remove('active');
  document.getElementById('n-blk').textContent = '?';
  render();
});
document.getElementById('tab-blocked').addEventListener('click', () => {
  mode = 'blocked';
  document.getElementById('tab-blocked').classList.add('active');
  document.getElementById('tab-suspected').classList.remove('active');
  document.getElementById('n-sus').textContent = '?';
  render();
});

render();
