// @ts-check
/* ============================================================
 * 团长结账工具 · 云账单前端模块｜底座 core
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：小工具（$ / $$ / ESC / num / toast / 气泡 / busy 等）、通用自绘弹窗、
 *       各业务共用的 SB（Supabase RPC 封装）、Store（本地存储）、
 *       ST（全局状态数据）、Auth（全站登录态）。
 * 改导航登录态、toast、弹窗、RPC 封装、本地草稿存储 → 先读这里。
 * 注意：renderAuthBar / renderSaveBtn 会读写业务状态（certState 等），由上层调用。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

/* ============================================================
 * 0. 小工具
 * ============================================================ */
const $ = (id) => document.getElementById(id);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const ESC = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : 0; };

/* html2canvas 只在「复制账单截图 / 导出锦旗」时用，首屏不加载（head 里同步加载会阻塞整页解析）。
 * 路径跟着 bill-app.js 自己所在目录走：本地 assets/、线上 assets/ 都对。 */
const HTML2CANVAS_SRC = (function () {
  try {
    const self = /** @type {HTMLScriptElement | null} */ (document.currentScript);
    if (self && self.src) return new URL('html2canvas.min.js', self.src).href;
  } catch (e) {}
  return (location.pathname.indexOf('/tools/') >= 0 ? '../assets/' : 'assets/') + 'html2canvas.min.js';
})();
let html2canvasLoading = null;
function ensureHtml2Canvas() {
  if (typeof window.html2canvas === 'function') return Promise.resolve(window.html2canvas);
  if (!html2canvasLoading) {
    html2canvasLoading = new Promise(function (resolve, reject) {
      const sc = document.createElement('script');
      sc.src = HTML2CANVAS_SRC;
      sc.onload = function () {
        if (typeof window.html2canvas === 'function') resolve(window.html2canvas);
        else { html2canvasLoading = null; reject(new Error('截图组件加载失败')); }
      };
      sc.onerror = function () { html2canvasLoading = null; reject(new Error('截图组件加载失败')); };
      document.head.appendChild(sc);
    });
  }
  return html2canvasLoading;
}

/* 铭牌底图 5 张共约 140KB：等 bill-app.js 自己下载执行完再抢占式预加载。
 * 放在 HTML head 的 preload 会和关键脚本抢带宽，慢网下反而拖慢首屏；这里在脚本执行时立刻发起，
 * 赶在卡片渲染前尽量下完，又不挡脚本本身。 */
const NAMEPLATE_BG = ['np-bronze.png', 'np-silver.png', 'np-gold.png', 'np-tungsten.png', 'np-diamond.png'];
let nameplatePreloaded = false;
function preloadNameplateArt() {
  if (nameplatePreloaded) return;
  nameplatePreloaded = true;
  NAMEPLATE_BG.forEach(function (name) {
    const l = document.createElement('link');
    l.rel = 'preload';
    l.as = 'image';
    l.href = new URL(name, HTML2CANVAS_SRC).href;
    document.head.appendChild(l);
  });
}
const fmtG = (v) => { const n = num(v); return n > 0.004 ? n.toFixed(2) : '—'; };
const fmtR = (v) => { const n = num(v); return n > 0.004 ? '¥' + n.toFixed(2) : '—'; };
/* 手机端名字下面显示职业；空值 / 占位符（— / -）不显示，免得多出一行空值。 */
function visibleJob(raw) {
  const s = String(raw == null ? '' : raw).trim();
  return /^[-—–－]+$/.test(s) ? '' : s;
}
/* 手机端合并金额：和编辑页一层共用 .bm-money 样式，明确写出「金币 / 人民币」 */
function mobileMoneyHtml(goldVal, rmbVal) {
  const parts = [];
  const gv = num(goldVal), rv = num(rmbVal);
  if (gv > 0.004) {
    parts.push('<span class="bm-money"><span class="bm-money-k">金币</span>' +
      '<span class="bm-money-v">' + fmtG(gv) + '万</span></span>');
  }
  if (rv > 0.004) {
    parts.push('<span class="bm-money"><span class="bm-money-k">人民币</span>' +
      '<span class="bm-money-v">¥' + rv.toFixed(2) + '</span></span>');
  }
  return parts.length ? parts.join('<span class="bm-money-sep" aria-hidden="true">/</span>') : '—';
}
const pad2 = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
const uuid = () => {
  if (window.crypto && crypto.randomUUID) { try { return crypto.randomUUID(); } catch (e) {} }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : ((r & 0x3) | 0x8)).toString(16);
  });
};
const shortTime = (iso) => {
  if (!iso) return '';
  /** @type {any} */
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
         ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
};

/* 账单日期只精确到「天」：周几 + 相对时间（今天 / 昨天 / 前天 / 几天前 / 几周前 / 几个月前 / 几年前）
 * 按本地日历日算，不经过 UTC，避免时区把「今天」算成「昨天」。 */
const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function parseDateOnly(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}
function weekTextOf(v) {
  const d = parseDateOnly(v);
  return d ? WEEK_CN[d.getDay()] : '';
}
function agoTextOf(v, ts) {
  const d = parseDateOnly(v);
  if (!d) return '';
  /** @type {any} */
  const now = new Date();
  /** @type {any} */
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((day0 - /** @type {any} */ (d)) / 86400000);   // > 0 过去，< 0 未来
  if (diff === 0) {
    // 账单日期就是今天时，用上传时刻把相对时间说到分钟；跨天仍按天算，避免两个时间口径打架
    /** @type {any} */
    const t = ts ? new Date(ts) : null;
    if (t && !isNaN(t) && t >= day0) {
      const mins = Math.floor((now - t) / 60000);
      if (mins < 1) return '刚刚';
      if (mins < 60) return mins + ' 分钟前';
      if (mins < 24 * 60) return Math.floor(mins / 60) + ' 小时前';
    }
    return '今天';
  }
  if (diff === 1) return '昨天';
  if (diff === 2) return '前天';
  if (diff === -1) return '明天';
  if (diff === -2) return '后天';
  const future = diff < 0;
  const n = Math.abs(diff);
  const tail = future ? '后' : '前';
  if (n < 7) return n + ' 天' + tail;
  if (n < 30) return Math.floor(n / 7) + ' 周' + tail;
  const later = future ? d : day0;
  const earlier = future ? day0 : d;
  let months = (later.getFullYear() - earlier.getFullYear()) * 12 +
               (later.getMonth() - earlier.getMonth());
  if (later.getDate() < earlier.getDate()) months -= 1;
  months = Math.max(1, months);
  if (months >= 12) return Math.floor(months / 12) + ' 年' + tail;
  return months + ' 个月' + tail;
}

/* 日期块内容：主行年月日 + 副行周几·相对时间。列表卡片和详情抬头共用，样式见 .q-bill-date-* */
function billDateMetaHtml(dateStr, updatedAt) {
  const weekText = weekTextOf(dateStr);
  const agoText = agoTextOf(dateStr, updatedAt);
  const sub = (weekText || agoText)
    ? '<span class="q-bill-date-sub">' +
        (weekText ? '<span class="q-bill-date-week">' + weekText + '</span>' : '') +
        (weekText && agoText ? '<span class="q-bill-date-sep" aria-hidden="true">·</span>' : '') +
        (agoText ? '<span class="q-bill-date-ago">' + ESC(agoText) + '</span>' : '') +
      '</span>'
    : '';
  return '<span class="q-bill-date-main">' + ESC(dateStr || '—') + '</span>' + sub;
}

let toastTimer = null;
let bmLastScrollTop = 0;   // 手机详情面板上一次滚动位置，用来判断上滑 / 下滑
function toast(msg, kind) {
  const el = $('billToast');
  if (!el) { if (kind === 'err') console.warn(msg); return; }
  el.textContent = msg;
  el.className = 'is-show' + (kind === 'err' ? ' is-err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, kind === 'err' ? 4600 : 2600);
}

/* 贴着按钮的小气泡：说明这个按钮为什么不能点（比页面底部的 toast 离操作点近） */
let anchorTipTimer = null;
let anchorTipEl = null;
function showAnchorTip(anchor, msg, kind) {
  if (!anchor) return;
  if (anchorTipEl) { anchorTipEl.remove(); anchorTipEl = null; }
  const tip = document.createElement('div');
  tip.className = 'anchor-tip' + (kind === 'err' ? ' is-err' : '');
  tip.textContent = msg;
  document.body.appendChild(tip);
  const r = anchor.getBoundingClientRect();
  const tr = tip.getBoundingClientRect();
  let left = r.left + r.width / 2 - tr.width / 2;
  left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, left));
  let top = r.bottom + 8;
  if (top + tr.height > window.innerHeight - 8) top = r.top - tr.height - 8;
  top = Math.max(8, Math.min(window.innerHeight - tr.height - 8, top));
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  anchorTipEl = tip;
  clearTimeout(anchorTipTimer);
  anchorTipTimer = setTimeout(function () {
    tip.classList.add('is-out');
    setTimeout(function () { if (anchorTipEl === tip) { tip.remove(); anchorTipEl = null; } }, 220);
  }, 3600);
}

/* 鼠标移开就提前收起气泡 */
function hideAnchorTip() {
  const tip = anchorTipEl;
  if (!tip) return;
  anchorTipEl = null;
  clearTimeout(anchorTipTimer);
  tip.classList.add('is-out');
  setTimeout(function () { tip.remove(); }, 220);
}

/* 铭牌气泡：用真实 DOM 而不是 ::after。
 * 这样文字能固定成两行（data-tip 里的换行），宽度只跟文字有关、不再被铭牌宽度挤成奇怪的换行；
 * 同时按铭牌位置把气泡夹在视口内（G6），靠左 / 靠右都不会跑出屏幕。 */
let leaderTipEl = null;
let leaderTipAnchor = null;
let leaderTipShownAt = 0;
function hideLeaderTip() {
  if (!leaderTipEl) return;
  leaderTipEl.remove();
  leaderTipEl = null;
  leaderTipAnchor = null;
}
function showLeaderTip(anchor) {
  if (!anchor) return;
  const text = anchor.getAttribute('data-tip') || '';
  if (!text) { hideLeaderTip(); return; }
  if (leaderTipAnchor === anchor && leaderTipEl) return;
  hideLeaderTip();
  const tip = document.createElement('div');
  tip.className = 'leader-tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = text;
  document.body.appendChild(tip);
  const r = anchor.getBoundingClientRect();
  const tr = tip.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth;
  const vh = window.innerHeight || document.documentElement.clientHeight;
  let left = r.left + r.width / 2 - tr.width / 2;
  left = Math.max(8, Math.min(vw - tr.width - 8, left));
  let top = r.top - tr.height - 7;
  if (top < 8) top = r.bottom + 7;
  top = Math.max(8, Math.min(vh - tr.height - 8, top));
  tip.style.left = Math.round(left) + 'px';
  tip.style.top = Math.round(top) + 'px';
  leaderTipEl = tip;
  leaderTipAnchor = anchor;
  leaderTipShownAt = Date.now();
}
function bindLeaderTips() {
  if (/** @type {any} */ (bindLeaderTips)._bound) return;
  /** @type {any} */ (bindLeaderTips)._bound = true;
  const hit = function (ev) {
    const t = ev.target;
    return t && t.closest ? t.closest('.leader-name[data-tip]') : null;
  };
  document.addEventListener('mouseover', function (ev) {
    const a = hit(ev);
    if (a) showLeaderTip(a);
  });
  document.addEventListener('mouseout', function (ev) {
    // 触屏设备不靠 mouseout 收气泡：点一下之后浏览器还会补一个合成的 mouseout，
    // 会把刚弹出的气泡立刻收掉（iPhone / 触屏模拟都会）。触屏改用点别处 / 滚动 / 再点铭牌收起。
    if (window.matchMedia && window.matchMedia('(hover: none)').matches) return;
    const a = hit(ev);
    if (!a || leaderTipAnchor !== a) return;
    const to = ev.relatedTarget;
    if (to && a.contains(to)) return;
    hideLeaderTip();
  });
  document.addEventListener('focusin', function (ev) {
    const a = hit(ev);
    if (a) showLeaderTip(a);
  });
  document.addEventListener('focusout', function (ev) {
    const a = hit(ev);
    if (a && leaderTipAnchor === a) hideLeaderTip();
  });
  // iPhone Safari 的 hover 不可靠：触屏点一下铭牌也能看 / 收起气泡
  document.addEventListener('click', function (ev) {
    const a = hit(ev);
    if (!a) { hideLeaderTip(); return; }
    if (window.matchMedia && window.matchMedia('(hover: none)').matches) {
      if (leaderTipAnchor === a && Date.now() - leaderTipShownAt > 500) hideLeaderTip();
      else showLeaderTip(a);
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') hideLeaderTip();
  });
  window.addEventListener('scroll', hideLeaderTip, true);
  window.addEventListener('resize', hideLeaderTip);
}

function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    btn.dataset.prevText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = label || '处理中…';
  } else {
    btn.disabled = false;
    if (btn.dataset.prevText) { btn.innerHTML = btn.dataset.prevText; delete btn.dataset.prevText; }
  }
}

/* ============================================================
 * 通用自绘弹窗（G6：不用 alert / confirm / prompt）
 * ============================================================ */
let uiModalEscBound = false;

function closeUiModal() {
  const m = $('uiModal');
  if (!m) return;
  m.classList.remove('is-on');
  m.setAttribute('aria-hidden', 'true');
}

function openUiModal(opts) {
  const m = $('uiModal');
  if (!m) return function () {};
  hideAnchorTip();
  opts = opts || {};

  $('uiModalTitle').textContent = opts.title || '';
  const body = $('uiModalBody');
  body.className = 'ui-modal-body' + (opts.bodyClass ? ' ' + opts.bodyClass : '');
  body.innerHTML = opts.body || '';
  if (opts.onMount) { try { opts.onMount(body); } catch (e) { console.error(e); } }

  const foot = $('uiModalFoot');
  foot.innerHTML = '';
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    closeUiModal();
    if (opts.onClose) { try { opts.onClose(); } catch (e) {} }
  };

  (opts.buttons || []).forEach(b => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = b.cls || 'btn btn-secondary';
    el.textContent = b.label;
    el.addEventListener('click', () => {
      if (b.onClick) b.onClick(close);
      else close();
    });
    foot.appendChild(el);
  });

  $('uiModalClose').onclick = close;
  m.classList.add('is-on');
  m.setAttribute('aria-hidden', 'false');

  if (!uiModalEscBound) {
    uiModalEscBound = true;
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && m.classList.contains('is-on')) closeUiModal();
    });
    m.addEventListener('click', (ev) => { if (ev.target === m) closeUiModal(); });
  }

  const first = foot.querySelector('button');
  if (first) { try { first.focus(); } catch (e) {} }
  return close;
}

/* 带返回值的弹窗：resolve 按钮的 value，点遮罩 / ✕ 返回 null */
function askUi(opts) {
  return new Promise(resolve => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    openUiModal(Object.assign({}, opts, {
      buttons: (opts.buttons || []).map(b => Object.assign({}, b, {
        onClick: (close) => { finish(b.value); close(); }
      })),
      onClose: () => finish(null)
    }));
  });
}

/* ============================================================
 * 1. 后端接口
 * ============================================================ */
/** @type {XSB.SupabaseClient} */
const SB = (function () {
  const A = /** @type {XSB.AuthBridge} */ (window.XSB_AUTH || {});
  const url = A.LB_URL || 'https://xjyovpninpfztldqoddj.supabase.co';
  const key = A.LB_KEY || 'sb_publishable_uDRHXpUMaX9Wa2WJrqefrA_cK27Qqxl';

  function headers() {
    const h = { 'apikey': key, 'Content-Type': 'application/json' };
    // 令牌过期时不要再带上：带了 Supabase 会直接 401 JWT expired，整页数据都拉不回来。
    // 过期令牌只用于续期，这里当游客请求，页面至少能正常显示。
    const alive = !A.tokenAlive || A.tokenAlive();
    const t = alive && A.token ? A.token() : '';
    if (t) h['Authorization'] = 'Bearer ' + t;
    return h;
  }

  async function rpc(name, body) {
    // 首屏预取（index.html head 里已经发出）：请求名和参数完全一致就直接用；
    // 取不到 / 对不上就去掉它，照常重新请求，不能让首屏空白或显示错数据。
    // bill_detail 的返回跟登录账号有关（是否本人 / 我的评价），登录了就不能用游客预取。
    const pre = window.__XSB_RPC_PREFETCH__;
    const signedIn = !!(window.XSB_AUTH && typeof XSB_AUTH.state === 'function' && XSB_AUTH.state() === 'on');
    if (pre && pre.name === name && !(name === 'bill_detail' && signedIn) &&
        JSON.stringify(pre.body) === JSON.stringify(body || {})) {
      window.__XSB_RPC_PREFETCH__ = null;
      try {
        const d = await pre.promise;
        if (d !== null && d !== undefined) return d;
      } catch (e) { /* 预取失败，照常请求 */ }
    }
    let res;
    try {
      res = await fetch(url + '/rest/v1/rpc/' + name, {
        method: 'POST', headers: headers(), body: JSON.stringify(body || {})
      });
    } catch (e) {
      const err = /** @type {XSB.RpcError} */ (new Error('网络连不上，检查一下网络或稍后再试'));
      err.offline = true;
      throw err;
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error_description || data.hint)) || ('请求失败（HTTP ' + res.status + '）');
      const err = /** @type {XSB.RpcError} */ (new Error(msg));
      err.status = res.status;
      err.detail = data;
      throw err;
    }
    return data;
  }

  async function auth(path, body) {
    const res = await fetch(url + path, {
      method: 'POST',
      headers: { 'apikey': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const msg = (data && (data.msg || data.error_description || data.message)) || ('HTTP ' + res.status);
      throw new Error(msg);
    }
    return data;
  }

  return { rpc, auth, headers, url, key };
})();

/* ============================================================
 * 2. 本地存储（IndexedDB，存不进去就退回 localStorage）
 * ============================================================ */
const Store = (function () {
  const DB_NAME = 'xsb_bill_db';
  const DB_VER = 1;
  let dbp = null;
  let broken = false;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no indexedDB'));
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('bills')) db.createObjectStore('bills', { keyPath: 'localId' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb open fail'));
    });
    dbp.catch(() => { broken = true; });
    return dbp;
  }
  function os(store, mode) {
    return open().then(db => db.transaction(store, mode).objectStore(store));
  }
  function wrap(req) {
    return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  }

  // localStorage 兜底（万一浏览器禁用 IndexedDB）
  const LSK = 'xsb_bill_fallback_';
  function lsPut(rec) { try { localStorage.setItem(LSK + rec.localId, JSON.stringify(rec)); } catch (e) {} }
  function lsGet(id) { try { const t = localStorage.getItem(LSK + id); return t ? JSON.parse(t) : null; } catch (e) { return null; } }

  return {
    put(rec) {
      lsPut(rec);
      if (broken) return Promise.resolve(rec);
      return os('bills', 'readwrite').then(st => wrap(st.put(rec))).then(() => rec, () => rec);
    },
    get(id) {
      if (broken) return Promise.resolve(lsGet(id));
      return os('bills', 'readonly').then(st => wrap(st.get(id))).then(r => r || lsGet(id), () => lsGet(id));
    },
    all() {
      if (broken) {
        const out = [];
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.indexOf(LSK) === 0) { try { out.push(JSON.parse(localStorage.getItem(k))); } catch (e) {} }
          }
        } catch (e) {}
        return Promise.resolve(out);
      }
      return os('bills', 'readonly').then(st => wrap(st.getAll())).then(r => r || [], () => []);
    },
    del(id) {
      try { localStorage.removeItem(LSK + id); } catch (e) {}
      if (broken) return Promise.resolve();
      return os('bills', 'readwrite').then(st => wrap(st.delete(id))).catch(() => {});
    },
    metaGet(k) {
      if (broken) { try { return Promise.resolve(JSON.parse(localStorage.getItem('xsb_meta_' + k) || 'null')); } catch (e) { return Promise.resolve(null); } }
      return os('meta', 'readonly').then(st => wrap(st.get(k))).catch(() => null);
    },
    metaPut(k, v) {
      try { localStorage.setItem('xsb_meta_' + k, JSON.stringify(v)); } catch (e) {}
      if (broken) return Promise.resolve(v);
      return os('meta', 'readwrite').then(st => wrap(st.put(v, k))).catch(() => v);
    }
  };
})();

/* ============================================================
 * 3. 全局状态
 * ============================================================ */
/** @type {XSB.AppState} */
const ST = {
  localId: null,        // 当前编辑账单的 id（= public_id）
  cloudId: null,        // 已上传才有
  uploadedAt: null,
  ownerName: '',
  dirty: false,        // 有改动还没存到本地
  cloudDirty: false,   // 本地内容和云端不一致（改过但没上传）
  access: {},           // { billId: { code, team } } —— 手上有哪些队的码
  query: { src: 'cloud', view: 'bill', page: 1, total: 0, loading: false },
  sessCode: null,       // 本次会话用分享码打开的那支队（关掉详情就清空）
  local: { list: [], versions: {} },   // 本地文件夹读出来的账单
  leaderCards: {},       // owner_uid -> 团长统计（铭牌/星级），本次会话缓存
  bill: null            // 当前打开的详情
};

const ACCESS_KEY = 'xsb_bill_access_v1';
function loadAccess() { try { ST.access = JSON.parse(localStorage.getItem(ACCESS_KEY) || '{}') || {}; } catch (e) { ST.access = {}; } }
function saveAccess() { try { localStorage.setItem(ACCESS_KEY, JSON.stringify(ST.access)); } catch (e) {} }
loadAccess();

/* 队长模式：记住我粘过哪些队的分享码 —— 「查看我的队伍」就是它。
 * 满 7 天的记录不删，只是灰掉：还能看见，但点了会提示「不支持结账」。 */
const MYTEAMS_KEY = 'xsb_bill_myteams_v1';
const MYTEAMS_DAYS = 7;

function loadMyTeams() {
  let o = {};
  try { o = JSON.parse(localStorage.getItem(MYTEAMS_KEY) || '{}') || {}; } catch (e) { o = {}; }
  return o;
}

function myTeamExpired(t) {
  const at = t && (t.codeAt || t.at) ? new Date(t.codeAt || t.at).getTime() : 0;
  return !at || (Date.now() - at > MYTEAMS_DAYS * 864e5);
}

function saveMyTeams(o) {
  try { localStorage.setItem(MYTEAMS_KEY, JSON.stringify(o || {})); } catch (e) {}
}

/* 用分享码打开账单时记一笔，下次不用再去翻聊天记录 */
function rememberMyTeam(d, team, code, codeAt) {
  if (!d || !d.id || !code) return;
  const o = loadMyTeams();
  o[d.id + ':' + (Number(team) || 1)] = {
    id: d.id,
    team: Number(team) || 1,
    code: String(code).toUpperCase(),
    // at = 我粘的时间；codeAt = 团长生成这个码的时间（过期按它算，服务器也按它拦）
    at: new Date().toISOString(),
    codeAt: codeAt || '',
    date: d.bill_date || '',
    raid: d.raid_type || '',
    name: d.bill_name || '',
    owner: d.owner_name || ''
  };
  saveMyTeams(o);
}

/* ============================================================
 * 4. 登录状态
 * ============================================================ */
/** @type {XSB.AuthApi} */
const Auth = {
  isOn() { return !!(window.XSB_AUTH && XSB_AUTH.state() === 'on'); },
  email() { return (window.XSB_AUTH && XSB_AUTH.email()) || ''; },
  uid() { return (window.XSB_AUTH && XSB_AUTH.uid()) || ''; },
  refresh() { try { return XSB_AUTH.refresh(); } catch (e) { return Promise.resolve(false); } }
};

let myNick = '';
let myNickFor = '';
let myNickLoading = false;

async function loadMyNick(force) {
  const uid = Auth.uid();
  if (!uid) { myNick = ''; myNickFor = ''; return ''; }
  if (!force && myNickFor === uid) return myNick;
  if (myNickLoading) return myNick;
  // 先把 uid 记成「已查过」：没有 profile 或请求失败时也不反复自动重试，
  // 否则 renderAuthBar 的 .then 会再次调进来，页面会卡死（2026-12-16 踩过）
  if (myNickFor !== uid) myNick = '';
  myNickFor = uid;
  myNickLoading = true;
  try {
    const rows = await SB.rpc('my_profile', {});
    // 请求期间换了账号：丢弃旧结果，别把上一个账号的昵称显示给现在这个账号
    if (Auth.uid() !== uid) return myNick;
    const row = (Array.isArray(rows) && rows.length) ? rows[0] : null;
    myNick = (row && row.nickname) ? String(row.nickname) : '';
  } catch (e) {
    console.warn('[my_profile]', e);
    if (Auth.uid() === uid) myNick = '';
  } finally {
    myNickLoading = false;
  }
  return myNick;
}

function renderAuthBar() {
  const dot = $('authDot'), text = $('authText');
  const inBtn = $('authOpenBtn'), outBtn = $('authOutBtn');
  if (!dot || !text) return;
  const st = window.XSB_AUTH ? XSB_AUTH.state() : 'off';
  if (st === 'on') {
    dot.className = 'auth-dot is-on';
    const who = (myNickFor === Auth.uid() ? myNick : '') || '—';
    const certified = !!(certState && certState.is_certified);
    text.innerHTML = '<span class="auth-line"><span>已登录</span>' + certTag(certified) +
      '<b>' + ESC(who) + '</b>' +
      '<span class="auth-hint">· 可以上传账单、生成队长分享码</span></span>';
    if (myNickFor !== Auth.uid() && !myNickLoading) loadMyNick().then(() => { if (Auth.isOn()) renderAuthBar(); });
    if (inBtn) inBtn.style.display = 'none';
    if (outBtn) outBtn.style.display = '';
  } else if (st === 'expired') {
    dot.className = 'auth-dot is-off';
    text.innerHTML = '登录已过期<span class="auth-hint">，重新登录后才能上传</span>';
    if (inBtn) { inBtn.style.display = ''; inBtn.textContent = '重新登录'; }
    if (outBtn) outBtn.style.display = '';
  } else {
    dot.className = 'auth-dot is-off';
    text.innerHTML = '游客模式<span class="auth-hint"> · 编辑的内容只存在这台设备上</span>';
    if (inBtn) { inBtn.style.display = ''; inBtn.textContent = '登录 / 注册'; }
    if (outBtn) outBtn.style.display = 'none';
  }
  renderSaveBtn();
}

function renderSaveBtn() {
  const btn = $('saveAndUploadBtn');
  if (!btn) return;
  btn.classList.remove('is-primary', 'is-offline', 'is-dirty', 'is-synced');
  btn.removeAttribute('title');
  const icon = (name, color) => '<span data-icon="' + name + '" data-color="' + color + '"></span>';

  if (!Auth.isOn()) {
    btn.classList.add('is-offline');
    btn.innerHTML = icon('cloudUp', '#6c5ce7') + '上传云端';
    btn.title = '登录之后才能上传给队友查。没登录时内容会自动存在这台电脑上';
  } else if (!ST.cloudId) {
    btn.classList.add('is-primary');
    btn.innerHTML = icon('cloudUp', '#ffffff') + '保存并上传';
    btn.title = '本地存一份，同时上传到云端，队友立刻能查到';
  } else if (ST.cloudDirty) {
    // 传过云端，但之后又改了 —— 这时必须点一下才会同步，不会自动传
    btn.classList.add('is-dirty');
    btn.innerHTML = icon('cloudUp', '#ffffff') + '上传改动';
    btn.title = '云端还是上一版。点一下把这次改动覆盖上去';
  } else {
    btn.classList.add('is-synced');
    btn.innerHTML = icon('check', '#16a34a') + '云端已是最新';
    btn.title = '本地和云端一致，不需要再点。改了东西才会变回「上传改动」';
  }
  if (window.hydrateIcons) hydrateIcons(btn);
}
