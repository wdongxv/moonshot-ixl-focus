// content.js — IXL 糖果屋学生专注模式（ISOLATED world, document_start）
// Dashboard 保留老师任务。练习使用 IXL 原题和判题，按本轮题数结算。

(() => {
  'use strict';

  // ------------------------------------------------------------- 常量
  const SIGNIN_RE = /\/signin(\/|$)/i;
  const DASH_RE = /\/dashboard(\/|$)/i;
  const ROUND_LENGTH = 10;
  const ROOT_ATTR = 'data-ixl-cute';
  const LOGGED_OUT_ATTR = 'data-ixl-cute-logged-out';
  const LOGIN_ID = 'ixl-cute-login';
  const DASHBOARD_FAILURE_DELAY = 8000;

  const log = (...a) => { try { console.debug('[IXL糖果屋]', ...a); } catch (_) {} };

  // ------------------------------------------------------------- 工具
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const visible = (el) => !!el && el.getClientRects().length > 0;
  let dashboardFailureStartedAt = null;
  let reportedDashboardHealth = null;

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

  // 登录页首次出现 Remember 复选框时默认勾选；之后尊重用户手动取消。
  const enableRememberMeByDefault = () => {
    if (!SIGNIN_RE.test(location.pathname)) return;
    const remember = $('#remember-me');
    if (!remember || remember.hasAttribute('data-ixl-cute-initialized')) return;
    remember.setAttribute('data-ixl-cute-initialized', 'remember');
    if (!remember.checked && !remember.disabled) remember.click();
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

  const reportDashboardHealth = (state) => {
    if (state === reportedDashboardHealth) return;
    reportedDashboardHealth = state;
    try { window.webkit?.messageHandlers?.dashboardHealth?.postMessage(state); } catch (_) {}
  };

  // Dashboard 偶发只渲染出空面板。连续异常 8 秒后通知原生界面显示刷新按钮。
  const checkDashboardHealth = () => {
    if (!DASH_RE.test(location.pathname) || !isSignedIn()) {
      dashboardFailureStartedAt = null;
      reportDashboardHealth('healthy');
      return;
    }

    const panel = $('#skill-panels-SUGGESTIONS');
    const cards = panel ? $$('.student-suggested-skills-entry', panel) : [];
    const hasVisibleCard = cards.some((card) => {
      const rect = card.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const emptyState = panel && (
      $('.empty-state, .no-suggestions, [data-cy*="empty"]', panel) ||
      /no (skills|suggestions|assignments)|nothing to work on|all caught up|暂无|没有.*任务/i
        .test(panel.textContent || '')
    );
    const healthy = !!panel && (hasVisibleCard || !!emptyState);

    if (healthy) {
      dashboardFailureStartedAt = null;
      reportDashboardHealth('healthy');
      return;
    }

    if (dashboardFailureStartedAt === null) dashboardFailureStartedAt = Date.now();
    if (Date.now() - dashboardFailureStartedAt >= DASHBOARD_FAILURE_DELAY) {
      reportDashboardHealth('failed');
    }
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

  // ------------------------------------------------------------- 3. 练习轮次
  const ACTIVE_ITEM = ':is(.practice-item-root.practice-item-display, ' +
    '.practice-item:not(.practice-item-hidden):not(.practice-item-hidden-fade-out))';
  let round = null;

  const readAttempted = (host) => {
    const value = $('.problems-attempted .statistic-content', host)?.textContent.trim();
    return value && /^\d+$/.test(value) ? Number(value) : null;
  };

  const readQuestion = (host) => $(
    '.question-and-submission-view.fade-in .ixl-practice-crate > :not(input)', host
  );

  const readFeedback = (host) => {
    const wrongNext = $(`${ACTIVE_ITEM} .feedback-display > .next-problem button`, host);
    if (wrongNext) return { element: wrongNext, correct: false, next: wrongNext };

    const explanation = $(`${ACTIVE_ITEM} .correct-answer-explanation-container:not(.hidden)`, host);
    if (explanation) {
      return { element: explanation, correct: true, next: $('.cae-footer button', explanation) };
    }

    const accolade = $$(
      `${ACTIVE_ITEM} .accolades, ${ACTIVE_ITEM} .goal-reached-accolades`,
      host
    ).find((element) => element.textContent.trim());
    return accolade ? { element: accolade, correct: true } : null;
  };

  const showResult = (session) => {
    session.finished = true;
    session.observer.disconnect();
    session.controls.remove();

    const result = document.createElement('dialog');
    result.id = 'ixl-focus-result';
    result.setAttribute('aria-labelledby', 'ixl-focus-result-title');
    result.addEventListener('cancel', (event) => event.preventDefault());
    result.innerHTML = `
      <h2 id="ixl-focus-result-title">本轮练习</h2>
      <dl>
        <div><dt>已答</dt><dd>${session.total}</dd></div>
        <div><dt>答对</dt><dd>${session.correct}</dd></div>
        <div><dt>答错</dt><dd>${session.total - session.correct}</dd></div>
      </dl>
      <button type="button" autofocus>返回任务</button>
    `;
    $('button', result).addEventListener('click', returnToDashboard);
    session.result = result;
    document.body.appendChild(result);
    document.documentElement.setAttribute('data-ixl-focus-finished', '');
    if (typeof result.showModal === 'function') {
      result.showModal();
    } else {
      // iOS 15.0–15.3 的 WebKit 没有原生 dialog。
      result.classList.add('ixl-focus-result-fallback');
      result.setAttribute('role', 'dialog');
      result.setAttribute('aria-modal', 'true');
      result.setAttribute('open', '');
      $('button', result).focus();
    }
  };

  const returnToDashboard = () => {
    // 由原生窗口代理关闭弹窗并刷新首页。
    location.replace('/dashboard');
  };

  const updateRound = (session) => {
    const attempted = readAttempted(session.host);
    if (attempted === null) return;

    const feedback = readFeedback(session.host);
    if (feedback?.next && feedback.next.textContent.trim() !== '下一题') {
      feedback.next.textContent = '下一题';
    }

    // 页面可能先更新题数，也可能先渲染反馈。每个题号只接收一次新的反馈。
    const activeFeedback = feedback?.element ?? null;
    if (session.attempted === null) {
      session.attempted = attempted;
      session.activeFeedback = activeFeedback;
      session.question = readQuestion(session.host);
      return;
    }
    if (!feedback) {
      const question = readQuestion(session.host);
      if (question && question !== session.question) {
        // 换题后才收到的新反馈不能补算到上一道未识别的题。
        if (session.question && attempted > session.attempted && !session.pending) {
          session.incomplete = true;
          session.attempted = attempted;
        }
        session.question = question;
        session.awaitingFeedback = true;
      }
    }
    if (activeFeedback !== session.activeFeedback) {
      session.activeFeedback = activeFeedback;
      if (feedback && (session.awaitingFeedback || attempted > session.attempted)) {
        session.pending ??= feedback;
      }
    }

    if (attempted < session.attempted || attempted > session.attempted + 1) {
      session.incomplete = true;
      return;
    }
    if (attempted === session.attempted || !session.pending) return;

    const outcome = session.pending;
    session.pending = null;
    session.awaitingFeedback = false;
    session.attempted = attempted;
    session.total += 1;
    session.correct += Number(outcome.correct);

    if (!session.incomplete && session.total === ROUND_LENGTH) {
      showResult(session);
    } else if (outcome.next && !outcome.next.disabled && outcome.element === activeFeedback) {
      // 沿用 IXL 的下一题动作，跳过逐题讲解。提交答案仍由孩子操作。
      outcome.next.click();
    }
  };

  const finishEarly = (session) => {
    updateRound(session);
    if (session.finished) return;
    if (session.incomplete || session.attempted === null ||
        readAttempted(session.host) !== session.attempted) {
      const message = $('#ixl-focus-message', session.controls);
      message.textContent = '这轮有题目暂未取得判题结果。';
      message.hidden = false;
      const button = $('button', session.controls);
      button.textContent = '返回任务';
      button.removeEventListener('click', session.finish);
      button.addEventListener('click', returnToDashboard);
      return;
    }
    showResult(session);
  };

  const stopPractice = () => {
    round?.observer.disconnect();
    round?.controls.remove();
    round?.result?.remove();
    document.documentElement.removeAttribute('data-ixl-focus-finished');
    round = null;
  };

  const startPractice = (host) => {
    if (round?.host === host) return;
    stopPractice();
    document.documentElement.setAttribute(ROOT_ATTR, 'practice');

    const controls = document.createElement('div');
    controls.id = 'ixl-focus-controls';
    controls.innerHTML = `
      <p id="ixl-focus-message" role="status" hidden></p>
      <button type="button">结束练习</button>
    `;
    document.body.appendChild(controls);

    const session = {
      host, controls, attempted: null, question: null, activeFeedback: null, pending: null,
      total: 0, correct: 0, awaitingFeedback: true, incomplete: false, finished: false
    };
    session.finish = () => finishEarly(session);
    $('button', controls).addEventListener('click', session.finish);
    session.observer = new MutationObserver(() => updateRound(session));
    session.observer.observe(host, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'disabled', 'hidden']
    });
    round = session;
    updateRound(session);
  };

  // ------------------------------------------------------------- 路由调度
  const route = () => {
    enableRememberMeByDefault();
    enforceAuth();
    const practice = $('#practice-page-container');
    if (practice && !DASH_RE.test(location.pathname)) {
      startPractice(practice);
    } else {
      stopPractice();
      if (DASH_RE.test(location.pathname)) {
        focusDashboard();
        scheduleDateEnhance();
      } else if (document.documentElement.getAttribute(ROOT_ATTR) !== 'site') {
        document.documentElement.setAttribute(ROOT_ATTR, 'site');
      }
    }
    checkDashboardHealth();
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
    const observer = new MutationObserver(route);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setInterval(checkDashboardHealth, 1000);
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
