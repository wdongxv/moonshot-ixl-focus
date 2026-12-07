// bootstrap.js — ISOLATED world, document_start，先于 content.js 执行。
// Safari 的 safari-web-extension-converter 不支持 manifest 的 "world": "MAIN" 键，
// 因此用 <script> 标签把 inject_main.js 注入页面主世界（MAIN world），
// 使其能包装页面自身的 window.fetch / XMLHttpRequest。
// 该注入发生在 document_start，早于页面业务脚本加载。
(() => {
  'use strict';
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('injected/inject_main.js');
  script.onload = () => script.remove();
  (document.head || document.documentElement).appendChild(script);
})();
