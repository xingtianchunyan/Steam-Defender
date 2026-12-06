/* Steam Defender - blocked.html 与 precheck.html 共享脚本 */
'use strict';
/* global chrome */
const SD = (typeof require === 'function') ? require('../common/detect.js') : self.SD;
const qs = new URLSearchParams(location.search);
const page = location.pathname.endsWith('blocked.html') ? 'blocked' : 'precheck';

function el(id) { return document.getElementById(id); }

function renderVerdict(v) {
  const verdict = el('verdict'), detail = el('detail');
  verdict.classList.remove('pending', 'ok', 'warn', 'bad');
  if (v.level === 'official') {
    verdict.classList.add('ok');
    verdict.textContent = 'Valve 官方域名';
    detail.textContent = '该链接属于 Steam 官方域名体系（' + v.registered + '）。';
  } else if (v.level === 'suspect') {
    verdict.classList.add('bad');
    verdict.textContent = '发现仿冒特征';
    detail.textContent = '目标 ' + v.host + ' 不是 Valve 官方域名。';
    const ul = document.createElement('ul');
    ul.className = 'reasons';
    v.reasons.forEach((r) => { const li = document.createElement('li'); li.textContent = r; ul.appendChild(li); });
    detail.appendChild(ul);
  } else {
    verdict.classList.add('warn');
    // 0.1.4: 大字直接显示完整结论，不再另起一行小字
    verdict.textContent = '未发现明显仿冒特征，但这不代表网站可信';
    detail.textContent = '目标 ' + (v.host || '链接') + ' 未命中已知仿冒规则。预检未发现域名级风险，网站内容仍可能有害。';
  }
}

if (page === 'blocked') {
  const url = decodeURIComponent(qs.get('url') || '');
  el('target').textContent = '目标地址：' + url;
  const v = SD.domainVerdict(url);
  const ul = el('reasons');
  const list = document.createElement('ul');
  v.reasons.forEach((r) => { const li = document.createElement('li'); li.textContent = r; list.appendChild(li); });
  ul.appendChild(list);
  el('leave').addEventListener('click', () => {
    // 0.1.1: 直接关闭标签页，不再留下空白页
    chrome.tabs.getCurrent((tab) => chrome.tabs.remove(tab.id));
  });
  el('official').addEventListener('click', () => {
    chrome.tabs.update({ url: SD.OFFICIAL_ABOUT });
  });
  el('proceed').addEventListener('click', () => {
    // 先注册会话级放行（1 小时），否则 webNavigation 会把这次跳转再次拦回来
    chrome.runtime.sendMessage({ type: 'SD_ALLOW_DOMAIN', url: url }, () => {
      chrome.tabs.update({ url: url });
    });
  });
} else {
  const initial = qs.get('url');
  if (initial) { el('url').value = decodeURIComponent(initial); renderVerdict(SD.domainVerdict(decodeURIComponent(initial))); }
  el('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = el('url').value.trim();
    if (!u) return;
    try { renderVerdict(SD.domainVerdict(u)); } catch (err) { renderVerdict({ level: 'unknown', host: '', registered: '' }); }
  });
}
