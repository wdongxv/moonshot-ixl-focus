// inject_main.js — runs in the page's MAIN world at document_start.
// Job: intercept IXL practice network calls and broadcast answer correctness
// to the isolated-world content script via window.postMessage.
// Read-only: nothing is modified, retried, or blocked.
(() => {
  'use strict';
  const TAG = 'ixl-cute-hook';
  const POSE_RE = /\/practice\/(pose|sample|recommend|answer|respond)/i;

  const broadcast = (payload) => {
    try { window.postMessage(Object.assign({ source: TAG }, payload), '*'); } catch (_) {}
  };

  // Recursively look for a boolean field whose name implies correctness.
  // IXL response field names are not documented, so match loosely and take
  // the first plausible hit at the shallowest depth.
  const CORRECT_RE = /(^|[^a-z])(is)?correct(ness)?([^a-z]|$)/i;
  const findCorrectness = (data) => {
    const seen = new Set();
    const queue = [{ o: data, depth: 0 }];
    while (queue.length) {
      const { o, depth } = queue.shift();
      if (!o || typeof o !== 'object' || depth > 7 || seen.has(o)) continue;
      seen.add(o);
      for (const k of Object.keys(o)) {
        let v;
        try { v = o[k]; } catch (_) { continue; }
        if (typeof v === 'boolean' && CORRECT_RE.test(k)) return v;
        if (v && typeof v === 'object') queue.push({ o: v, depth: depth + 1 });
      }
    }
    return null;
  };

  const inspectJson = (text, url) => {
    try {
      const data = JSON.parse(text);
      const correct = findCorrectness(data);
      broadcast({ type: 'pose', correct, url: String(url || ''), hasData: true });
    } catch (_) {
      broadcast({ type: 'pose', correct: null, url: String(url || ''), hasData: false });
    }
  };

  // ---- fetch hook ----
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function () {
      const args = arguments;
      let url = '';
      try {
        const first = args[0];
        url = (first && first.url) || (typeof first === 'string' ? first : '');
      } catch (_) {}
      const p = origFetch.apply(this, args);
      if (url && POSE_RE.test(url)) {
        p.then((res) => {
          try {
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('json')) res.clone().text().then((t) => inspectJson(t, url)).catch(() => {});
          } catch (_) {}
        }).catch(() => {});
      }
      return p;
    };
  }

  // ---- XHR hook (IXL's YUI stack uses XHR) ----
  const XO = XMLHttpRequest.prototype.open;
  const XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__ixlCuteUrl = url;
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => {
      try {
        const url = this.__ixlCuteUrl || '';
        if (!POSE_RE.test(url)) return;
        const ct = (this.getResponseHeader && this.getResponseHeader('content-type')) || '';
        if (ct.includes('json') && this.responseText) inspectJson(this.responseText, url);
      } catch (_) {}
    });
    return XS.apply(this, arguments);
  };

  broadcast({ type: 'hook-ready' });
})();
