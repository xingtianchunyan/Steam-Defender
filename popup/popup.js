/* Steam Defender - popup 逻辑 */
'use strict';
/* global chrome */
const keys = ['sdStats', 'sdPaused', 'sdSuspected'];

chrome.storage.local.get(keys).then((data) => {
  const stats = data.sdStats || {};
  document.getElementById('s-blocked').textContent = stats.blocked || 0;
  document.getElementById('s-warned').textContent = stats.warned || 0;
  document.getElementById('s-prechecks').textContent = stats.prechecks || 0;
  document.getElementById('s-suspected').textContent = Object.keys(data.sdSuspected || {}).length;
  document.getElementById('pause').checked = !!data.sdPaused;

  const list = document.getElementById('sus-list');
  const suspected = data.sdSuspected || {};
  const domains = Object.keys(suspected);
  if (!domains.length) {
    list.innerHTML = '<div class="empty">暂无记录。页面多信号判定命中后会自动记入。</div>';
  } else {
    domains.forEach((d) => {
      const row = document.createElement('div');
      row.className = 'sus';
      const name = document.createElement('span');
      name.textContent = d;
      const del = document.createElement('button');
      del.textContent = '移除';
      del.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'SD_REMOVE_SUSPECTED', domain: d }, () => row.remove());
      });
      row.appendChild(name); row.appendChild(del);
      list.appendChild(row);
    });
  }
});

document.getElementById('pause').addEventListener('change', (e) => {
  chrome.storage.local.set({ sdPaused: e.target.checked });
});
