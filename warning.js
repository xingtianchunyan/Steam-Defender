"use strict";

const token = location.hash.slice(1);
const host = document.querySelector("#blockedHost");
const url = document.querySelector("#blockedUrl");
const reasons = document.querySelector("#blockedReasons");
const leave = document.querySelector("#leaveButton");
const proceed = document.querySelector("#continueButton");

chrome.runtime.sendMessage({ type: "GET_PENDING", token }, (pending) => {
  if (!pending) {
    host.textContent = "拦截记录已过期";
    url.textContent = "请关闭此页面并重新检查链接";
    proceed.hidden = true;
    return;
  }
  host.textContent = pending.result.hostname || "未知主机";
  url.textContent = pending.result.normalizedUrl || "—";
  reasons.replaceChildren(...pending.result.reasons.map((reason) => {
    const item = document.createElement("li");
    item.textContent = reason;
    return item;
  }));
});

leave.addEventListener("click", () => chrome.runtime.sendMessage({ type: "LEAVE_PENDING", token }));
proceed.addEventListener("click", () => {
  proceed.disabled = true;
  proceed.textContent = "正在继续…";
  chrome.runtime.sendMessage({ type: "CONTINUE_PENDING", token }, (response) => {
    if (!response || !response.ok) {
      proceed.textContent = "记录已过期";
    }
  });
});
