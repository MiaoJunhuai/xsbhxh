/* ===== 全站主题：浅色 / 深色（夜间模式） =====
 *
 * 默认跟随系统（prefers-color-scheme）；用户点导航栏按钮后可以手动切换。
 * 手动选择只在系统主题下一次变化前有效：系统主题一变，网页立即跟随系统并回到自动模式；
 * 系统主题没变时，手动选择会跨页、刷新保留（localStorage）。
 * 旧版只存了手动模式、没有系统快照的记录无法判断系统是否变过，打开时直接回到自动跟随。
 *
 * 这个文件必须放在每页 <head> 里同步加载，先于页面样式生效，避免先闪一下浅色。
 *
 * 约定：
 *   - 只认 html[data-theme="light" | "dark"]（CSS 里所有深色规则都挂在这个属性上）
 *   - html[data-theme-mode="auto" | "light" | "dark"] 记录用户选的是哪种模式
 *   - 没写 localStorage 就是 auto；只有 light / dark 两个固定值才会覆盖系统
 *   - xsb_theme_sys 记录手动选择当时的系统主题，用来判断系统后来有没有变过
 *   - 其他地方要读主题用 window.XSB_THEME（导航栏按钮也用它）
 */
(function () {
  'use strict';

  var KEY = 'xsb_theme_mode';
  var SYS_KEY = 'xsb_theme_sys';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var listeners = [];

  function systemTheme() {
    return (mq && mq.matches) ? 'dark' : 'light';
  }

  function storedMode() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === 'light' || v === 'dark') return v;
    } catch (e) {}
    return 'auto';
  }

  function storedSystem() {
    try {
      var v = localStorage.getItem(SYS_KEY);
      if (v === 'light' || v === 'dark') return v;
    } catch (e) {}
    return null;
  }

  function clearStored() {
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(SYS_KEY);
    } catch (e) {}
  }

  function remember(next) {
    try {
      if (next === 'auto') {
        localStorage.removeItem(KEY);
        localStorage.removeItem(SYS_KEY);
      } else {
        localStorage.setItem(KEY, next);
        localStorage.setItem(SYS_KEY, systemTheme());
      }
    } catch (e) {}
  }

  // 手动选择只在系统主题没变时有效。刷新 / 跨页加载时也要判断：
  //   - 系统快照与当前系统一致：保留手动选择
  //   - 系统快照与当前系统不一致，或旧版没有快照：回到自动跟随
  var mode = storedMode();
  if (mode !== 'auto' && storedSystem() !== systemTheme()) {
    mode = 'auto';
    clearStored();
  }

  var lastSystem = systemTheme();

  function resolved() {
    return mode === 'auto' ? systemTheme() : mode;
  }

  function applyMeta(theme) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    if (!meta.hasAttribute('data-xsb-light')) {
      meta.setAttribute('data-xsb-light', meta.getAttribute('content') || '#fbf4e3');
    }
    if (!meta.hasAttribute('data-xsb-dark')) {
      meta.setAttribute('data-xsb-dark', '#14110d');
    }
    meta.setAttribute('content', theme === 'dark' ? meta.getAttribute('data-xsb-dark') : meta.getAttribute('data-xsb-light'));
  }

  function apply() {
    var theme = resolved();
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-theme-mode', mode);
    root.style.colorScheme = theme;
    applyMeta(theme);
  }

  function notify() {
    var detail = { mode: mode, resolved: resolved() };
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](detail); } catch (e) {}
    }
    try {
      window.dispatchEvent(new CustomEvent('xsb:themechange', { detail: detail }));
    } catch (e) {}
  }

  function setMode(next) {
    if (next !== 'light' && next !== 'dark' && next !== 'auto') next = 'auto';
    mode = next;
    remember(mode);
    apply();
    notify();
  }

  function toggle() {
    setMode(resolved() === 'dark' ? 'light' : 'dark');
  }

  // 系统主题一变就回到自动跟随（包括手动模式下）
  function onSystemChange() {
    var now = systemTheme();
    if (now === lastSystem) return;
    lastSystem = now;
    mode = 'auto';
    clearStored();
    apply();
    notify();
  }

  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onSystemChange);
    else if (mq.addListener) mq.addListener(onSystemChange);
  }

  // iOS / Safari 在页面处于后台时可能不派发 matchMedia 的 change；回到页面时补查一次
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) onSystemChange();
  });
  window.addEventListener('pageshow', onSystemChange);
  window.addEventListener('focus', onSystemChange);

  window.addEventListener('storage', function (ev) {
    if (ev.key !== KEY) return;
    mode = storedMode();
    apply();
    notify();
  });

  apply();

  // 主题脚本在 <head> 里同步执行时，theme-color meta 可能还没解析到；DOM 就绪后再补一次
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { applyMeta(resolved()); });
  } else {
    applyMeta(resolved());
  }

  window.XSB_THEME = {
    KEY: KEY,
    mode: function () { return mode; },
    resolved: resolved,
    setMode: setMode,
    toggle: toggle,
    onChange: function (fn) {
      if (typeof fn === 'function') listeners.push(fn);
    }
  };
})();
