/* ============================================================
 * 团长结账工具 · 云账单前端模块｜桌面端自绘日期选择器
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：initDatePickers——桌面端把原生 type=date 换成自绘日历（安卓 / iOS 仍用原生）。
 * 从原「15. 事件绑定 & 启动」里抽出；由 bill-boot.js 的 bindEvents 调用。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

/* 日期选择器：安卓 / iPhone / iPad 继续用原生 type=date（系统选择器自带确认键），
 * 只有桌面端（PC）换成自绘日历——桌面浏览器原生日期下拉没有「确定」按钮。
 * 桌面端升级后仍是原来的 id 和 .value（YYYY-MM-DD），读写它的地方不用改。 */
function initDatePickers() {
  const ua = navigator.userAgent || '';
  const touchMac = /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1; // iPadOS 13+ 桌面版 UA
  if (/Android|iPhone|iPad|iPod/i.test(ua) || touchMac) return;

  const pop = $('datePop');
  const grid = $('dpGrid');
  if (!pop || !grid) return;

  const DATE_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M3 9.5h18"/><path d="M8 2.5v4"/><path d="M16 2.5v4"/></svg>';

  /* 把桌面端的原生日期框升级成只读文本框 + 日历图标 + 自绘面板 */
  function upgradeDateInput(el) {
    if (!el) return null;
    el.type = 'text';
    el.readOnly = true;
    el.setAttribute('inputmode', 'none');
    el.setAttribute('autocomplete', 'off');
    const ph = el.getAttribute('data-date-placeholder');
    if (ph) el.setAttribute('placeholder', ph);
    el.classList.add('date-input');
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', 'false');
    const wrap = document.createElement('span');
    wrap.className = 'date-wrap';
    if (el.parentNode) {
      el.parentNode.insertBefore(wrap, el);
      wrap.appendChild(el);
      const icon = document.createElement('span');
      icon.className = 'date-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = DATE_ICON_SVG;
      wrap.appendChild(icon);
    }
    return el;
  }

  const inputs = $$('input[type="date"]').map(upgradeDateInput).filter(Boolean);
  if (!inputs.length) return;
  const titleEl = $('dpTitle');
  const clearBtn = $('dpClear');
  const todayBtn = $('dpToday');
  const cancelBtn = $('dpCancel');
  const okBtn = $('dpOk');

  let active = null;     // 面板对应的输入框
  let picked = '';       // 面板里选中、还没点「确定」的日期；空字符串 = 没选
  let viewYear = 0;
  let viewMonth = 0;
  let posRaf = 0;

  function parseDay(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
    const dt = new Date(y, mo, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null;
    return dt;
  }

  function formatDay(dt) {
    return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
  }

  function renderGrid() {
    const todayStr = today();
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const days = new Date(viewYear, viewMonth + 1, 0).getDate();
    let html = '';
    for (let i = 0; i < 42; i++) {
      const day = i - firstDow + 1;
      if (day < 1 || day > days) {
        html += '<span class="dp-empty" aria-hidden="true"></span>';
        continue;
      }
      const ds = viewYear + '-' + pad2(viewMonth + 1) + '-' + pad2(day);
      const dow = (firstDow + day - 1) % 7;
      const sel = ds === picked;
      const isToday = ds === todayStr;
      html += '<button type="button" class="dp-day' + (sel ? ' is-selected' : '') + (isToday ? ' is-today' : '') +
        '" data-date="' + ds + '" tabindex="-1" aria-label="' + viewYear + '年' + (viewMonth + 1) + '月' + day + '日 ' + WEEK_CN[dow] +
        '" aria-pressed="' + (sel ? 'true' : 'false') + '"' + (isToday ? ' aria-current="date"' : '') + '>' + day + '</button>';
    }
    grid.innerHTML = html;
    if (titleEl) titleEl.textContent = viewYear + '年' + (viewMonth + 1) + '月';
    if (okBtn) okBtn.disabled = !picked;
    syncRoving();
  }

  /* 日历里只让一个日期进 Tab 顺序：有选中的用选中那天，否则今天 / 当月 1 号；
   * 方向键在格子里移动，Tab 就能直接跳到下面「确定」，不用把整月日期按个 Tab 一遍。 */
  function rovingDate() {
    if (picked) {
      const d = parseDay(picked);
      if (d && d.getFullYear() === viewYear && d.getMonth() === viewMonth) return picked;
    }
    const t = parseDay(today());
    if (t && t.getFullYear() === viewYear && t.getMonth() === viewMonth) return today();
    return viewYear + '-' + pad2(viewMonth + 1) + '-01';
  }

  function syncRoving() {
    const rove = rovingDate();
    $$('.dp-day[data-date]', grid).forEach(function (btn) {
      btn.setAttribute('tabindex', btn.dataset.date === rove ? '0' : '-1');
    });
  }

  function syncPicked() {
    $$('.dp-day[data-date]', grid).forEach(function (btn) {
      const on = btn.dataset.date === picked;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (okBtn) okBtn.disabled = !picked;
    syncRoving();
  }

  function focusDay(ds) {
    const btn = grid.querySelector('.dp-day[data-date="' + ds + '"]');
    if (!btn) return;
    try { btn.focus({ preventScroll: true }); } catch (e) { try { btn.focus(); } catch (e2) {} }
  }

  function positionPop() {
    if (!active || pop.hidden) return;
    const r = active.getBoundingClientRect();
    if (!r.width && !r.height) { closePop({ restoreFocus: false }); return; }
    if (r.bottom < 0 || r.top > window.innerHeight) { closePop({ restoreFocus: false }); return; }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8, gap = 6;
    // 按实际可见视口限制高度：手机地址栏伸缩时 100vh 可能比 innerHeight 大，
    // 「确定 / 取消」不能被顶到屏幕外，放不下就在面板内滚动。
    pop.style.maxHeight = Math.max(160, vh - margin * 2) + 'px';
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = r.left;
    if (left + pw > vw - margin) left = vw - pw - margin;
    if (left < margin) left = margin;
    let top = r.bottom + gap;
    if (top + ph > vh - margin) {
      const above = r.top - gap - ph;
      top = above >= margin ? above : Math.max(margin, vh - ph - margin);
    }
    if (top < margin) top = margin;
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  function closePop(opts) {
    if (pop.hidden) return;
    const prev = active;
    active = null;
    picked = '';
    pop.hidden = true;
    if (prev) prev.setAttribute('aria-expanded', 'false');
    if (opts && opts.restoreFocus && prev) {
      try { prev.focus({ preventScroll: true }); } catch (e) { try { prev.focus(); } catch (e2) {} }
    }
  }

  function openPop(input) {
    if (active && active !== input) closePop({ restoreFocus: false });
    active = input;
    const cur = parseDay(input.value);
    picked = cur ? formatDay(cur) : '';
    const base = cur || new Date();
    viewYear = base.getFullYear();
    viewMonth = base.getMonth();
    if (clearBtn) {
      clearBtn.hidden = !input.hasAttribute('data-date-clear');
      clearBtn.disabled = !input.value;
    }
    pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    renderGrid();
    positionPop();
    if (pop.hidden) return;
    if (picked) focusDay(picked);
    else {
      const todayCell = grid.querySelector('.dp-day[aria-current="date"]');
      focusDay(todayCell ? todayCell.dataset.date : (viewYear + '-' + pad2(viewMonth + 1) + '-01'));
    }
  }

  function shiftView(months) {
    const d = new Date(viewYear, viewMonth + months, 1);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    renderGrid();
  }

  // 输入框：点一下 / 回车 / 空格 / 下箭头打开，再点同一个收起
  inputs.forEach(function (input) {
    input.setAttribute('aria-expanded', 'false');
    input.addEventListener('click', function () {
      if (active === input) { closePop({ restoreFocus: true }); return; }
      openPop(input);
    });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar' || ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (active !== input) openPop(input);
      }
    });
  });

  // 年月翻页
  [['dpPrevYear', -12], ['dpPrevMonth', -1], ['dpNextMonth', 1], ['dpNextYear', 12]].forEach(function (pair) {
    const b = $(pair[0]);
    if (b) b.addEventListener('click', function () { shiftView(pair[1]); });
  });

  // 点日期只改面板里的待确认值，不动输入框
  grid.addEventListener('click', function (ev) {
    const t = ev.target;
    const btn = (t && t.closest) ? t.closest('.dp-day[data-date]') : null;
    if (!btn || !grid.contains(btn)) return;
    picked = btn.dataset.date;
    syncPicked();
  });

  // 方向键在日历里移动（左右 ±1 天，上下 ±7 天），跨月时跟着翻页
  grid.addEventListener('keydown', function (ev) {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
    if (!delta) return;
    const cur = (ev.target && ev.target.closest) ? ev.target.closest('.dp-day[data-date]') : null;
    if (!cur) return;
    ev.preventDefault();
    const d = parseDay(cur.dataset.date);
    if (!d) return;
    d.setDate(d.getDate() + delta);
    picked = formatDay(d);
    if (d.getFullYear() !== viewYear || d.getMonth() !== viewMonth) {
      viewYear = d.getFullYear();
      viewMonth = d.getMonth();
      renderGrid();
    } else {
      syncPicked();
    }
    focusDay(picked);
  });

  if (todayBtn) todayBtn.addEventListener('click', function () {
    const now = new Date();
    picked = today();
    if (viewYear !== now.getFullYear() || viewMonth !== now.getMonth()) {
      viewYear = now.getFullYear();
      viewMonth = now.getMonth();
      renderGrid();
    } else {
      syncPicked();
    }
    focusDay(picked);
  });

  if (clearBtn) clearBtn.addEventListener('click', function () {
    const input = active;
    if (!input || !input.value) return;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    closePop({ restoreFocus: true });
  });

  if (cancelBtn) cancelBtn.addEventListener('click', function () {
    closePop({ restoreFocus: true });
  });

  if (okBtn) okBtn.addEventListener('click', function () {
    if (!active || !picked) return;
    const input = active;
    if (input.value !== picked) {
      input.value = picked;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    closePop({ restoreFocus: true });
  });

  // 点面板外面收起，不改输入框
  document.addEventListener('pointerdown', function (ev) {
    if (pop.hidden || !active) return;
    const t = ev.target;
    if (t && t.closest && (t.closest('#datePop') || t === active)) return;
    closePop({ restoreFocus: false });
  }, true);

  // Esc 先关日历（捕获阶段拦住后面的详情 / 弹窗关闭逻辑）
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || pop.hidden) return;
    ev.preventDefault();
    ev.stopPropagation();
    closePop({ restoreFocus: true });
  }, true);

  // 页面滚动 / 窗口变化时跟着输入框走；输入框滚出视口就收起
  function onViewportChange() {
    if (pop.hidden) return;
    if (posRaf) return;
    posRaf = requestAnimationFrame(function () {
      posRaf = 0;
      if (!pop.hidden) positionPop();
    });
  }
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);
}
