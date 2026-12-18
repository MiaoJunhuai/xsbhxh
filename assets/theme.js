/* ===== 全站主题：浅色 / 深色（夜间模式） =====
 *
 * 默认跟随系统（prefers-color-scheme）；用户点导航栏按钮后记住手动选择（localStorage）。
 * 这个文件必须放在每页 <head> 里同步加载，先于页面样式生效，避免先闪一下浅色。
 *
 * 约定：
 *   - 只认 html[data-theme="light" | "dark"]（CSS 里所有深色规则都挂在这个属性上）
 *   - html[data-theme-mode="auto" | "light" | "dark"] 记录用户选的是哪种模式
 *   - 没写 localStorage 就是 auto；只有 light / dark 两个固定值才会覆盖系统
 *   - 其他地方要读主题用 window.XSB_THEME（导航栏按钮也用它）
 */
(function () {
  'use strict';

  var KEY = 'xsb_theme_mode';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var listeners = [];

  function storedMode() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === 'light' || v === 'dark') return v;
    } catch (e) {}
    return 'auto';
  }

  var mode = storedMode();

  function systemDark() {
    return !!(mq && mq.matches);
  }

  function resolved() {
    return mode === 'auto' ? (systemDark() ? 'dark' : 'light') : mode;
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
    try {
      if (mode === 'auto') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, mode);
    } catch (e) {}
    apply();
    notify();
  }

  function toggle() {
    setMode(resolved() === 'dark' ? 'light' : 'dark');
  }

  function onSystemChange() {
    if (mode !== 'auto') return;
    apply();
    notify();
  }

  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onSystemChange);
    else if (mq.addListener) mq.addListener(onSystemChange);
  }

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
