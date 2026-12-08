// content.js — IXL 糖果屋学生专注模式（ISOLATED world, document_start）
// 功能：未登录显示登录按钮 / Dashboard 只留学老师任务 / 隐藏 SmartScore 与扣分 / 只显示答对题数
// 纯展示层：不修改、不拦截任何业务请求；服务端 SmartScore 仍由 IXL 正常记录。

(() => {
  'use strict';

  // ------------------------------------------------------------- 常量
  const SIGNIN_RE = /\/signin(\/|$)/i;
  const DASH_RE = /\/dashboard(\/|$)/i;
  const PRACTICE_RE = /\/(math|ela|science|social-studies|spanish)\/grade-|\/practice\//i;
  const STORAGE_KEY = 'ixl-cute-counter-v1';
  const PILL_ID = 'ixl-cute-pill';
  const ROOT_ATTR = 'data-ixl-cute';
  const LOGGED_OUT_ATTR = 'data-ixl-cute-logged-out';
  const LOGIN_ID = 'ixl-cute-login';
  const COMPLETE_ID = 'ixl-cute-complete';

  const log = (...a) => { try { console.debug('[IXL糖果屋]', ...a); } catch (_) {} };

  // ------------------------------------------------------------- 工具
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const visible = (el) => !!el && el.getClientRects().length > 0;

  const isSignedIn = () => {
    // 登录后：用户菜单存在；未登录：导航上有 Sign in 按钮
    if ($('#user-nav-wrapper, .js-user-avatar')) return true;
    if (visible(document.querySelector('a.site-nav-button-sign-in'))) return false;
    // 页面骨架未就绪时乐观假设已登录，避免开局误跳
    return true;
  };

  // ------------------------------------------------------------- 1. 未登录时保留 Dashboard，并另开登录页
  const enforceAuth = () => {
    if (SIGNIN_RE.test(location.pathname)) return;
    if (!isSignedIn()) {
      if (!DASH_RE.test(location.pathname)) {
        location.replace('/dashboard');
        return;
      }
      if (!document.getElementById(LOGIN_ID)) {
        const login = document.createElement('button');
        login.id = LOGIN_ID;
        login.type = 'button';
        login.textContent = '登录 IXL';
        login.addEventListener('click', () => {
          window.open('/signin', '_blank', 'popup=yes,width=760,height=720');
        });
        document.documentElement.appendChild(login);
      }
      document.documentElement.setAttribute(LOGGED_OUT_ATTR, '');
    } else {
      document.getElementById(LOGIN_ID)?.remove();
      document.documentElement.removeAttribute(LOGGED_OUT_ATTR);
    }
  };

  // ------------------------------------------------------------- 2. Dashboard 专注模式
  const focusDashboard = () => {
    if (!DASH_RE.test(location.pathname)) return;
    const section = document.querySelector('section.student-dashboard-content');
    const keep = document.querySelector('.what-should-i-work-on-container');
    if (!section || !keep) return;

    $$(':scope > *', section).forEach((el) => {
      if (el !== keep) el.setAttribute('data-ixl-cute-hidden', 'dashboard');
    });

    const containers = keep.querySelector('section.containers');
    if (containers) {
      $$(':scope > *', containers).forEach((el) => {
        if (!el.classList.contains('skill-panels-container')) {
          el.setAttribute('data-ixl-cute-hidden', 'dashboard-extra');
        }
      });
    }

    const panels = keep.querySelector('.skill-panels-container');
    if (panels) {
      ['#skill-panels-RECENT_SKILLS', '#skill-panels-RECOMMENDED_SKILLS'].forEach((selector) => {
        const panel = $(selector, panels);
        if (panel) panel.setAttribute('data-ixl-cute-hidden', 'panel');
      });
    }
    ['#skill-tabs-RECENT_SKILLS', '#skill-tabs-RECOMMENDED_SKILLS'].forEach((selector) => {
      const tab = $(selector);
      if (tab) tab.setAttribute('data-ixl-cute-hidden', 'tab');
    });

    const teacherTab = $('#skill-tabs-SUGGESTIONS');
    if (teacherTab && !/active/.test(teacherTab.className)) teacherTab.click();
    const teacherPanel = $('#skill-panels-SUGGESTIONS');
    if (teacherPanel) teacherPanel.classList.remove('inactive');
    document.documentElement.setAttribute(ROOT_ATTR, 'dashboard');
  };

  // 用隐藏的 SmartScore 判断任务状态，只展示更友好的完成徽章。
  const enhanceTaskStatuses = () => {
    if (!DASH_RE.test(location.pathname)) return;
    $$('.student-suggested-skills-entry').forEach((card) => {
      const scoreEl = $('.student-suggested-skills-entry-smart-score', card);
      const score = parseInt((scoreEl?.textContent || '').match(/\d+/)?.[0] || '', 10);
      const host = $('.student-suggested-skill-link-wrapper', card);
      if (!host) return;

      const status = Number.isFinite(score) && score > 90 ? 'excellent' : Number.isFinite(score) && score > 80 ? 'completed' : '';
      const badge = $('.ixl-cute-task-status', host);
      if (!status) {
        if (badge) badge.remove();
        return;
      }
      const text = status === 'excellent' ? '🌟 优秀作业' : '✓ 已完成';
      // 仅在状态/文案变化时写 DOM，避免无条件 textContent 重写触发 MutationObserver 自循环
      if (!badge) {
        const el = document.createElement('span');
        el.className = 'ixl-cute-task-status';
        el.dataset.status = status;
        el.textContent = text;
        host.appendChild(el);
      } else if (badge.dataset.status !== status || badge.textContent !== text) {
        badge.dataset.status = status;
        badge.textContent = text;
      }
    });
  };

  // ------------------------------------------------------------- 2b. Dashboard：插入老师布置日期
  // 背景（2026-12-07 实测）：新版卡片组件不再渲染布置日期，但同源接口
  //   /dashboard/student/api/suggestions?userId=<uid> 仍返回每条的 suggestedDate（毫秒时间戳）。
  // 只读拉取接口，按 skillId 匹配原生任务卡。
  const ASSIGN_ATTR = 'data-ixl-cute-dated';
  let suggestionsPromise = null;
  let dateTimer = null;

  const getUserId = () => {
    const u = window.__STUDENT_DASHBOARD_PAGE_MODEL__?.loggedInUser?.userId;
    if (u) return u;
    // 兜底：从页面已发出的资源 URL 里抠 userId
    const hit = (performance.getEntriesByType('resource') || [])
      .map((e) => e.name)
      .find((n) => /\/api\/suggestions\?userId=(\d+)/.test(n));
    const m = hit && hit.match(/userId=(\d+)/);
    return m ? Number(m[1]) : null;
  };

  const fetchSuggestionDates = () => {
    if (suggestionsPromise) return suggestionsPromise;
    const uid = getUserId();
    if (!uid) return Promise.resolve(new Map());
    suggestionsPromise = fetch(`/dashboard/student/api/suggestions?userId=${uid}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? r.json() : { suggestions: [] }))
      .then((j) => {
        const map = new Map();
        (j.suggestions || []).forEach((it) => {
          const key = String(it.id || it.skillId || '');
          if (key && it.suggestedDate) map.set(key, it.suggestedDate);
        });
        log('拉取老师布置日期', map.size, '条');
        return map;
      })
      .catch((err) => {
        // 失败允许下次重试，不缓存失败态
        suggestionsPromise = null;
        log('布置日期拉取失败', err);
        return new Map();
      });
    return suggestionsPromise;
  };

  // 本地时区日期；同年只显示月日，跨年带年份
  const formatAssignDate = (ms) => {
    const d = new Date(ms);
    return d.toLocaleDateString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const enhanceTeacherDates = async () => {
    if (!DASH_RE.test(location.pathname)) return;
    const panel = $('#skill-panels-SUGGESTIONS');
    if (!panel) return;
    const infos = $$('[id^="student-suggested-skills-entry-info"]', panel).filter(
      (el) => !el.closest(`[${ASSIGN_ATTR}]`)
    );
    if (!infos.length) return;
    const dateMap = await fetchSuggestionDates();
    if (!dateMap.size) return;
    infos.forEach((info) => {
      const id = info.id.match(/(\d+)$/)?.[1];
      const ms = id && dateMap.get(id);
      if (!ms) return;
      const card = info.closest('.student-suggested-skills-entry');
      if (!card || card.hasAttribute(ASSIGN_ATTR)) return;
      const label = document.createElement('div');
      label.className = 'ixl-cute-assign-date';
      label.innerHTML = `<span class="ixl-cute-cal">📅</span><span class="ixl-cute-assign-text">布置于 ${formatAssignDate(ms)}</span>`;
      (info.parentElement || card).appendChild(label);
      card.setAttribute(ASSIGN_ATTR, String(ms));
    });
  };

  const scheduleDateEnhance = () => {
    if (dateTimer) return;
    dateTimer = setTimeout(() => {
      dateTimer = null;
      enhanceTeacherDates();
    }, 350);
  };

  // ------------------------------------------------------------- 3. 做题页：隐藏分数 + 答对计数
  const loadCounter = () => {
    try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '{}'); } catch (_) { return {}; }
  };
  const saveCounter = (o) => {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(o)); } catch (_) {}
  };

  let currentPesId = null;
  let correctCount = 0;
  let lastAttempted = null;
  let observerStarted = false;

  const getPesId = () => window.__PRACTICE_MODEL__?.pesId || null;

  const readSmartScore = () => {
    const el = $('#smartscore-container-id, .statistic-container.smartscore .statistic-content, .current-smartscore');
    if (!el) return null;
    const n = parseInt((el.innerText || el.textContent || '').match(/\d+/)?.[0] || '', 10);
    return Number.isFinite(n) ? n : null;
  };

  const updateCompleteButton = () => {
    const score = readSmartScore();
    let button = document.getElementById(COMPLETE_ID);
    if (score === null || score <= 90) {
      button?.remove();
      return;
    }
    if (!button) {
      button = document.createElement('button');
      button.id = COMPLETE_ID;
      button.type = 'button';
      button.textContent = '完成 ✓';
      button.addEventListener('click', () => {
        try {
          if (window.opener && !window.opener.closed) window.opener.location.reload();
        } catch (_) {}
        window.close();
        // WKWebView 若不允许脚本直接关闭，则回到 Dashboard；现有窗口代理会关闭弹窗并刷新首页。
        setTimeout(() => location.replace('/dashboard'), 120);
      });
      document.documentElement.appendChild(button);
    }
  };

  const wrongSignalPresent = () => {
    // 错误反馈的稳定信号（YUI3 + 新版共存）
    if ($$('.incorrect, [class*=" incorrect"], [class^="incorrect"]').some(visible)) return true;
    const expl = $('.correct-answer-explanation-container');
    if (expl && !/hidden/.test(expl.className) && visible(expl)) return true;
    if ($$('.yui3-correctanswer').some((el) => visible(el) && !/hidden/.test(el.className))) return true;
    return false;
  };

  const readAttempted = () => {
    const el = $('.statistic-container.problems-attempted .statistic-content, .problems-attempted .statistic-content');
    if (!el) return null;
    const n = parseInt((el.innerText || '').replace(/\D/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  };

  const ensurePill = () => {
    let pill = document.getElementById(PILL_ID);
    if (!pill) {
      pill = document.createElement('div');
      pill.id = PILL_ID;
      pill.innerHTML = '<span class="ixl-cute-star">⭐</span><span class="ixl-cute-label">答对</span><b class="ixl-cute-num">0</b><span class="ixl-cute-label">题</span>';
      document.documentElement.appendChild(pill);
    }
    pill.querySelector('.ixl-cute-num').textContent = String(correctCount);
    return pill;
  };

  const onAttemptedChanged = (now) => {
    const wrong = wrongSignalPresent();
    log('题目完成, attempted =', now, '错误信号 =', wrong);
    if (!wrong) {
      correctCount += 1;
      const all = loadCounter();
      all[currentPesId || 'unknown'] = correctCount;
      saveCounter(all);
      ensurePill();
      const pill = document.getElementById(PILL_ID);
      pill.classList.remove('pop');
      void pill.offsetWidth; // 重启动画
      pill.classList.add('pop');
    }
  };

  const startPracticeMode = () => {
    document.documentElement.setAttribute(ROOT_ATTR, 'practice');
    currentPesId = getPesId();
    const stored = loadCounter();
    correctCount = stored[currentPesId] || 0;
    lastAttempted = readAttempted();
    ensurePill();
    updateCompleteButton();
    log('做题模式 pesId =', currentPesId, '历史答对数 =', correctCount);

    if (observerStarted) return;
    observerStarted = true;
    const mo = new MutationObserver(() => {
      // pesId 变化 = 新的一轮练习，重新取计数
      const pes = getPesId();
      if (pes && pes !== currentPesId) {
        currentPesId = pes;
        correctCount = loadCounter()[pes] || 0;
        ensurePill();
      }
      const now = readAttempted();
      if (now !== null && now !== lastAttempted) {
        if (lastAttempted !== null && now > lastAttempted) onAttemptedChanged(now);
        lastAttempted = now;
      }
      updateCompleteButton();
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    // 兜底：每 2s 轮询一次统计数字（部分 qgen 题型不触发标准 mutation 文本冒泡）
    setInterval(() => {
      const now = readAttempted();
      if (now !== null && now !== lastAttempted) {
        if (lastAttempted !== null && now > lastAttempted) onAttemptedChanged(now);
        lastAttempted = now;
      }
      updateCompleteButton();
    }, 2000);
  };

  // ------------------------------------------------------------- 4. 网络钩子消息（辅助校验，当前版本仅记录）
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== 'ixl-cute-hook') return;
    if (ev.data.type === 'pose' && ev.data.correct !== null && ev.data.correct !== undefined) {
      log('网络钩子判题 =', ev.data.correct, ev.data.url);
    }
  });

  // ------------------------------------------------------------- 路由调度
  const route = () => {
    enforceAuth();
    if (DASH_RE.test(location.pathname)) {
      focusDashboard();
      enhanceTaskStatuses();
      enhanceTeacherDates();
    } else if (PRACTICE_RE.test(location.pathname) || /practice-jsp/.test(document.body?.className || '')) {
      startPracticeMode();
    } else {
      document.documentElement.setAttribute(ROOT_ATTR, 'site');
    }
  };

  // document_start 时 body 可能还没好，等一等再调度，并用 observer 兼容 SPA
  const boot = () => {
    document.addEventListener('click', (event) => {
      if (!DASH_RE.test(location.pathname)) return;
      const link = event.target.closest?.('#skill-panels-SUGGESTIONS a[data-suggestion-link], #skill-panels-SUGGESTIONS a.student-suggested-skill-link');
      if (!link?.href) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.open(link.href, '_blank', 'popup=yes,width=1200,height=900');
    }, true);
    route();
    const mo = new MutationObserver(() => {
      enforceAuth();
      if (DASH_RE.test(location.pathname)) {
        focusDashboard();
        enhanceTaskStatuses();
        scheduleDateEnhance();
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
    // URL 变化兜底（IXL 多为整页跳转，成本极低）
    let lastUrl = location.href;
    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        log('URL 变化，重新调度');
        route();
      }
    }, 1000);
  };

  if (document.documentElement) boot();
  else document.addEventListener('DOMContentLoaded', boot);
})();
