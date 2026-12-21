/* ============================================================
 * 团长结账工具 · 云账单前端模块
 * ------------------------------------------------------------
 * 职责：
 *   1. 编辑页：本地优先（IndexedDB 自动保存）+ 「保存并上传」
 *   2. 查询页：账单列表 / 明细行，公开可查（不用登录）
 *   3. 详情页：完整分配表 + 打勾（团长全队 / 队长凭码本队）
 *   4. 登录注册：复用全站账号（XSB_AUTH）
 *
 * 与 index.html 的关系：
 *   本文件是一个 IIFE，运行在页面最末尾。它能读到 index.html
 *   顶层声明的变量（currentGeneralResult / payMode / itemsCache …），
 *   但自己不外泄任何全局名字，避免冲突。
 * ============================================================ */
(function () {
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
    const self = document.currentScript;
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
  const now = new Date();
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((day0 - d) / 86400000);   // > 0 过去，< 0 未来
  if (diff === 0) {
    // 账单日期就是今天时，用上传时刻把相对时间说到分钟；跨天仍按天算，避免两个时间口径打架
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
  if (bindLeaderTips._bound) return;
  bindLeaderTips._bound = true;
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
 * ⑨ Bug 反馈
 * ============================================================ */
const BUG_FEEDBACK_URL = 'https://kook.vip/n3bxNF';

function openBugReport() {
  openUiModal({
    title: 'Bug 反馈',
    body:
      '<p>遇到问题可以去 KOOK 频道反馈。说清楚这几项，方便定位：</p>' +
      '<p class="ui-note">哪张账单（日期 / 远征类型 / 账单名称）、点了什么、期望看到什么、实际看到什么；有截图更好。</p>' +
      '<p class="ui-link-row"><code id="kookUrl">' + ESC(BUG_FEEDBACK_URL) + '</code>' +
      '<button type="button" class="auth-mini" id="copyKookUrl">复制链接</button></p>',
    onMount: (body) => {
      const btn = body.querySelector('#copyKookUrl');
      if (!btn) return;
      btn.addEventListener('click', () => {
        copyText(BUG_FEEDBACK_URL).then(() => {
          btn.textContent = '已复制 ✓';
          setTimeout(() => { btn.textContent = '复制链接'; }, 1600);
        }).catch(() => toast('复制失败，手动选中链接复制', 'err'));
      });
    },
    buttons: [
      { label: '打开 KOOK 频道', cls: 'btn', onClick: () => window.open(BUG_FEEDBACK_URL, '_blank', 'noopener') },
      { label: '关闭', cls: 'btn btn-secondary' }
    ]
  });
}

/* ============================================================
 * 更新日志：从 2026-12-11 这一版开始记录
 * 每条按「Bug 修复 / 新功能 / 优化体验」分区，渲染时自动分组
 * 新的一版加在数组最前面（弹窗从最上面往下排），版本号和发布 commit 说明一致
 * ============================================================ */
const CHANGELOG = [
  {
    version: 'v0.6.54-1d',
    date: '2026-12-22',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '「后端资源监控」出站流量新增粗估：官方 Egress 接口仍不可用时，用官方请求次数 × 约 1.2 KB/次显示粗估总量和趋势，图中虚线叠加同期官方请求次数（右轴，次）作参考；按 2026-12-21 官方账期 Egress 0.073 GB 校准，卡片和弹窗明确标注「粗估（非官方）」及误差警告，不能用于限额或账单判断。',
          '官方请求数历史会随监控页打开/刷新补充（同一页面最多每 5 分钟写一次）；趋势初有 2026-12-14 起 8 天，之后随日期逐步补齐。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.53-1d',
    date: '2026-12-21',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '「后端资源监控」的数据库存储、文件存储、月活用户趋势：官方组织用量接口不可用时，自动改看本站每天 UTC 00:05 记录的自记录快照，并在趋势弹窗标明来源、起始日期和非官方账单口径；官方接口可用时仍显示官方用量。',
          '自记录每天只写一条，不走公网、不消耗出站流量或项目 API 请求数；出站流量没有自记录数据，官方接口暂不可用时仍明确显示无法统计。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.52-1d',
    date: '2026-12-21',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '「后端资源监控」改为线上版：管理员在账号设置页点击后直接打开线上监控，不再需要运行本机 Node 服务；数据库、文件、月活、运行状态和接口请求数仍可查看。',
          '管理 API Token 改存 Supabase Vault，监控数据通过仅管理员可用的 RPC 返回；出站流量和最近 30 天趋势仍等待 Supabase 的 Alpha 用量接口开放。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.51-1d',
    date: '2026-12-21',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '账号设置页新增「管理员工具」区（仅管理员可见）：点击后新标签打开本机的「后端资源监控」（需先在电脑上运行监控服务，并验证管理员登录态）。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.50-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端页面标题行的「更新日志」「Bug 反馈」「设置团长信息」三个按钮改为右对齐，和电脑端一致。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.49-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '管理员的「管理认证团长」入口移到「设置团长信息」窗口里；有人申请认证时，页面上的「设置团长信息」和窗口里的「管理认证团长」都会显示小红点。',
          '「取消认证」改成强确认：点下后先看到红色警示说明影响，确认按钮要等 3 秒倒计时结束才能点，解锁后 15 秒不点会自动收起，中途可以取消。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.48-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复账单编辑页和详情页给金额打勾后，状态标签没有立刻从「可领」变成「已领」的问题：现在单勾、取消勾选和两项金额分开勾都会立即刷新（部分已领 / 已领）。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.47-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复账单详情页「复制截图」里已领勾选框看不出勾选状态的问题：已勾是实底加白勾，未勾是空框，没有权限时是灰底白勾，浅色和深色都分得清，勾也居中了。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单详情抬头里团长铭牌那一行的上下间距调整为一致：标题、团长名和上传时间不再一边贴一边空。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.46-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端账单详情页的分配表和固定工资名单，点击姓名时不再重复弹出「职业」气泡；职业仍显示在名字下方，金额上的「权重」气泡保留。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.45-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复 iPhone 上锦旗竖排文字横向偏移的问题：竖排文字改成逐字排列，不再依赖 Safari 的竖排布局计算；竖排中心仍和保存的坐标一致。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端账单编辑页一层人员列表和账单详情页的分配表、固定工资人员列表，名字下方显示职业；职业为空、— 或 - 时不显示。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.44-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端「一人付所有 / 团长付队长」滑块右侧的支付方式说明浮窗超出屏幕的问题：现在会按屏幕边缘回弹，靠近底部放不下时自动向上翻；同类税费说明浮窗也共用这套定位。',
          '修复批量导入、调整队伍等粘贴类弹窗在顶部导航栏出现时被盖住、顶部内容点不到的问题：弹窗层级提高到导航栏之上。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '批量导入名单的说明和示例改为常驻显示，标题旁的圆圈说明按钮已删除；示例由原来的长图改成表格：「职业 + 角色名」两列，「只导入角色名」只显示游戏角色名一列。',
          '批量导入名单的粘贴框打开时为空，不预填示例；空态占位随模式显示「从表格复制两列后粘贴到这里」或「从表格复制名字后粘贴到这里」。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.43-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端「团长付队长」模式下，账单分配表和「确认已给」窗口里队长金额显示成队长个人份额的问题：现在按整队税前总额显示；队长个人份额为 0 时也会显示队总额并可以打勾。',
          '修复手机端调整队伍窗口里，在分界线上上下滑动会误移动分界线的问题：现在普通上下滑动只滚动列表，长按约 0.35 秒后才进入拖动。',
          '修复长按队伍分界线时触发选中文字的问题：长按分界线不会再选中文本，也不会弹出系统菜单。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端人员行重新排版：姓名行右上角显示「找团长 / 找队长」「可领 / 待售」；金币、人民币各占一行，各自带打勾。编辑页两行金额时点打勾先打开二层窗口再操作，只有一行金额时仍直接打勾；账单分配表仍先打开原有的「确认已给」窗口，固定工资人员同步。',
          '手机端调整队伍窗口的分界线上新增「长按拖动」文字提醒，顶部说明同步改成提示先长按；桌面端仍按下即可拖动。',
          '手机端编辑页底部操作栏的「查询页」恢复成完整文案「在查询页打开」，仍和修改目录、另存、上传状态保持一行显示。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.42-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          'PC 端日期选择器改成自绘日历：选中日期后要点「确定」才写回，点「取消」、点空白或按 Esc 不改原值；查询页「从 / 到」日期保留「清除」。',
          'PC 端日期选择器支持翻年 / 翻月、「今天」和键盘方向键选日；安卓、iPhone、iPad 继续使用系统原生日期选择器，效果不变。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.41-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端调整队伍窗口的分界线拖不动、拖动中被列表滚动打断、拖到名单底部后无法落位的问题：现在整条分界线都能按住拖动，拖到列表底部会自动继续滚动，松手后保留当前滚动位置。',
          '修复手机端物品批量设置里「可领 / 待售」「均分 / 奶补」两个滑块选中后外框线被选中背景盖住、看起来断开的问题；现在整圈胶囊轮廓线连续。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端调整队伍窗口改为全屏卡片布局：姓名和职业横着排，团长、队长、删除按钮重新排开，不再把名字挤成竖排；说明文字收短，桌面端仍用表格。',
          '手机端账单编辑页底部操作栏压成一行：查询页 / 修改目录 / 另存 / 云端最新状态并排显示；底栏高度降到约 53px，编辑页底部留白同步收短。为了塞进一行，「在查询页打开」「选择保存文件夹」在手机上分别显示为「查询页」「另存」，完整文案保留在 title / aria-label。',
          '物品、通用人员、固定工资、家务人员四类二层编辑窗口底部新增小字「点击右上角按钮返回列表视图」。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.40-1d',
    date: '2026-12-20',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '手机端账单编辑页改成两层：一层查看物品和人员摘要，点任意非勾选区域或右侧箭头打开二层全屏编辑；物品、通用人员、固定工资和家务人员都支持，二层可左右滑动切换卡片，顶部显示当前序号。',
          '手机端物品顶部新增批量设置栏，可以一次修改全部物品的状态、类型、交易税、家族税和单价计税。',
          '手机端添加物品或人员后直接打开刚新增那张卡片的二层；二层删除需要连续按两次，第二下才真的删除，删除后旧卡片滑走并定位到下一张（最后一张回到上一张）。',
          '编辑页团长公告新增「选择模板」面板，可以直接选模板或进入模板管理。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '手机端人员一层重新排版：姓名、团长、队长独占一行，找谁 / 状态标签和金额、打勾框放到下一行；姓名不再被右侧金额挤换行，金币 / 人民币两个「已领」勾选仍各自独立保留。',
          '手机端编辑页一层和账单查询页的金额统一成「金币 …万 / 人民币 ¥…」，只显示实际存在的币种；分配表表头只显示本单存在的币种，分配表、固定工资和各队小计共用这套金额格式。',
          '手机端人员二层的金币 / 人民币仍保持两个独立金额块，各自带一个「已领」勾选，数值分别显示「金币 …万」「人民币 ¥…」。',
          '手机端编辑页操作按钮统一为 SVG 图标 + 短文案；「在查询页打开」移到页面底部操作栏，有未上传改动时先弹出确认窗口；编辑页移除「截图并复制」。',
          '手机端两层编辑界面已适配深色模式和 320px 窄屏，不出现横向溢出。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复深色模式下手机端人员列表顶部和底部多出一圈内层背景的问题：去掉编辑页人员列表内层表格的底色、边框和圆角，保留外层圆角框。',
          '修复手机端编辑页二层数值输入框在输入时仍显示「—」横线占位的问题：聚焦时隐藏占位，失焦且为空时恢复显示。',
          '修复手机端批量设置栏「可领 / 待售」「均分 / 奶补」选中段上下露出外框底色的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.39-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端深色模式账单详情里最后一张卡片底部多出横线的问题：物品、人员分配表、各队小计和固定工资都只保留卡片之间的分隔线；桌面深色和浅色模式不变。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.38-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复手机端深色模式账单详情里名字和金额下方多出横线的问题：现在分配表、各队小计和固定工资只保留行与行之间的分隔线；桌面深色和浅色模式不变。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.37-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复账单查询页第一次打开时看不到骨架屏的问题：现在打开页面后如果列表还没出来，会先显示骨架屏，数据回来再替换；刷新、筛选、翻页仍然只在请求超过 200ms 时显示。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.36-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '查询账单和打开账单详情时，加载过程中改为显示和真实内容同形的骨架屏：云端 / 本地账单列表、按角色名查明细、账单详情和评价区都覆盖；请求很快时不会闪一下，数据回来后自动替换。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.35-1d',
    date: '2026-12-19',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复深色模式下金属铭牌投影几乎看不见、质感发平的问题：现在改成接触阴影 + 环境阴影两层，查询列表、悬停态、铭牌进度弹窗和下一级铭牌都一起生效；牌面文字高光和扫光也恢复成金属本色。浅色模式保持原样。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.34-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复夜间模式在手动切换过一次后，手机系统再切换深色 / 浅色时网页不再跟着变的问题；现在系统主题一变，网页会立即跟随并回到自动模式。系统主题没变时，手动切换仍会在刷新和换页后保留。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.33-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '全站新增夜间模式：默认跟随系统，导航栏登录按钮左侧可以切换浅色 / 夜间，手动选择后会记住。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复入会申请面试的背景渐变出现横向断层的问题；现在浅色和深色下背景都是连续的。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '夜间模式下调整了账单查询列表的三种状态色、分段切换控件、查找角色名输入框和数字格式化页的模式切换，边框与选中态都能一眼分辨。',
          '夜间模式下账单详情页的隔行底色更轻，队长 / 团长行更明显；编辑页物品滑块和粘贴物品、编辑模板、批量导入、调整队伍、设置团长窗口都已适配深色。',
          '入会申请面试的题目选项在夜间模式下默认改为中性深灰，只有当前选中的一项显示绿色。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.32-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复 iPhone Safari 上锦旗竖排文字被挤到右边、坐标和电脑上不一样的问题；现在竖排文字的中心和保存位置一致，不会再压到旁边的表情。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.31-1d',
    date: '2026-12-18',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '手机上点团长铭牌弹出的气泡不再跟铭牌一样窄、被挤成很多行；现在和电脑端一样显示两行，气泡还会自动留在屏幕内。',
          '修复锦旗上的文字在 iPhone Safari 上排版和自己电脑上不一样：手机缺少楷体时会用自带楷体兜底，导出锦旗图片也会等字体加载完。'
        ]
      },
      {
        type: 'feature', title: '新功能',
        items: [
          '账单查询的过滤条件新增「只看我关注的」（登录后可用）；勾选后只显示你关注的账单。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '电脑端团长铭牌的气泡改成两行显示：第一行是铭牌和威望值，第二行是已结清账单和带团人次。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.30-1d',
    date: '2026-12-17',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '页面打开更快：账单列表先显示，团长铭牌 / 星级随后补上；从分享链接打开账单时直接进详情（不再先拉查询列表）；截图组件改成用到时才加载，不再拖慢首屏。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.29-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '认证团长铭牌改成按威望值升级：每张已结清账单基础 5 分 + 每名成员 1 分；升级时的下一级条件、进度条、铭牌气泡都会显示威望值。',
          '升级进度会按你近期平均每团人数，折算成「约还差几张账单」；申请认证团长的窗口也补上了威望值说明。',
          '设置团长信息里新增「查看铭牌进度」：点开能看到当前铭牌、威望值、下一级条件和进度，还会按你近期平均团人数折算大约还差几张账单。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '已有的铭牌等级只升不降：按新规则重算更低的等级会保留，继续攒威望值到下一档照常升级。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.28-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复账号没有昵称资料（或昵称读取失败）时，登录后页面一直反复加载昵称、卡住不动的问题。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.27-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '账单好评率要至少 5 个人评价过才显示；不足 5 人时，详情页只显示「N 人评价」，不再显示好评率。'
        ]
      },
      {
        type: 'feature', title: '新功能',
        items: [
          '账单结清满 3 天后，没评过的人自动补好评（已评价过的保留）；补的数量按名单剩余人数算，快速好评 / 差评也算已评。',
          '「查看全部评价」里写明「3 天未评价自动好评」和结清后第 3 天的时间。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '团长星级改成按「有效账单」算：5 人以上评价过才算有效账单，至少 5 张有效账单才点亮；星级气泡显示有效账单数和总体好评率。',
          '账单结清满 7 天后，不能再补评价或修改已有评价。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.26-1d',
    date: '2026-12-16',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '认证团长的铭牌升级时，会收到一封「团长铭牌升级」站内信息；点开后是升级庆贺界面：礼花、当前铭牌大图、下一级铭牌和升级条件，还能看到离下一级还差几张账单。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.25-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '账单详情页在「下次结账时间段」上面新增「团长公告」：团长可以写本张账单的公告，编辑窗里能保存多段公告模板、设置或取消默认模板；默认模板在下次新建账单时自动填入。',
          '设置团长信息里新增「编辑账单公告模板」入口；编辑页新增团长公告框和模板选项。',
          '账号页新增「团长结账工具」信息：认证状态、联系方式、账单已结清 / 未结清 / 待售统计和下次结账时间段。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.24-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '修复结账工具所有按钮无反应、云端账单加载不出来、登录后仍显示游客的问题。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '注册表单改版：邮箱下面直接填验证码，点「发送验证码」后按钮显示 60 秒倒计时；验证码、昵称、密码填好直接点注册，不再弹单独的验证码窗口（账号页、导航登录浮窗、结账工具登录弹层、贡品页四个入口同步）。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.23-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '登录、注册、找回密码和重新发送验证码都增加了人机验证（Cloudflare Turnstile）；提交后先完成一次验证，再继续原来的操作。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.22-1d',
    date: '2026-12-15',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '注册改成邮箱验证码：不再输两遍邮箱，提交后往邮箱发验证码，填码完成注册；验证码可以重新发送，没验证完的账号登录时会自动弹出验证码窗口。',
          '账号页支持「忘记密码？」：输入注册邮箱，收邮件后点链接会自动弹出重设密码窗口，改完立刻生效；刀哥手工发的找回链接继续保留作兜底。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.21-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '「下一波结账」升级成「下次结账时间段」：可以设置开始时间、持续时间和地点；详情里会显示未开始 / 团长正在结账 / 已结束和剩余时间，设置后会通知关注你的人，也可以取消，名下所有账单的详情同步显示。',
          '设置团长信息和账单详情共用同一个设置窗口，认证团长从两处都可以设置、修改或取消下次结账时间段。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单详情抬头和操作栏重排：编辑、历史版本、删除放在左边，复制截图、复制链接放在右边；编辑排在历史版本前面，抬头里不再塞按钮。',
          '「下次结账时间段」做成真正的标题卡片：图标与标题对齐、标题字号加大，下面依次是时间地点、状态和剩余时间；没设置时显示「未安排」。',
          '持续时间不再只有固定几档，改成小时和分钟两个原生选择器，5 分钟到 12 小时可以自由选；iPhone 上会调系统滚轮选择。',
          '游客也能看到灰色的「关注结账」按钮，点一下会提示登录后才能关注；关注、复制截图 / 链接、保存或取消时间段等提示都改成贴着按钮的小气泡。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.20-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '账号支持忘记密码找回：刀哥发一条一次性链接，打开账号页自动弹出「重设密码」窗口，直接设置新密码（至少 10 位，含大写字母、数字和符号）。链接默认 24 小时内有效，用一次就作废；改好后各设备上的旧登录也会失效。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.19-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '分配表里已经打过勾的金额，状态标签从「可领」改成「已领」；已领用灰色，两项金额只勾了一项时显示「部分已领」并用灰绿渐变，电脑和手机一致。',
          '手机账单详情的物品区域加了浅蓝灰底色，底色铺满整个圆角外框，和白色页面区分开；卡片排版和上一版保持一致。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '手机账单详情顶部的好评率被挤成一个字一行竖排，已修复，现在和其余信息一样横向排列。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.18-1d',
    date: '2026-12-14',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单查询页「查找角色名」右边加了清空按钮，点一下清掉并恢复全部账单（电脑和手机都有）。',
          '手机打开账单详情：顶部信息重新排过，日期和图标按钮同一行、标题独占一行；关闭按钮改成红色 SVG 图标，往下翻时收起、往上翻才出现，不挡内容。',
          '手机横屏（宽度超过 620）还是桌面的信息排版，但面板同样整体滚动，顶部抬头会跟着划走，不再固定挡住画面。',
          '手机物品表改成卡片，每件物品的金币、人民币、税额、状态、类型、交易税、单价计税都自带小标题，不用左右滑也能看全。',
          '手机分配表去掉职业和权重两列：点角色名看职业、点金额看权重；金币和人民币合成一格，缺哪项就只显示另一项；「找团长 / 找队长」「可领 / 待售」照旧显示。',
          '手机分配表的勾合并到最右：只有一项时直接点，两项都有时先弹确认单再勾，避免一次误点两项。',
          '手机固定工资表同样精简：名字 + 金额 / 勾 + 备注，职业点名字看。',
          '手机各队小计：队号只留数字，分享码变「图标 + 码」，队总额和人民币合并成一格。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '手机分配表每队第一行上方多出一条横线（桌面的队伍分组线串到了移动端），已去掉。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.17-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单详情点「复制链接」，复制出来的文字会带上账单名称（如「【2026-12-13 扎昆 · 周五晚场】」），在群里一眼能看出是哪张账单。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.16-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'feature', title: '新功能',
        items: [
          '认证码链接打开后直接弹出「兑换认证码」窗口，不用再自己找按钮；没登录会先提示登录，登录后自动回到兑换窗口。',
          '队长分享码链接打开后直接弹出「粘贴分享码」窗口，光标已经停在输入框，粘完整段话点「打开」就能打开账单给本队队友打勾。'
        ]
      },
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '认证码那段话不再写「点页面右上角的『兑换认证码』按钮」——那个位置平时显示的是「申请认证团长」，描述和界面对不上。',
          '队长分享码那段话不再写「页面左下角」——「粘贴队长分享码」按钮早已挪到查询页中部的队长功能区。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.15-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '刷新页面时账单列表偶尔显示「JWT expired」：登录令牌过期后首屏请求还带着旧令牌。现在会先静默续期，续不上就按游客正常加载，不再整页报错。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.14-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '团长铭牌底图改成提前预加载：页面刚打开时不会再先闪一下纯色块，金属质感直接显示。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.13-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '手机上点输入框不再把整页放大（iPhone 自动缩放）。',
          '日期选择框和普通输入框高度一致，不再把排版撑乱。',
          '团长铭牌四角不再漏出底色，金属边缘的立体感保留。',
          '点团长铭牌弹出的说明气泡不会再跑出屏幕外。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单查询页顶部重新排版：云端/本地切换、队长功能区、搜索行分三行；手机上「过滤」「刷新」只留图标。',
          '账单卡片重新排版：日期、本单好评、状态一行，远征类型一行，团长一行，金币/人民币/已结和「查看账单」一行；锦旗墙可以铺满卡片宽度。',
          '手机端登录条压缩成一行，说明文字收起，退出登录换成图标。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.12-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '批量导入名单按「左边职业、右边名字」解析：不再把以「职业」开头的行当表头删掉，左边整列都算职业。',
          '职业列错填多项（如「黑骑士,龙神,职业,船长」）时，自动取第一个能识别的职业，不再整行丢失。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.11-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '批量导入名单时，以「职业」开头的数据行（如「职业,侠盗」「职业」）不再被当成表头整行删掉，会正常保留并显示；职业认不出时职业栏显示「—」。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.10-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '批量导入名单时，职业为空、角色名为空、甚至两个都空的行，导入后都保留占位，不再整行消失；空的地方显示「—」。',
          '职业认不出来时，职业栏显示「—」，不再错误地显示成「黑骑士」。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.9-1d',
    date: '2026-12-13',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '线上账单查询列表不再显示测试账单（__TEST / __E2E / __PAGE 开头的），测试区照常可见，线上用户不会再被测试数据弄糊涂。'
        ]
      },
      {
        type: 'feature', title: '新功能',
        items: [
          '手机端适配：查询页和编辑页在窄屏下重新排版，顶部标题和按钮不再挤成一团，输入框字号加大到不会触发 iPhone 自动缩放。',
          '编辑页物品表在手机上可以左右滑动查看全部列，物品 / 数量 / 金币 / 人民币四列始终可见。',
          '编辑页工资人员表在手机上改成一张张卡片，名字、职业、权重、金币、人民币和「已领」勾选一屏看完；固定工资人员同样处理。',
          '「截图并复制 / 修改目录 / 上传云端」操作栏在手机上固定在屏幕底部，滚到哪都点得到。',
          '账单详情里的分配表在手机上可以左右滑动，不再被压成竖排单字。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.8-1d',
    date: '2026-12-12',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '更新日志里每个版本改成独立的浅色块，几版日志之间一眼分得开。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.7-1d',
    date: '2026-12-12',
    groups: [
      {
        type: 'ux', title: '优化体验',
        items: [
          '账单查询列表和账单详情左上角的日期改成上下两行：年月日加大加粗，下面补「周几 · 几分钟前 / 几小时前 / 昨天 / 几天前 / 几周前 / 几个月前 / 几年前」，两行居中。'
        ]
      }
    ]
  },
  {
    version: 'v0.6.6-1d',
    date: '2026-12-11',
    groups: [
      {
        type: 'bug', title: 'Bug 修复',
        items: [
          '一人付所有模式下，账单查询页（列表、按角色名的明细、账单详情）不再显示「队长」，各队小计和分享码也不再出现。',
          '账单没加物品、金额全是「—」时，不再显示成「已结清」，也不再显示「已给」勾选框。',
          '「只看没结的」筛选在按账单查时恢复生效。'
        ]
      },
      {
        type: 'feature', title: '新功能',
        items: [
          '过滤里新增「只看我发布的账单」（需登录）。',
          '批量导入名单新增「只导入角色名」模式，导入后职业统一显示「—」。',
          '页面标题栏新增「更新日志」按钮。'
        ]
      },
      {
        type: 'ux', title: '优化体验',
        items: [
          '过滤窗重排：时间 / 账单内容 / 发布者 / 状态分组，条件做成可点选的胶囊。',
          '「添加人员」「添加固定人员」新建的人，职业默认「—」，不再预填主教 / 黑骑士。',
          '金额为空时不再显示「— 万」这种半截单位。'
        ]
      }
    ]
  }
];

function openChangelog() {
  const body = CHANGELOG.map(g =>
    '<div class="changelog-item">' +
      '<div class="changelog-date">' +
        (g.version ? '<span class="changelog-ver">' + ESC(g.version) + '</span>' : '') +
        '<span>' + ESC(g.date) + '</span>' +
      '</div>' +
      g.groups.map(grp =>
        '<div class="changelog-group changelog-' + ESC(grp.type) + '">' +
          '<div class="changelog-badge">' + ESC(grp.title) + '</div>' +
          '<ul>' + grp.items.map(it => '<li>' + ESC(it) + '</li>').join('') + '</ul>' +
        '</div>').join('') +
    '</div>').join('');
  openUiModal({
    title: '更新日志',
    body: body,
    buttons: [{ label: '知道了', cls: 'btn' }]
  });
}

/* ============================================================
 * ⑥ 站内信息：详情弹窗（账单列表复用查询页的行卡片）
 * ============================================================ */
function noticeBillCard(b) {
  const owner = b.owner_name || '';
  const lines = b.lines || [];
  const dateStr = String(b.bill_date || '').slice(0, 10);
  if (lines.length) {
    return lines.map(l => lineCardHtml(Object.assign({}, l, {
      bill_id: b.id,
      bill_date: dateStr,
      raid_type: b.raid_type,
      bill_name: b.bill_name,
      bill_status: b.status,
      owner_name: owner,
      payee: owner,
      unsettled_gold: b.unsettled_gold,
      unsettled_rmb: b.unsettled_rmb
    }))).join('');
  }
  const st = b.status === 'pending'
    ? '<span class="bst-pill bst-sell">待售</span>'
    : '<span class="bst-pill bst-claim">可领</span>';
  return '<div class="notice-bill">' +
    '<div class="notice-bill-head">' +
      '<b>' + ESC(dateStr) + '</b>' +
      '<span>' + ESC(b.raid_type || '未填远征类型') + '</span>' +
      (b.bill_name ? '<span class="q-bill-name">' + ESC(b.bill_name) + '</span>' : '') +
      st +
      '<button type="button" class="q-bill-open" style="margin-left:auto;" data-open-bill="' + ESC(b.id) + '">查看账单</button>' +
    '</div>' +
    (owner ? '<div class="ui-note">团长：' + ESC(owner) + '</div>' : '') +
  '</div>';
}

function openNotice(n) {
  if (!n) return;
  const data = n.data || {};

  // 团长铭牌升级：单独一个庆贺弹窗（礼花 + 大铭牌 + 下一级要求）
  if (n.kind === 'nameplate') {
    openNameplateUp(data);
    return;
  }

  // 锦旗通知：告诉团长谁送了什么，给一个按钮直接打开收纳柜
  if (n.kind === 'banner') {
    const giver = data.giver_name || '有人';
    const bt = data.banner_title || '锦旗';
    openUiModal({
      title: n.title || '收到一面新锦旗',
      body: '<p><b>' + ESC(giver) + '</b> 给你送了一面锦旗：' + ESC(bt) + '</p>' +
        '<p class="ui-note">已经放进你的收纳柜了。点下面按钮去收纳柜看看，可以收藏或挂到墙上。</p>' +
        '<p class="ui-note" style="margin-top:8px;">' + ESC(shortTime(n.created_at)) + '</p>',
      buttons: [
        {
          label: '打开收纳柜',
          cls: 'btn',
          onClick: function (close) {
            close();
            openWall({ ownerUid: Auth.uid(), ownerName: myNick, editable: true });
          }
        },
        { label: '关闭', cls: 'btn btn-secondary' }
      ]
    });
    return;
  }

  const bills = Array.isArray(data.bills) ? data.bills : [];
  let when = '';
  if (data.checkin_at) {
    const start = new Date(data.checkin_at);
    if (!isNaN(start)) {
      const startTxt = (start.getMonth() + 1) + '月' + start.getDate() + '日 ' +
        pad2(start.getHours()) + ':' + pad2(start.getMinutes());
      const dur = Number(data.duration_min);
      if (dur > 0) {
        const end = new Date(start.getTime() + dur * 60000);
        const sameDay = start.getFullYear() === end.getFullYear() &&
          start.getMonth() === end.getMonth() && start.getDate() === end.getDate();
        const endTxt = sameDay ? (pad2(end.getHours()) + ':' + pad2(end.getMinutes()))
          : ((end.getMonth() + 1) + '月' + end.getDate() + '日 ' + pad2(end.getHours()) + ':' + pad2(end.getMinutes()));
        when = startTxt + ' – ' + endTxt;
      } else {
        when = startTxt;
      }
    }
  }
  if (data.cancelled) {
    openUiModal({
      title: n.title || '信息',
      body: '<p><b>' + ESC(data.leader_name || '团长') + '</b> 取消了原定的下次结账时间段。</p>' +
        (when ? '<p class="ui-note" style="margin-top:6px;">原定：' + ESC(when) +
          (data.place ? ' · ' + ESC(data.place) : '') + '</p>' : '') +
        '<p class="ui-note" style="margin-top:10px;">' + ESC(shortTime(n.created_at)) + '</p>',
      buttons: [{ label: '关闭', cls: 'btn btn-secondary' }]
    });
    return;
  }
  const head = (data.leader_name || data.checkin_at || data.place)
    ? '<p><b>' + ESC(data.leader_name || '团长') + '</b> 的下次结账时间段：' +
      ESC(when || '时间未填') + (data.place ? ' · ' + ESC(data.place) : '') + '</p>'
    : '';

  const body = bills.length
    ? '<div class="ui-note" style="margin-bottom:8px;">已经可以结账的账单（' + bills.length + ' 张）：</div>' +
      bills.map(noticeBillCard).join('')
    : '<p class="ui-note">这条信息没有关联账单。</p>';

  openUiModal({
    title: n.title || '信息',
    body: head + body +
      '<p class="ui-note" style="margin-top:10px;">' + ESC(shortTime(n.created_at)) + '</p>',
    buttons: [{ label: '关闭', cls: 'btn btn-secondary' }]
  });

  $$('[data-open-bill]', $('uiModalBody')).forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.openBill;
      closeUiModal();
      openBill(id, {});
    });
  });
}

async function openNoticeById(id) {
  try {
    const d = await SB.rpc('notify_list', {});
    const row = ((d && d.rows) || []).find(r => String(r.id) === String(id));
    if (!row) return;
    try {
      await SB.rpc('notify_mark_read', { p_ids: [row.id] });
    } catch (e) { /* 标记失败也让他看 */ }
    openNotice(row);
  } catch (e) { /* 读不到就算了 */ }
}

/* ============================================================
 * 站内信息 · 团长铭牌升级庆贺（kind='nameplate'）
 * 另有一个「我的团长铭牌」进度模式（设置团长信息里查看）：同一套大铭牌 + 下一级要求与进度，不放礼花。
 * 等级只认 LEADER_LEVELS 白名单；昵称走实时 myNick（G2）；文本一律 ESC（G4）。
 * ============================================================ */
let nameplateUpState = null;

const NPUP_STAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 14.6 9l6 .9-4.3 4.2 1 6-5.3-2.8L6.7 20l1-6L3.4 9.9l6-.9L12 3.5Z"/></svg>';
const NPUP_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

function closeNameplateUp() {
  const st = nameplateUpState;
  if (!st) return;
  nameplateUpState = null;
  if (typeof st.stopConfetti === 'function') {
    try { st.stopConfetti(); } catch (e) {}
  }
  document.removeEventListener('keydown', st.onKey, true);
  if (st.mask && st.mask.parentNode) st.mask.parentNode.removeChild(st.mask);
  document.body.style.overflow = st.prevOverflow;
  if (st.prevFocus && document.contains(st.prevFocus) && typeof st.prevFocus.focus === 'function') {
    try { st.prevFocus.focus(); } catch (e) {}
  }
}

function npupNickSizeClass(nick) {
  const n = Array.from(String(nick || '')).length;
  if (n >= 10) return ' is-xlong';
  if (n >= 7) return ' is-long';
  return '';
}

/* 一枚铭牌：复用产品里现有的金属底图 + 认证盾（.leader-name / .lb-*） */
function nameplatePlaqueHtml(lv, text, extraCls, ariaLabel) {
  return '<span class="leader-name lb-' + lv.key + (extraCls ? ' ' + extraCls : '') +
    '" role="img" aria-label="' + ESC(ariaLabel || (text + ' 的' + lv.label + '团长铭牌')) + '">' +
    '<span class="lb-clip" aria-hidden="true"><span class="lb-tex"></span><span class="lb-shine"></span></span>' +
    '<svg class="lb-cert" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 20 5v6c0 5-3.4 9.2-8 11-4.6-1.8-8-6-8-11V5l8-3Z"/><path d="m8.6 11.6 2.4 2.4 4.4-4.8"/></svg>' +
    '<span class="lb-text">' + ESC(text) + '</span>' +
  '</span>';
}

function nameplateNextHtml(lv, next, info) {
  if (!next) {
    return '<div class="npup-next is-max">' +
      NPUP_STAR +
      '<div class="npup-next-title">已达最高等级</div>' +
      '<div class="npup-next-req">' + ESC(lv.label) + '铭牌是团长铭牌的最高荣誉</div>' +
    '</div>';
  }
  const points = Math.max(0, parseInt(info && info.points, 10) || 0);
  const avg = Number(info && info.avg);
  const pct = Math.max(0, Math.min(100, Math.round(points / Math.max(1, next.min) * 100)));
  const gap = Math.max(0, next.min - points);
  let approx = '';
  if (gap > 0 && isFinite(avg) && avg > 0) {
    const perBill = LEADER_BASE_POINTS + avg * LEADER_MEMBER_POINTS;
    const bills = Math.max(1, Math.ceil(gap / Math.max(1, perBill)));
    const avgTxt = (Math.round(avg * 10) / 10).toFixed(1).replace(/\.0$/, '');
    approx = '<div class="npup-next-note">按你近期平均 ' + ESC(avgTxt) + ' 人/团，约还差 <b>' +
      bills + '</b> 张账单</div>';
  }
  return '<div class="npup-next">' +
    '<div class="npup-next-plaque">' +
      '<span class="npup-next-tag">下一级铭牌</span>' +
      nameplatePlaqueHtml(next, next.label, 'npup-plaque npup-mini',
        '下一级 ' + next.label + ' 团长铭牌') +
    '</div>' +
    '<div class="npup-next-info">' +
      '<div class="npup-next-title">' + ESC(next.label) + '铭牌' +
        '<span class="npup-next-req">累计威望值 ' + next.min + ' 分解锁</span></div>' +
      '<div class="npup-progress" role="progressbar" aria-label="距离下一级铭牌的进度" ' +
        'aria-valuemin="0" aria-valuemax="' + next.min + '" ' +
        'aria-valuenow="' + Math.min(points, next.min) + '">' +
        '<span style="width:' + pct + '%"></span></div>' +
      '<div class="npup-next-foot"><span>当前威望值 <b>' + points + '</b> 分</span>' +
        (gap > 0
          ? '<span>还差 <b>' + gap + '</b> 分</span>'
          : '<span>已达到下一级要求</span>') +
      '</div>' +
      approx +
    '</div>' +
  '</div>';
}

/* 礼花：从底部左右各喷一束、再撒一波；纯 canvas，尊重“减少动态效果” */
function startNameplateConfetti(canvas) {
  if (!canvas || !canvas.getContext) return function () {};
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (reduce) return function () {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return function () {};
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = 0, h = 0;
  function resize() {
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const COLORS = ['#e3a92a', '#f2c75c', '#8b7cf0', '#22b8cf', '#f27c7c', '#4fbf8b', '#c96a9e', '#fff7e0'];
  const pieces = [];
  function burst(x, y, angle, spread, power, count) {
    for (let i = 0; i < count; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const sp = power * (0.45 + Math.random() * 0.75);
      pieces.push({
        x: x, y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        g: 0.11 + Math.random() * 0.06,
        w: 5 + Math.random() * 8,
        h: 8 + Math.random() * 10,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.28,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        shape: Math.random() < 0.28 ? 'circle' : 'rect',
        life: 0,
        max: 150 + Math.random() * 90
      });
    }
  }
  // 底部左右两束，再补一波往下的
  burst(w * 0.08, h * 1.02, -Math.PI / 2 + 0.45, 0.7, 13, 46);
  burst(w * 0.92, h * 1.02, -Math.PI / 2 - 0.45, 0.7, 13, 46);
  burst(w * 0.5, h * 0.32, -Math.PI / 2, 2.6, 6, 26);

  const started = performance.now();
  const DURATION = 3300;
  let raf = 0, alive = true, second = false;
  function frame(now) {
    if (!alive) return;
    const elapsed = now - started;
    if (!second && elapsed > 520) {
      second = true;
      burst(w * 0.18, h * 0.12, Math.PI / 2 - 0.55, 0.9, 8, 26);
      burst(w * 0.82, h * 0.12, Math.PI / 2 + 0.55, 0.9, 8, 26);
    }
    ctx.clearRect(0, 0, w, h);
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      p.life++;
      p.vy += p.g;
      p.vx *= 0.992;
      p.vy *= 0.994;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      if (p.life > p.max || p.y > h + 40) { pieces.splice(i, 1); continue; }
      const alpha = p.life > p.max - 40 ? Math.max(0, (p.max - p.life) / 40) : 1;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.ellipse(0, 0, p.w / 2, p.h / 3, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (elapsed < DURATION || pieces.length) {
      raf = requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, w, h);
      alive = false;
    }
  }
  raf = requestAnimationFrame(frame);
  return function stop() {
    alive = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
  };
}

function openNameplateUp(raw) { openNameplateModal(raw, 'upgrade'); }
function openNameplateProgress(raw) { openNameplateModal(raw, 'progress'); }

function openNameplateModal(raw, mode) {
  const progress = mode === 'progress';
  const data = (raw && typeof raw === 'object') ? raw : {};
  let points = parseInt(data.points, 10);
  let lv = LEADER_LEVELS.find(function (l) { return l.key === String(data.level || ''); });
  if (!lv) lv = leaderLevel(isFinite(points) && points >= 0 ? points : 0);
  if (!isFinite(points) || points < 0) points = lv.min;
  points = Math.min(points, 99999999);
  const lvIdx = LEADER_LEVELS.indexOf(lv);
  const next = lvIdx > 0 ? LEADER_LEVELS[lvIdx - 1] : null;
  let settled = parseInt(data.settled_bills, 10);
  if (!isFinite(settled) || settled < 0) settled = 0;
  settled = Math.min(settled, 999999);
  let people = parseInt(data.settled_man_times, 10);
  if (!isFinite(people) || people < 0) people = 0;
  people = Math.min(people, 99999999);
  let avg = Number(data.avg_members);
  if (!isFinite(avg) || avg <= 0) avg = settled > 0 ? people / settled : 0;
  const facts = (settled || people)
    ? '<div class="npup-hero-facts">已结清 <b>' + settled + '</b> 张账单 · 带团 <b>' + people + '</b> 人次</div>'
    : '';

  if (nameplateUpState) closeNameplateUp();

  const nick = myNick || '认证团长';
  const prevFocus = document.activeElement;
  const prevOverflow = document.body.style.overflow;

  const mask = document.createElement('div');
  mask.className = 'npup-mask';
  mask.id = 'nameplateUpModal';
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.setAttribute('aria-labelledby', 'npupTitle');
  mask.innerHTML =
    (progress ? '' : '<canvas class="npup-confetti" aria-hidden="true"></canvas>') +
    '<div class="npup-card">' +
      '<button type="button" class="npup-x" aria-label="关闭" title="关闭">' + NPUP_CLOSE + '</button>' +
      '<div class="npup-top">' +
        '<span class="npup-kicker">' + NPUP_STAR + (progress ? '铭牌进度' : '铭牌升级') + '</span>' +
        '<h2 class="npup-title" id="npupTitle">' + (progress ? '我的团长铭牌' : '恭喜获得全新团长铭牌') + '</h2>' +
        '<p class="npup-sub">' + (progress
          ? '当前为 <b>「' + ESC(lv.label) + '」</b> 铭牌'
          : '你的团长铭牌升级为 <b>「' + ESC(lv.label) + '」</b>') + '</p>' +
      '</div>' +
      '<div class="npup-hero">' +
        '<span class="npup-halo" aria-hidden="true"></span>' +
        nameplatePlaqueHtml(lv, nick, 'npup-plaque npup-hero-plaque' + npupNickSizeClass(nick),
          nick + ' 的' + lv.label + '团长铭牌') +
        '<div class="npup-hero-meta">' +
          '<div class="npup-milestone">里程碑 · 累计威望值 <b>' + points + '</b> 分</div>' +
          facts +
        '</div>' +
      '</div>' +
      nameplateNextHtml(lv, next, { points: points, avg: avg }) +
      '<div class="npup-formula">威望值规则：每张已结清账单基础 ' + LEADER_BASE_POINTS +
        ' 分 + 每名成员 ' + LEADER_MEMBER_POINTS + ' 分</div>' +
      '<div class="npup-actions">' +
        '<button type="button" class="btn" data-npup-close>继续远征</button>' +
      '</div>' +
    '</div>';

  const st = {
    mask: mask,
    prevFocus: prevFocus,
    prevOverflow: prevOverflow,
    stopConfetti: null,
    onKey: null
  };
  st.onKey = function (ev) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeNameplateUp();
      return;
    }
    if (ev.key !== 'Tab') return;
    const items = Array.prototype.slice.call(mask.querySelectorAll('button:not([disabled]), [href]'))
      .filter(function (el) { return el.offsetParent !== null; });
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  };

  mask.addEventListener('click', function (ev) {
    if (ev.target === mask) closeNameplateUp();
  });
  Array.prototype.forEach.call(mask.querySelectorAll('.npup-x, [data-npup-close]'), function (btn) {
    btn.addEventListener('click', function () { closeNameplateUp(); });
  });

  document.body.appendChild(mask);
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', st.onKey, true);
  nameplateUpState = st;

  // 昵称还没读到时补一次（G2：只显示实时资料，不写死）
  if (!myNick && Auth.isOn()) {
    loadMyNick(true).then(function (nick2) {
      if (!nick2 || !nameplateUpState || nameplateUpState.mask !== mask) return;
      const hero = mask.querySelector('.npup-hero-plaque');
      const txt = hero && hero.querySelector('.lb-text');
      if (txt) txt.textContent = nick2;
      if (hero) {
        hero.classList.remove('is-long', 'is-xlong');
        const cls = npupNickSizeClass(nick2).trim();
        if (cls) hero.classList.add(cls);
        hero.setAttribute('aria-label', nick2 + ' 的' + lv.label + '团长铭牌');
      }
    }, function () {});
  }

  const primary = mask.querySelector('[data-npup-close].btn');
  if (primary) { try { primary.focus(); } catch (e) {} }

  if (!progress) {
    requestAnimationFrame(function () {
      if (!nameplateUpState || nameplateUpState.mask !== mask) return;
      nameplateUpState.stopConfetti = startNameplateConfetti(mask.querySelector('.npup-confetti'));
    });
  }
}

/* ============================================================
 * ⑩ 锦旗制作（竖幅画布：多元素拖动 / 旋转 / 缩放 / 保存到锦旗墙）
 * ============================================================ */
const BANNER_THEMES = [
  { key: 'red', name: '红金', bg: 'linear-gradient(135deg,#b91c1c,#7f1d1d)' },
  { key: 'purple', name: '紫金', bg: 'linear-gradient(135deg,#7c3aed,#4c1d95)' },
  { key: 'blue', name: '蓝银', bg: 'linear-gradient(135deg,#1d4ed8,#1e3a8a)' },
  { key: 'green', name: '墨绿', bg: 'linear-gradient(135deg,#047857,#064e3b)' },
  { key: 'pink', name: '粉金', bg: 'linear-gradient(135deg,#be185d,#9d174d)' },
  { key: 'black', name: '黑金', bg: 'linear-gradient(135deg,#334155,#0f172a)' }
];
const BANNER_EMOJIS = ['🏆', '🎉', '👏', '⭐', '🔥', '💪', '😄', '🎮', '🛡️', '⚔️', '✨', '🎁', '❤️', '👍', '🐉', '🌙', '🍀', '🎯', '🎊', '🙌'];
const BANNER_SHAPES = [
  { key: 'classic', name: '经典' },
  { key: 'swallowtail', name: '燕尾' },
  { key: 'shield', name: '盾形' },
  { key: 'wide', name: '横幅' }
];
let bannerState = {
  ownerUid: '', ownerName: '', billId: '',
  theme: 0, shape: 'classic', elements: [], selected: null, seq: 1
};

function bannerTheme() { return BANNER_THEMES[bannerState.theme] || BANNER_THEMES[0]; }
function bannerShape() { return BANNER_SHAPES.find(function (s) { return s.key === bannerState.shape; }) || BANNER_SHAPES[0]; }
function bannerSelectedEl() {
  return bannerState.elements.find(function (e) { return e.id === bannerState.selected; }) || null;
}
function bannerClamp(v, a, b) {
  v = Number(v);
  if (!isFinite(v)) v = a;
  return Math.min(b, Math.max(a, v));
}

/* 竖排外层宽度 = 一列宽（字号 × 行高 1.15）× 换行后的列数。
 * 竖排本身改成逐字块（不走 writing-mode），宽度仍按这个值显式设给外层，
 * 让选中框、拖拽中心和各浏览器显示位置都一致。 */
function bannerVerticalWidth(el) {
  const size = Number(el && el.size) || 20;
  const cols = Math.max(1, String((el && el.content) || '').split('\n').length);
  return (size * 1.15 * cols) + 'px';
}

/* 按字素拆字：带 ZWJ 的 emoji / 组合字符不会被拆成好几格。 */
function bannerGraphemes(line) {
  if (window.Intl && Intl.Segmenter) {
    try {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return Array.from(seg.segment(line), function (s) { return s.segment; });
    } catch (e) {}
  }
  return Array.from(line);
}

/* 竖排：每列一个字块从上往下排，列从右往左。不依赖 Safari 有问题的 writing-mode 宽度计算。
 * 签名相同的重复调用（拖动时）不重建 DOM。 */
function paintBannerText(span, el) {
  if (!span) return;
  const raw = String((el && el.content) || '').slice(0, 40);
  const sig = (el && el.vertical ? 'v' : 'h') + '|' + raw;
  if (span.dataset.bannerTextSig === sig) return;
  span.dataset.bannerTextSig = sig;
  span.textContent = '';
  if (!el || !el.vertical) {
    span.textContent = raw;
    return;
  }
  raw.split('\n').forEach(function (line) {
    const col = document.createElement('span');
    col.className = 'banner-vcol';
    bannerGraphemes(line).forEach(function (ch) {
      const cell = document.createElement('span');
      cell.className = 'banner-vch';
      cell.textContent = ch;
      col.appendChild(cell);
    });
    span.appendChild(col);
  });
}

function renderFlagEls(canvas, elements, opts) {
  opts = opts || {};
  if (!canvas) return;
  canvas.innerHTML = '';
  (elements || []).forEach(function (el, i) {
    const div = document.createElement('div');
    div.className = 'banner-el' + (opts.selected && el.id === opts.selected ? ' is-selected' : '') + (el.vertical ? ' is-v' : '');
    div.dataset.id = el.id;
    div.style.left = bannerClamp(el.x, 2, 98) + '%';
    div.style.top = bannerClamp(el.y, 2, 98) + '%';
    div.style.transform = 'translate(-50%,-50%) rotate(' + (Number(el.rotate) || 0) + 'deg)';
    div.style.zIndex = String(i + 1);
    if (el.vertical) div.style.width = bannerVerticalWidth(el);

    const span = document.createElement('span');
    span.className = 'banner-el-content';
    paintBannerText(span, el);
    span.style.fontSize = (Number(el.size) || 20) + 'px';
    span.style.color = /^#[0-9a-f]{6}$/i.test(el.color || '') ? el.color : '#fef3c7';
    div.appendChild(span);

    if (opts.withHandles && el.id === opts.selected) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'banner-el-del';
      del.dataset.act = 'del';
      del.textContent = '✕';
      const rot = document.createElement('span');
      rot.className = 'banner-el-rotate';
      rot.dataset.act = 'rotate';
      const hd = document.createElement('span');
      hd.className = 'banner-el-handle';
      hd.dataset.act = 'resize';
      div.appendChild(del);
      div.appendChild(rot);
      div.appendChild(hd);
    }
    canvas.appendChild(div);
  });
}

function renderBannerCanvas() {
  renderFlagEls($('bannerCanvas'), bannerState.elements, { selected: bannerState.selected, withHandles: true });
}

function renderBannerInspector() {
  const tools = $('bannerElTools');
  const empty = $('bannerElEmpty');
  if (!tools || !empty) return;
  const el = bannerSelectedEl();
  if (!el) {
    tools.hidden = true;
    empty.hidden = false;
    return;
  }
  tools.hidden = false;
  empty.hidden = true;
  const text = $('bannerElText');
  if (text) {
    text.value = el.content;
    text.disabled = el.type !== 'text';
  }
  if ($('bannerElVertical')) $('bannerElVertical').checked = !!el.vertical;
  if ($('bannerElSize')) $('bannerElSize').value = el.size;
  if ($('bannerElColor')) $('bannerElColor').value = /^#[0-9a-f]{6}$/i.test(el.color || '') ? el.color : '#fef3c7';
  if ($('bannerElRotate')) $('bannerElRotate').value = el.rotate || 0;
}

function bannerUpdateElDom() {
  const el = bannerSelectedEl();
  if (!el) return;
  const canvas = $('bannerCanvas');
  const div = canvas ? canvas.querySelector('.banner-el[data-id="' + el.id + '"]') : null;
  if (!div) return;
  div.style.left = el.x + '%';
  div.style.top = el.y + '%';
  div.style.transform = 'translate(-50%,-50%) rotate(' + (el.rotate || 0) + 'deg)';
  div.classList.toggle('is-v', !!el.vertical);
  if (el.vertical) div.style.width = bannerVerticalWidth(el);
  else div.style.removeProperty('width');
  const sp = div.querySelector('.banner-el-content');
  if (sp) {
    paintBannerText(sp, el);
    sp.style.fontSize = el.size + 'px';
    sp.style.color = el.color || '#fef3c7';
  }
}

function bannerNewEl(type, content) {
  const n = bannerState.elements.length;
  const el = {
    id: 'el' + (bannerState.seq++),
    type: type === 'emoji' ? 'emoji' : 'text',
    content: String(content || '').slice(0, 40),
    x: bannerClamp(50 + ((n % 3) - 1) * 16, 15, 85),
    y: bannerClamp(34 + (n % 4) * 13, 12, 88),
    size: type === 'emoji' ? 40 : 26,
    rotate: 0,
    color: type === 'emoji' ? '#ffffff' : '#fef3c7',
    vertical: false
  };
  bannerState.elements.push(el);
  bannerState.selected = el.id;
  renderBannerCanvas();
  renderBannerInspector();
  return el;
}

function paintBanner() {
  const flag = $('bannerFlag');
  const cloth = $('bannerCloth');
  if (cloth) cloth.style.background = bannerTheme().bg;
  if (flag) {
    BANNER_SHAPES.forEach(function (s) { flag.classList.toggle('shape-' + s.key, s.key === bannerState.shape); });
  }
  renderBannerCanvas();
  renderBannerInspector();
  $$('#bannerSwatches .banner-swatch').forEach(function (b, i) {
    b.classList.toggle('is-on', i === bannerState.theme);
  });
  $$('#bannerShapes .banner-shape').forEach(function (b) {
    b.classList.toggle('is-on', b.dataset.shape === bannerState.shape);
  });
}

function openBanner(opts) {
  opts = opts || {};
  const modal = $('bannerModal');
  if (!modal) return;

  bannerState = {
    ownerUid: opts.ownerUid || '',
    ownerName: opts.ownerName || '',
    billId: opts.billId || '',
    theme: 0,
    shape: 'classic',
    elements: [
      { id: 'el1', type: 'text', content: '旗开得胜', x: 50, y: 43, size: 34, rotate: 0, color: '#fef3c7', vertical: true },
      { id: 'el2', type: 'text', content: '赠 ' + (opts.ownerName || '团长'), x: 50, y: 86, size: 15, rotate: 0, color: '#fde68a', vertical: false }
    ],
    selected: 'el1',
    seq: 3
  };

  const sw = $('bannerSwatches');
  if (sw && !sw.dataset.ready) {
    sw.innerHTML = BANNER_THEMES.map(function (t, i) {
      return '<button type="button" class="banner-swatch" data-theme="' + i + '" title="' + t.name +
        '" style="background:' + t.bg + '"></button>';
    }).join('');
    sw.dataset.ready = '1';
  }

  const em = $('bannerEmojis');
  if (em && !em.dataset.ready) {
    em.innerHTML = BANNER_EMOJIS.map(function (e) {
      return '<button type="button" data-emoji="' + e + '">' + e + '</button>';
    }).join('');
    em.dataset.ready = '1';
  }

  const shapes = $('bannerShapes');
  if (shapes && !shapes.dataset.ready) {
    shapes.innerHTML = BANNER_SHAPES.map(function (s) {
      return '<button type="button" class="banner-shape" data-shape="' + s.key + '" title="' + s.name + '">' +
        '<i class="bs-icon bs-' + s.key + '" aria-hidden="true"></i>' + s.name + '</button>';
    }).join('');
    shapes.dataset.ready = '1';
  }

  if ($('bannerTitleInput')) $('bannerTitleInput').value = '赠 ' + (opts.ownerName || '团长') + ' 锦旗';
  // 不能给自己送锦旗（这个是硬规则，没有测试开关）
  const isSelf = Auth.isOn() && String(Auth.uid()) === String(opts.ownerUid);
  const selfBlocked = isSelf;
  // 赠送人：只能从这张账单的名单里选（团长已经排除在外），送过的人不再出现在列表里
  const giver = $('bannerGiver');
  const giftMembers = Array.isArray(opts.members) ? opts.members.slice() : [];
  let takenGivers = [];
  function paintGiverList() {
    if (!giver) return;
    const seen = {};
    const items = giftMembers.filter(function (m) {
      const nm = String(m.name || '').trim();
      if (!nm || seen[nm.toLowerCase()]) return false;
      if (takenGivers.some(function (t) { return String(t).trim().toLowerCase() === nm.toLowerCase(); })) return false;
      seen[nm.toLowerCase()] = true;
      return true;
    }).map(function (m) {
      const nm = String(m.name || '').trim();
      return {
        value: nm,
        label: nm,
        meta: (m.team ? '第 ' + m.team + ' 队' : '') + (m.job ? ' · ' + m.job : '')
      };
    });
    delete giver.dataset.id;
    giver.value = '';
    bannerState.noGiver = false;
    if (!items.length) {
      giver.disabled = true;
      giver.placeholder = giftMembers.length ? '名单里的人都已经送过锦旗了' : '这张账单没有可选的赠送人';
      bannerState.noGiver = true;
      return;
    }
    giver.disabled = !!isSelf;
    mountSearchSelect({
      input: giver,
      panel: $('bannerGiverPanel'),
      list: $('bannerGiverList'),
      items: items,
      value: items[0].value,
      empty: '名单里没有这个名字'
    });
  }
  paintGiverList();
  // 不能送的时候按钮照样能点，点了给一句明确的提示 —— 灰着点不动最容易被当成 Bug
  const blocked = !bannerState.ownerUid ? 'noBill'
    : (!Auth.isOn() ? 'login'
      : (selfBlocked ? 'self' : ''));
  bannerState.blocked = blocked;
  if ($('bannerSave')) {
    const sb = $('bannerSave');
    sb.disabled = false;
    sb.classList.toggle('is-off', !!blocked);
    sb.title = blocked === 'self' ? '不能给自己送锦旗'
      : (blocked === 'login' ? '先登录再送锦旗'
        : (blocked === 'noBill' ? '从账单详情打开才能送' : ''));
  }
  if ($('bannerHint')) {
    $('bannerHint').textContent = bannerState.ownerUid
      ? (!Auth.isOn() ? '登录后才能送锦旗，现在可以先导出图片。'
        : (selfBlocked
          ? '这是你自己的账单，不能给自己送锦旗。'
          : '送出去先进团长的收纳柜，他确认后才会上墙；每个账号每天只能送一面锦旗。'))
      : '从账单详情打开才能送进团长的收纳柜；这里可以先导出图片。';
  }
  if ($('bannerSub')) {
    $('bannerSub').textContent = bannerState.ownerUid
      ? '给 ' + bannerState.ownerName + ' 的锦旗 · 拖动文字/表情，选中后可旋转缩放'
      : '拖动文字/表情，选中后可旋转缩放';
  }

  bindBannerCanvas();
  paintBanner();
  modal.classList.add('is-on');
  modal.setAttribute('aria-hidden', 'false');

  // 这张账单我送过没有 / 哪些赠送人已经用掉：看「送出记录」而不是看锦旗还在不在（团长删了也算送过）
  bannerState.alreadySent = false;
  if (bannerState.ownerUid && bannerState.billId && Auth.isOn()) {
    const bid = bannerState.billId;
    SB.rpc('banner_sent_info', { p_bill_id: bid }).then(function (res) {
      if (bannerState.billId !== bid) return;          // 已经换了一张账单，别串台
      takenGivers = (res && res.givers) || [];
      paintGiverList();                                 // 送过的人从下拉里去掉
      if (!res || !res.sent) return;
      bannerState.alreadySent = true;
      bannerState.blocked = 'sent';
      const save = $('bannerSave');
      if (save) { save.disabled = false; save.classList.add('is-off'); save.title = '这张账单你已经送过锦旗了'; }
      if ($('bannerHint')) {
        $('bannerHint').textContent = '你已经给这张账单送过锦旗了；就算团长把锦旗删了，也不能再送第二面。';
      }
    }).catch(function () {});
  }
}

function closeBanner() {
  const m = $('bannerModal');
  if (!m) return;
  m.classList.remove('is-on');
  m.setAttribute('aria-hidden', 'true');
}

async function saveBanner(btn) {
  // 先把「为什么不能送」说清楚，别让按钮点了没反应
  if (bannerState.blocked === 'noBill') { toast('从账单详情打开才能送锦旗', 'err'); return; }
  if (bannerState.blocked === 'login' || !Auth.isOn()) { toast('先登录再送锦旗', 'err'); openAuth('login'); return; }
  if (bannerState.blocked === 'self') {
    toast('不能给自己送锦旗', 'err');
    return;
  }
  if (bannerState.blocked === 'sent' || bannerState.alreadySent) {
    toast('这面锦旗已经送到团长那里了，不能再改', 'err');
    return;
  }
  const els = bannerState.elements.map(function (e) {
    return {
      type: e.type,
      content: String(e.content || '').slice(0, 40),
      x: Math.round(e.x * 10) / 10,
      y: Math.round(e.y * 10) / 10,
      size: Math.round(e.size),
      rotate: Math.round(e.rotate || 0),
      color: e.color || '#fef3c7',
      vertical: !!e.vertical
    };
  });
  if (!els.length) { toast('先加一点文字或表情', 'err'); return; }
  if (bannerState.noGiver) { toast('这张账单的名单都送过锦旗了', 'err'); return; }
  const giverEl = $('bannerGiver');
  const giverName = giverEl ? String(giverEl.value || '').trim().slice(0, 20) : '';
  if (!giverName) { toast('先选赠送人（只能从账单名单里选）', 'err'); return; }
  if (giverEl && !giverEl.disabled && !giverEl.dataset.id) {
    toast('赠送人要从名单里选一个，不能自己写', 'err');
    return;
  }
  busy(btn, true, '送出中…');
  try {
    await SB.rpc('banner_save', {
      p_leader_uid: bannerState.ownerUid,
      p_bill_id: bannerState.billId || null,
      p_title: (($('bannerTitleInput') && $('bannerTitleInput').value) || '').trim(),
      p_theme: bannerTheme().key,
      p_shape: bannerShape().key,
      p_elements: els,
      p_wall_scale: 1,
      p_giver_name: giverName
    });
    bannerState.alreadySent = true;
    closeBanner();
    toast('已送进团长的收纳柜，他确认后才会挂到墙上');
    if ($('bannerWall')) loadBannerWall();
    // 详情里那颗按钮也跟着变灰（已经送过了）
    const gift = $('bmBannerBtn');
    if (gift) {
      gift.classList.add('bm-banner-off');
      gift.title = '这面锦旗已经送出去了，不能再改';
    }
  } catch (e) {
    toast(e.message || '送出失败', 'err');
  } finally {
    busy(btn, false);
  }
}

async function exportBanner(btn) {
  const flag = $('bannerFlag');
  if (!flag) return;
  busy(btn, true, '生成中…');
  const canvasEl = $('bannerCanvas');
  if (canvasEl) canvasEl.classList.add('is-exporting');
  try {
    // 等锦旗楷体（iOS 兜底 Web 字体）加载完再导出，避免导出的字和屏幕上的两套
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
    const html2canvas = await ensureHtml2Canvas();
    const canvas = await html2canvas(flag, { scale: 2, backgroundColor: null, useCORS: true });
    const a = document.createElement('a');
    a.download = '锦旗_' + (bannerState.ownerName || '团长') + '_' + today() + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    toast('锦旗图片已生成');
  } catch (e) {
    toast('生成失败：' + (e.message || e.name || '未知错误'), 'err');
  } finally {
    if (canvasEl) canvasEl.classList.remove('is-exporting');
    busy(btn, false);
  }
}

let bannerDrag = null;

function bindBannerCanvas() {
  const canvas = $('bannerCanvas');
  if (!canvas || canvas.dataset.bound) return;
  canvas.dataset.bound = '1';

  canvas.addEventListener('pointerdown', function (ev) {
    const div = ev.target.closest('.banner-el');
    if (!div) {
      bannerState.selected = null;
      renderBannerCanvas();
      renderBannerInspector();
      return;
    }
    const id = div.dataset.id;
    const act = ev.target.dataset ? ev.target.dataset.act : '';
    if (act === 'del') {
      bannerState.elements = bannerState.elements.filter(function (x) { return x.id !== id; });
      bannerState.selected = null;
      renderBannerCanvas();
      renderBannerInspector();
      return;
    }
    bannerState.selected = id;
    renderBannerCanvas();
    renderBannerInspector();

    const el = bannerState.elements.find(function (x) { return x.id === id; });
    if (!el) return;
    const r = canvas.getBoundingClientRect();
    bannerDrag = {
      el: el, act: act || 'move',
      startX: ev.clientX, startY: ev.clientY,
      x0: el.x, y0: el.y, size0: el.size, rot0: el.rotate || 0, rect: r
    };
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  });

  canvas.addEventListener('pointermove', function (ev) {
    const d = bannerDrag;
    if (!d) return;
    const dx = ev.clientX - d.startX;
    const dy = ev.clientY - d.startY;
    if (d.act === 'move') {
      d.el.x = bannerClamp(d.x0 + dx / d.rect.width * 100, 3, 97);
      d.el.y = bannerClamp(d.y0 + dy / d.rect.height * 100, 4, 96);
    } else if (d.act === 'resize') {
      d.el.size = Math.round(bannerClamp(d.size0 + dy * 0.6, 10, 72));
      if ($('bannerElSize')) $('bannerElSize').value = d.el.size;
    } else if (d.act === 'rotate') {
      const cx = d.rect.left + d.rect.width * d.el.x / 100;
      const cy = d.rect.top + d.rect.height * d.el.y / 100;
      let ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
      while (ang > 180) ang -= 360;
      while (ang < -180) ang += 360;
      d.el.rotate = Math.round(ang);
      if ($('bannerElRotate')) $('bannerElRotate').value = d.el.rotate;
    }
    bannerUpdateElDom();
    ev.preventDefault();
  });

  const stop = function () {
    if (!bannerDrag) return;
    bannerDrag = null;
    renderBannerInspector();
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
}

/* ---------- 锦旗墙：卡片只读展示 / 全屏编辑 / 收纳柜 ---------- */
let wallState = {
  ownerUid: '', ownerName: '', editable: false,
  rows: [], selected: null, delMaster: false, shelfTab: 'all',
  dirty: false, changed: new Set(), origStored: {}, origShelf: {}, closing: false
};

function markWallDirty(id) {
  wallState.dirty = true;
  if (id != null) wallState.changed.add(Number(id));
  updateWallSaveBtn();
}

function updateWallSaveBtn() {
  const btn = $('wallSave');
  if (!btn) return;
  btn.classList.toggle('is-dirty', !!wallState.dirty);
  btn.title = wallState.dirty ? '保存改动并关闭锦旗墙' : '没有改动，点一下关闭';
}

async function saveWallEdits() {
  if (!wallState.editable) return true;
  const ids = Array.from(wallState.changed);
  if (!ids.length) return true;
  const btn = $('wallSave');
  busy(btn, true, '保存中…');
  try {
    for (const id of ids) {
      const b = wallState.rows.find(function (x) { return Number(x.id) === Number(id); });
      if (!b) continue;
      const wasStored = !!wallState.origStored[Number(id)];
      if (!!b.stored !== wasStored) {
        await SB.rpc('banner_store', { p_id: b.id, p_stored: !!b.stored });
      }
      if (!b.stored) {
        await SB.rpc('banner_move', {
          p_id: b.id,
          p_x: Math.round(Number(b.wall_x) * 10) / 10,
          p_y: Math.round(Number(b.wall_y) * 10) / 10,
          p_scale: Number(b.wall_scale) || 1,
          p_rotate: Math.round(Number(b.wall_rotate) || 0)
        });
      }
      const wasShelf = wallState.origShelf[Number(id)] || 'normal';
      if (b.stored && (b.shelf || 'normal') !== wasShelf) {
        await SB.rpc('banner_shelf', { p_id: b.id, p_shelf: b.shelf || 'normal' });
      }
    }
    wallState.changed.clear();
    wallState.dirty = false;
    updateWallSaveBtn();
    return true;
  } catch (e) {
    toast(e.message || '保存失败，再试一次', 'err');
    return false;
  } finally {
    busy(btn, false);
  }
}

function wallShapeKey(s) {
  return BANNER_SHAPES.some(function (x) { return x.key === s; }) ? s : 'classic';
}

function applyWallMiniPos(mini, b) {
  mini.style.left = bannerClamp(b.wall_x, 4, 96) + '%';
  mini.style.top = bannerClamp(b.wall_y, 5, 95) + '%';
  mini.style.setProperty('--bs', String(bannerClamp(b.wall_scale, 0.5, 1.8)));
  mini.style.setProperty('--br', (Number(b.wall_rotate) || 0) + 'deg');
}

/* 一面旗的完整 DOM（和制作页同一套结构 / 样式），查看处直接复用，不再另写一套 */
function flagNode(b) {
  b = b || {};
  const shapeKey = wallShapeKey(b.shape);
  const flag = document.createElement('div');
  flag.className = 'banner-flag shape-' + shapeKey + ' theme-' + (b.theme || 'red');
  const rod = document.createElement('div');
  rod.className = 'banner-rod';
  const cloth = document.createElement('div');
  cloth.className = 'banner-cloth';
  const canvas = document.createElement('div');
  canvas.className = 'banner-canvas';
  cloth.appendChild(canvas);
  const tassel = document.createElement('div');
  tassel.className = 'banner-tassel';
  flag.appendChild(rod);
  flag.appendChild(cloth);
  flag.appendChild(tassel);
  renderFlagEls(canvas, b.elements, {});
  return flag;
}

/* 旗面原尺寸 320×424（横幅 430×300）+ 杆 11 + 毛带 19，查看处按这个比例整体缩放 */
function bannerFlagSize(wide) {
  return { w: wide ? 430 : 320, h: (wide ? 300 : 424) + 11 + 19 };
}

function wallMiniEl(b, opts) {
  opts = opts || {};
  const shapeKey = wallShapeKey(b.shape);
  const wide = shapeKey === 'wide';
  const mini = document.createElement('div');
  mini.className = 'banner-mini shape-' + shapeKey + (opts.static ? ' store-mini' : '');
  if (b.id != null) mini.dataset.id = String(b.id);
  if (!opts.static) applyWallMiniPos(mini, b);
  mini.title = (b.title || '锦旗') + (b.creator_name ? ' · ' + b.creator_name : '');

  const baseW = opts.static ? (wide ? 78 : 58)
    : (opts.full ? (wide ? 130 : 104) : (wide ? 96 : 76));
  const size = bannerFlagSize(wide);
  const k = baseW / size.w;
  mini.style.width = baseW + 'px';
  mini.style.height = Math.round(size.h * k) + 'px';
  mini.style.setProperty('--flag-k', String(k));
  mini.appendChild(flagNode(b));

  if (opts.editable) {
    mini.classList.add('is-editable');
    if (String(b.id) === String(wallState.selected)) {
      mini.classList.add('is-selected');
      const rot = document.createElement('button');
      rot.type = 'button';
      rot.className = 'bm-rot';
      rot.dataset.act = 'rotate';
      rot.title = '拖动旋转';
      rot.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>';
      const scale = document.createElement('button');
      scale.type = 'button';
      scale.className = 'bm-scale';
      scale.dataset.act = 'scale';
      scale.title = '拖动缩放';
      const store = document.createElement('button');
      store.type = 'button';
      store.className = 'bm-store';
      store.dataset.act = 'store';
      store.title = '收进收纳柜';
      store.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h18"/><path d="M5 6h14l2 4v10H3V10l2-4Z"/><path d="M9 14h6"/></svg>';
      mini.appendChild(rot);
      mini.appendChild(scale);
      mini.appendChild(store);
    }
  }
  return mini;
}

async function loadBannerWall() {
  const wall = $('bannerWall');
  if (!wall) return;
  if (!Auth.isOn()) {
    wall.innerHTML = '<div class="banner-wall-empty">登录后查看锦旗墙</div>';
    return;
  }
  try {
    const rows = await SB.rpc('banner_list', { p_leader_uid: Auth.uid() });
    renderBannerWall(Array.isArray(rows) ? rows : []);
  } catch (e) {
    wall.innerHTML = '<div class="banner-wall-empty">锦旗墙读不到，稍后再试</div>';
  }
}

function renderBannerWall(rows) {
  const wall = $('bannerWall');
  if (!wall) return;
  wall.innerHTML = '';
  const all = rows || [];
  const list = all.filter(function (b) { return !b.stored; });
  const newCount = all.filter(function (b) { return b.stored && shelfOf(b) === 'new'; }).length;
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'banner-wall-empty';
    empty.textContent = newCount
      ? '新收到的锦旗在收纳柜里，确认后再摆到墙上。'
      : '还没有收到锦旗。玩家在已结清的账单里可以给你做一面。';
    wall.appendChild(empty);
  } else {
    list.forEach(function (b) { wall.appendChild(wallMiniEl(b, {})); });
  }
  if (newCount) {
    const tip = document.createElement('button');
    tip.type = 'button';
    tip.className = 'banner-wall-new';
    tip.textContent = '收纳柜里有 ' + newCount + ' 面新的锦旗，点这里去确认';
    tip.addEventListener('click', function () { openWall({ ownerUid: Auth.uid(), editable: true }); });
    wall.appendChild(tip);
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'banner-wall-full';
  btn.title = '全屏看锦旗墙（可整理）';
  btn.setAttribute('aria-label', '全屏看锦旗墙');
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M14 4h6v6"/><path d="M20 4l-7 7"/><path d="M10 20H4v-6"/><path d="M4 20l7-7"/></svg>';
  btn.addEventListener('click', function () { openWall({ ownerUid: Auth.uid(), editable: true }); });
  wall.appendChild(btn);
}

async function openWall(opts) {
  opts = opts || {};
  const modal = $('wallModal');
  if (!modal) return;
  wallState = {
    ownerUid: opts.ownerUid || Auth.uid(),
    ownerName: opts.ownerName || '',
    editable: !!opts.editable,
    rows: [], selected: null, delMaster: false, shelfTab: 'all',
    dirty: false, changed: new Set(), origStored: {}, origShelf: {}, closing: false
  };
  if ($('wallTitle')) $('wallTitle').textContent = wallState.editable ? '我的锦旗墙' : ((wallState.ownerName || '团长') + ' 的锦旗墙');
  if ($('wallSub')) $('wallSub').textContent = wallState.editable
    ? '拖动锦旗摆位置；选中后可旋转、缩放，或收进收纳柜'
    : '';
  // 编辑态只留一个「保存并关闭」；只读态没有保存，留 ✕ 关闭
  if ($('wallSave')) $('wallSave').hidden = !wallState.editable;
  if ($('wallClose')) $('wallClose').hidden = wallState.editable;
  updateWallSaveBtn();
  if ($('wallStoreBox')) $('wallStoreBox').hidden = !wallState.editable;
  if ($('wallDelMaster')) $('wallDelMaster').checked = false;
  if ($('wallStoreBox')) $('wallStoreBox').classList.remove('show-del');
  if ($('wallStage')) $('wallStage').innerHTML = '<div class="wall-stage-empty">正在读锦旗…</div>';
  if ($('wallStoreGrid')) $('wallStoreGrid').innerHTML = '';
  if ($('wallCount')) $('wallCount').textContent = '';
  modal.classList.add('is-on');
  modal.setAttribute('aria-hidden', 'false');
  await refreshWall();
}

async function closeWall(force) {
  const m = $('wallModal');
  if (!m || !m.classList.contains('is-on')) return;
  if (!force && wallState.editable && wallState.dirty) {
    if (wallState.closing) return;
    wallState.closing = true;
    const v = await askUi({
      title: '还有改动没保存',
      body: '<p>锦旗的位置 / 旋转 / 收纳改动还没保存，直接关闭会丢掉这些改动。</p>',
      buttons: [
        { label: '保存并关闭', value: 'save', cls: 'btn' },
        { label: '不保存，关闭', value: 'discard', cls: 'btn btn-secondary' },
        { label: '取消', value: 'cancel', cls: 'btn btn-secondary' }
      ]
    });
    wallState.closing = false;
    if (v === 'save') {
      const ok = await saveWallEdits();
      if (ok) await closeWall(true);
      return;
    }
    if (v !== 'discard') return;
  }
  m.classList.remove('is-on');
  m.setAttribute('aria-hidden', 'true');
  wallState.selected = null;
  wallState.dirty = false;
  wallState.changed = new Set();
  updateWallSaveBtn();
  if (wallState.editable) loadBannerWall();
}

async function refreshWall() {
  const stage = $('wallStage');
  if (!wallState.ownerUid) {
    if (stage) stage.innerHTML = '<div class="wall-stage-empty">先登录再整理锦旗墙</div>';
    return;
  }
  try {
    const rows = await SB.rpc('banner_list', { p_leader_uid: wallState.ownerUid });
    wallState.rows = Array.isArray(rows) ? rows : [];
    wallState.origStored = {};
    wallState.origShelf = {};
    wallState.rows.forEach(function (b) {
      wallState.origStored[Number(b.id)] = !!b.stored;
      wallState.origShelf[Number(b.id)] = b.shelf || 'normal';
    });
    wallState.changed.clear();
    wallState.dirty = false;
    updateWallSaveBtn();
    renderWallStage(wallState.rows);
    if (wallState.editable) renderWallStore(wallState.rows);
  } catch (e) {
    if (stage) stage.innerHTML = '<div class="wall-stage-empty">' + ESC(e.message || '锦旗墙读不到，稍后再试') + '</div>';
  }
}

function updateWallCount() {
  const c = $('wallCount');
  if (!c) return;
  if (!wallState.rows.length) { c.textContent = ''; return; }
  const on = wallState.rows.filter(function (b) { return !b.stored; }).length;
  const st = wallState.rows.filter(function (b) { return b.stored; }).length;
  const nw = wallState.rows.filter(function (b) { return b.stored && shelfOf(b) === 'new'; }).length;
  c.textContent = on + ' 面挂墙' + (st ? ' · ' + st + ' 面收纳' : '') +
    (nw ? '（' + nw + ' 面新的）' : '');
}

function renderWallStage(rows) {
  const stage = $('wallStage');
  if (!stage) return;
  stage.innerHTML = '';
  const list = (rows || []).filter(function (b) { return !b.stored; });
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'wall-stage-empty';
    empty.textContent = wallState.editable
      ? '墙上还没有锦旗。玩家在已结清的账单里可以给你做一面。'
      : '这位团长还没有收到锦旗。';
    stage.appendChild(empty);
  } else {
    list.forEach(function (b) { stage.appendChild(wallMiniEl(b, { editable: wallState.editable, full: true })); });
  }
  bindWallStage();
  updateWallCount();
}

const WALL_SHELVES = [
  { key: 'all', label: '全部' },
  { key: 'new', label: '新的' },
  { key: 'fav', label: '收藏' },
  { key: 'normal', label: '普通' }
];
const WALL_SHELF_LABEL = { new: '新的', fav: '收藏', normal: '普通' };

function shelfOf(b) {
  const s = b && b.shelf;
  return (s === 'new' || s === 'fav' || s === 'normal') ? s : 'normal';
}

function renderWallStore(rows) {
  const grid = $('wallStoreGrid');
  if (!grid) return;
  const stored = (rows || []).filter(function (b) { return b.stored; })
    .sort(function (a, b) {
      return new Date(b.stored_at || b.created_at || 0) - new Date(a.stored_at || a.created_at || 0);
    });

  const count = { all: stored.length, new: 0, fav: 0, normal: 0 };
  stored.forEach(function (b) { count[shelfOf(b)]++; });

  const tabs = $('wallStoreTabs');
  if (tabs) {
    if (wallState.shelfTab !== 'all' && !count[wallState.shelfTab]) wallState.shelfTab = 'all';
    tabs.innerHTML = WALL_SHELVES.map(function (t) {
      return '<button type="button" class="wall-store-tab' + (wallState.shelfTab === t.key ? ' is-on' : '') +
        '" data-shelf-tab="' + t.key + '">' + t.label + '<em>' + count[t.key] + '</em></button>';
    }).join('');
    $$('[data-shelf-tab]', tabs).forEach(function (btn) {
      btn.addEventListener('click', function () {
        wallState.shelfTab = btn.dataset.shelfTab;
        renderWallStore(wallState.rows);
      });
    });
  }

  if ($('wallStoreCount')) $('wallStoreCount').textContent = stored.length ? (stored.length + ' 面') : '';

  const list = wallState.shelfTab === 'all'
    ? stored
    : stored.filter(function (b) { return shelfOf(b) === wallState.shelfTab; });

  grid.innerHTML = '';
  if (!list.length) {
    grid.innerHTML = '<div class="wall-store-empty">' + (stored.length
      ? '这个分类还是空的。新收到的锦旗会先放在「新的」里，确认没问题再挂回墙上。'
      : '收纳柜是空的。新收到的锦旗会先放在这里，团长确认后才挂到墙上。') + '</div>';
    return;
  }

  list.forEach(function (b) {
    const card = document.createElement('div');
    card.className = 'store-card';
    card.appendChild(wallMiniEl(b, { static: true }));

    const shelf = shelfOf(b);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'store-shelf is-' + shelf;
    chip.textContent = WALL_SHELF_LABEL[shelf];
    chip.title = shelf === 'new' ? '点一下标为「普通」' : '点一下标回「新的」';
    chip.addEventListener('click', function () {
      setBannerShelf(b, shelf === 'new' ? 'normal' : 'new');
    });
    card.appendChild(chip);

    const t = document.createElement('span');
    t.className = 'store-title';
    t.textContent = b.title || '锦旗';
    card.appendChild(t);
    const by = document.createElement('span');
    by.className = 'store-by';
    by.textContent = b.giver_name
      ? ('赠送人 ' + b.giver_name)
      : (b.creator_name ? ('赠 ' + b.creator_name) : '');
    card.appendChild(by);
    const acts = document.createElement('div');
    acts.className = 'store-acts';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'store-btn';
    back.textContent = '挂回墙上';
    back.addEventListener('click', function () { takeOutBanner(b.id); });
    const fav = document.createElement('button');
    fav.type = 'button';
    fav.className = 'store-btn store-fav' + (shelf === 'fav' ? ' is-on' : '');
    fav.textContent = shelf === 'fav' ? '已收藏' : '收藏';
    fav.title = shelf === 'fav' ? '点一下取消收藏' : '放进收藏分类';
    fav.addEventListener('click', function () {
      setBannerShelf(b, shelf === 'fav' ? 'normal' : 'fav');
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'store-btn store-del';
    del.textContent = '删除';
    del.addEventListener('click', function () { deleteBanner(b); });
    acts.appendChild(back);
    acts.appendChild(fav);
    acts.appendChild(del);
    card.appendChild(acts);
    grid.appendChild(card);
  });
}

function setBannerShelf(b, shelf) {
  if (!b) return;
  b.shelf = shelf;
  if (shelf !== 'fav' && shelf !== 'new') b.shelf = 'normal';
  markWallDirty(b.id);
  renderWallStore(wallState.rows);
  toast(shelf === 'fav' ? '已放进收藏' : (shelf === 'new' ? '已标回「新的」' : '已标为普通'));
}

let wallDrag = null;

function bindWallStage() {
  const stage = $('wallStage');
  if (!stage) return;
  stage.onpointerdown = function (ev) {
    if (!wallState.editable) return;
    const mini = ev.target.closest('.banner-mini');
    if (!mini) {
      wallState.selected = null;
      renderWallStage(wallState.rows);
      return;
    }
    const id = Number(mini.dataset.id);
    const b = wallState.rows.find(function (x) { return Number(x.id) === id; });
    if (!b) return;
    const actEl = ev.target.closest('[data-act]');
    const act = actEl ? actEl.dataset.act : 'move';
    if (act === 'store') {
      ev.preventDefault();
      storeBanner(b);
      return;
    }
    wallState.selected = id;
    renderWallStage(wallState.rows);
    const fresh = stage.querySelector('.banner-mini[data-id="' + id + '"]');
    const r = stage.getBoundingClientRect();
    wallDrag = {
      id: id, b: b, act: act, mini: fresh,
      startX: ev.clientX, startY: ev.clientY,
      x0: Number(b.wall_x) || 50, y0: Number(b.wall_y) || 50,
      s0: Number(b.wall_scale) || 1, r0: Number(b.wall_rotate) || 0,
      rect: r, dirty: false
    };
    try { stage.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  };
  stage.onpointermove = function (ev) {
    const d = wallDrag;
    if (!d) return;
    const dx = ev.clientX - d.startX;
    const dy = ev.clientY - d.startY;
    if (d.act === 'move') {
      d.b.wall_x = bannerClamp(d.x0 + dx / d.rect.width * 100, 4, 96);
      d.b.wall_y = bannerClamp(d.y0 + dy / d.rect.height * 100, 5, 95);
    } else if (d.act === 'rotate') {
      const cx = d.rect.left + d.rect.width * d.b.wall_x / 100;
      const cy = d.rect.top + d.rect.height * d.b.wall_y / 100;
      let ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
      while (ang > 180) ang -= 360;
      while (ang < -180) ang += 360;
      d.b.wall_rotate = Math.round(ang);
    } else if (d.act === 'scale') {
      d.b.wall_scale = Math.round(bannerClamp(d.s0 + dy / 130, 0.5, 1.8) * 100) / 100;
    }
    if (d.mini) applyWallMiniPos(d.mini, d.b);
    d.dirty = true;
    ev.preventDefault();
  };
  const stop = function () {
    const d = wallDrag;
    if (!d) return;
    wallDrag = null;
    renderWallStage(wallState.rows);
    if (d.dirty) markWallDirty(d.id);
  };
  stage.onpointerup = stop;
  stage.onpointercancel = stop;
}

function storeBanner(b) {
  if (!b) return;
  b.stored = true;
  b.stored_at = new Date().toISOString();
  wallState.selected = null;
  markWallDirty(b.id);
  renderWallStage(wallState.rows);
  renderWallStore(wallState.rows);
  toast('已收进收纳柜，记得点保存');
}

function takeOutBanner(id) {
  const b = wallState.rows.find(function (x) { return Number(x.id) === Number(id); });
  if (!b) return;
  b.stored = false;
  b.stored_at = null;
  b.shelf = 'normal';
  b.wall_x = Math.min(85, Math.max(15, 15 + Math.random() * 70));
  b.wall_y = Math.min(88, Math.max(20, 82 - Math.random() * 26));
  markWallDirty(id);
  renderWallStage(wallState.rows);
  renderWallStore(wallState.rows);
  toast('已挂回墙上，记得点保存');
}

/* 删除锦旗：强提醒 —— 红色警示 + 必须输入「删除」两个字 */
function confirmBannerDelete(b) {
  return new Promise(function (resolve) {
    let settled = false;
    const finish = function (v) { if (!settled) { settled = true; resolve(v); } };
    openUiModal({
      title: '删除这面锦旗',
      body:
        '<div class="wall-danger">删除后无法恢复，墙上和收纳柜里都不会再有它。' +
          '<small>要删除的是「' + ESC(b.title || '锦旗') + '」' +
          (b.creator_name ? ' · 赠送人 ' + ESC(b.creator_name) : '') + '</small>' +
        '</div>' +
        '<div class="wall-del-word"><label for="wallDelWord">确认删除请输入「删除」两个字</label>' +
          '<input id="wallDelWord" maxlength="4" autocomplete="off" placeholder="删除"></div>',
      onMount: function () {
        const i = $('wallDelWord');
        if (i) setTimeout(function () { try { i.focus(); } catch (e) {} }, 60);
      },
      buttons: [
        { label: '删除，无法恢复', cls: 'btn btn-danger', onClick: function (close) {
            const input = $('wallDelWord');
            if (((input && input.value) || '').trim() !== '删除') {
              toast('输入「删除」两个字后再点删除', 'err');
              if (input) { try { input.focus(); input.select(); } catch (e) {} }
              return;
            }
            finish(true);
            close();
          } },
        { label: '取消', cls: 'btn btn-secondary', onClick: function (close) { finish(false); close(); } }
      ],
      onClose: function () { finish(false); }
    });
  });
}

async function deleteBanner(b) {
  if (!b || !b.id) return;
  const okd = await confirmBannerDelete(b);
  if (!okd) return;
  try {
    await SB.rpc('banner_delete', { p_id: b.id });
    wallState.rows = wallState.rows.filter(function (x) { return Number(x.id) !== Number(b.id); });
    wallState.changed.delete(Number(b.id));
    toast('锦旗已删除');
    renderWallStage(wallState.rows);
    renderWallStore(wallState.rows);
    updateWallSaveBtn();
    loadBannerWall();
  } catch (e) {
    toast(e.message || '删除失败，再试一次', 'err');
  }
}

function initWall() {
  const modal = $('wallModal');
  const close = $('wallClose');
  if (close) close.addEventListener('click', function () { closeWall(); });
  if (modal) modal.addEventListener('click', function (ev) { if (ev.target === modal) closeWall(); });
  const save = $('wallSave');
  if (save) save.addEventListener('click', async function () {
    if (!wallState.changed.size) { closeWall(true); return; }
    const ok = await saveWallEdits();
    if (!ok) return;
    toast('锦旗墙已保存');
    closeWall(true);
  });
  const master = $('wallDelMaster');
  if (master) master.addEventListener('change', function () {
    const box = $('wallStoreBox');
    if (box) box.classList.toggle('show-del', !!master.checked);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && modal && modal.classList.contains('is-on')) closeWall();
  });
}

function initBanner() {
  const close = $('bannerClose');
  const close2 = $('bannerClose2');
  if (close) close.addEventListener('click', closeBanner);
  if (close2) close2.addEventListener('click', closeBanner);

  const exp = $('bannerExport');
  if (exp) exp.addEventListener('click', function () { exportBanner(exp); });
  const save = $('bannerSave');
  if (save) save.addEventListener('click', function () { saveBanner(save); });

  const sw = $('bannerSwatches');
  if (sw) sw.addEventListener('click', function (ev) {
    const b = ev.target.closest('[data-theme]');
    if (!b) return;
    bannerState.theme = Number(b.dataset.theme) || 0;
    paintBanner();
  });

  const shapes = $('bannerShapes');
  if (shapes) shapes.addEventListener('click', function (ev) {
    const b = ev.target.closest('[data-shape]');
    if (!b) return;
    bannerState.shape = b.dataset.shape;
    paintBanner();
  });

  const em = $('bannerEmojis');
  if (em) em.addEventListener('click', function (ev) {
    const b = ev.target.closest('[data-emoji]');
    if (!b) return;
    bannerNewEl('emoji', b.dataset.emoji);
  });

  const addText = $('bannerAddText');
  if (addText) addText.addEventListener('click', function () {
    bannerNewEl('text', '新文字');
    const t = $('bannerElText');
    if (t) { t.focus(); t.select(); }
  });

  const elText = $('bannerElText');
  if (elText) elText.addEventListener('input', function () {
    const el = bannerSelectedEl();
    if (!el) return;
    el.content = elText.value.slice(0, 40);
    bannerUpdateElDom();
  });

  const elSize = $('bannerElSize');
  if (elSize) elSize.addEventListener('input', function () {
    const el = bannerSelectedEl();
    if (!el) return;
    el.size = Math.round(bannerClamp(elSize.value, 10, 72));
    bannerUpdateElDom();
  });

  const elColor = $('bannerElColor');
  if (elColor) elColor.addEventListener('input', function () {
    const el = bannerSelectedEl();
    if (!el) return;
    el.color = elColor.value;
    bannerUpdateElDom();
  });

  const elRotate = $('bannerElRotate');
  if (elRotate) elRotate.addEventListener('input', function () {
    const el = bannerSelectedEl();
    if (!el) return;
    el.rotate = Math.round(bannerClamp(elRotate.value, -180, 180));
    bannerUpdateElDom();
  });

  const elVertical = $('bannerElVertical');
  if (elVertical) elVertical.addEventListener('change', function () {
    const el = bannerSelectedEl();
    if (!el) return;
    el.vertical = !!elVertical.checked;
    renderBannerCanvas();
  });

  const elDel = $('bannerElDelete');
  if (elDel) elDel.addEventListener('click', function () {
    const el = bannerSelectedEl();
    if (!el) return;
    bannerState.elements = bannerState.elements.filter(function (x) { return x.id !== el.id; });
    bannerState.selected = null;
    renderBannerCanvas();
    renderBannerInspector();
  });

  const modal = $('bannerModal');
  if (modal) modal.addEventListener('click', function (ev) { if (ev.target === modal) closeBanner(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && modal && modal.classList.contains('is-on')) closeBanner();
  });
}

/* ============================================================
 * ④ 上传前核对云端同 UID 的日期 / 远征类型 / 账单名称
 * ============================================================ */
function billDateStr(v) { return String(v || '').slice(0, 10); }

async function preflightUpload(bill) {
  if (!ST.localId) return { action: 'go' };

  let meta = null;
  try {
    const map = await SB.rpc('bill_meta', { p_ids: [ST.localId] });
    meta = map && map[ST.localId];
  } catch (e) {
    // 查不到元信息不拦上传（旧库还没跑 06 SQL 时也能用）
    return { action: 'go' };
  }
  if (!meta) return { action: 'go' };

  const local = {
    bill_date: billDateStr(bill.bill_date),
    raid_type: String(bill.raid_type || '').trim(),
    bill_name: String(bill.bill_name || '').trim()
  };
  const cloud = {
    bill_date: billDateStr(meta.bill_date),
    raid_type: String(meta.raid_type || '').trim(),
    bill_name: String(meta.bill_name || '').trim()
  };

  const diffs = [];
  if (local.bill_date !== cloud.bill_date) diffs.push(['日期', cloud.bill_date || '（空）', local.bill_date || '（空）']);
  if (local.raid_type !== cloud.raid_type) diffs.push(['远征类型', cloud.raid_type || '（空）', local.raid_type || '（空）']);
  if (local.bill_name !== cloud.bill_name) diffs.push(['账单名称', cloud.bill_name || '（空）', local.bill_name || '（空）']);
  if (!diffs.length) return await checkPaidMerge(bill);

  const rows = diffs.map(d =>
    '<tr><td>' + ESC(d[0]) + '</td><td>' + ESC(d[1]) + '</td><td>' + ESC(d[2]) + '</td></tr>'
  ).join('');

  const v = await askUi({
    title: '云端已有这张账单',
    body:
      '<p>云端已有同 UID 的账单（团长：<b>' + ESC(meta.owner_name || '—') + '</b>），但下面这些对不上：</p>' +
      '<table class="ui-diff"><thead><tr><th>项目</th><th>云端</th><th>本地</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="ui-note">继续覆盖 = 用本地这份替换云端内容；另建新账单 = 换一个新 UID 上传，云端旧账单不动。</p>',
    buttons: [
      { label: '另建新账单', value: 'new', cls: 'btn btn-secondary' },
      { label: '继续覆盖', value: 'over', cls: 'btn' },
      { label: '取消上传', value: 'cancel', cls: 'btn btn-secondary' }
    ]
  });

  if (v === 'new') {
    ST.localId = uuid();
    ST.cloudId = null;
    ST.uploadedAt = null;
    ST.cloudDirty = true;
    return { action: 'new' };
  }
  if (v === 'over') return { action: 'go' };
  return { action: 'cancel' };
}

/* ============================================================
 * ① 本地/云端只有打勾不同时：展示差异，让用户决定怎么合
 * ============================================================ */
function paidKey(m) {
  return String(m && m.name || '').toLowerCase() + '|' + String(m && (m.team || m.team_no) || 1);
}

function sameBillContent(bill, d) {
  if (billDateStr(bill.bill_date) !== billDateStr(d.bill_date)) return false;
  if (String(bill.raid_type || '').trim() !== String(d.raid_type || '').trim()) return false;
  if (String(bill.bill_name || '').trim() !== String(d.bill_name || '').trim()) return false;

  const items = d.items || [];
  const bi = bill.items || [];
  if (bi.length !== items.length) return false;
  for (let i = 0; i < items.length; i++) {
    const a = bi[i], b = items[i];
    if (String(a.name || '') !== String(b.name || '')) return false;
    if (num(a.qty) !== num(b.qty)) return false;
    if (Math.abs(num(a.price_gold) - num(b.price_gold)) > 0.0001) return false;
    if (Math.abs(num(a.price_rmb) - num(b.price_rmb)) > 0.0001) return false;
    if ((a.status || 'claim') !== (b.status || 'claim')) return false;
    if ((a.tax_mode || 'none') !== (b.tax_mode || 'none')) return false;
    if ((a.pool || 'general') !== (b.pool || 'general')) return false;
    if (!!a.per_unit !== !!b.per_unit) return false;
  }

  const bm = bill.members || [];
  const dm = (d.members || []).filter(m => m.name || num(m.gold_final) || num(m.rmb_final));
  if (bm.length !== dm.length) return false;
  for (let i = 0; i < dm.length; i++) {
    const a = bm[i], b = dm[i];
    if (String(a.name || '') !== String(b.name || '')) return false;
    if (num(a.gold_final) !== num(b.gold_final)) return false;
    if (num(a.rmb_final) !== num(b.rmb_final)) return false;
  }
  return true;
}

function paidDiffRows(bill, d) {
  const map = new Map((d.members || []).map(m => [paidKey(m), m]));
  const rows = [];
  (bill.members || []).forEach(m => {
    const c = map.get(paidKey(m));
    if (!c) return;
    const lg = !!m.gold_paid, cg = !!c.gold_paid;
    const lr = !!m.rmb_paid, cr = !!c.rmb_paid;
    if (lg === cg && lr === cr) return;
    rows.push({ name: m.name, team: m.team || m.team_no || 1, lg: lg, cg: cg, lr: lr, cr: cr });
  });
  return rows;
}

function paidMark(v) { return v ? '✓' : '—'; }

async function checkPaidMerge(bill) {
  if (!bill.members || !bill.members.length) return { action: 'go' };

  let d = null;
  try {
    d = await SB.rpc('bill_detail', { p_bill_id: ST.localId });
  } catch (e) {
    return { action: 'go' };
  }
  if (!d || !sameBillContent(bill, d)) return { action: 'go' };

  const rows = paidDiffRows(bill, d);
  if (!rows.length) return { action: 'go' };

  const trs = rows.map(r =>
    '<tr><td>' + ESC(r.name || '（未填名字）') + (r.team ? ' <span class="ui-note">第 ' + r.team + ' 队</span>' : '') + '</td>' +
    '<td>本地 ' + paidMark(r.lg) + ' · 云端 ' + paidMark(r.cg) + '</td>' +
    '<td>本地 ' + paidMark(r.lr) + ' · 云端 ' + paidMark(r.cr) + '</td></tr>'
  ).join('');

  const v = await askUi({
    title: '云端和本地只有打勾不同',
    body:
      '<p>其他内容一致，下面这些人的打勾状态两边不一样（可能是你在本地勾了一些、队长在云端勾了一些）：</p>' +
      '<table class="ui-diff"><thead><tr><th>成员</th><th>金币</th><th>人民币</th></tr></thead><tbody>' + trs + '</tbody></table>' +
      '<p class="ui-note">合并 = 两边勾上的都保留；以云端为准 / 以本地为准 = 用其中一边覆盖另一边的打勾。</p>',
    buttons: [
      { label: '合并（推荐）', value: 'merge', cls: 'btn' },
      { label: '以云端为准', value: 'cloud', cls: 'btn btn-secondary' },
      { label: '以本地为准', value: 'local', cls: 'btn btn-secondary' },
      { label: '取消上传', value: 'cancel', cls: 'btn btn-secondary' }
    ]
  });

  if (v === 'merge' || v === 'cloud' || v === 'local') {
    return { action: 'go', adjust: { target: v, detail: d } };
  }
  return { action: 'cancel' };
}

function mergePaid(bill, d) {
  const map = new Map((d.members || []).map(m => [paidKey(m), m]));
  (bill.members || []).forEach(m => {
    const c = map.get(paidKey(m));
    if (!c) return;
    m.gold_paid = !!m.gold_paid || !!c.gold_paid;
    m.rmb_paid = !!m.rmb_paid || !!c.rmb_paid;
  });
  return bill;
}

function useCloudPaid(bill, d) {
  const map = new Map((d.members || []).map(m => [paidKey(m), m]));
  (bill.members || []).forEach(m => {
    const c = map.get(paidKey(m));
    if (!c) return;
    m.gold_paid = !!c.gold_paid;
    m.rmb_paid = !!c.rmb_paid;
  });
  return bill;
}

/* 以本地为准：把云端多勾的取消掉（只对差异项，几个请求）
 * 必须在 bill_save 之前调，member_id 还是云端的旧 id */
async function cancelCloudExtras(bill, d) {
  const map = new Map((bill.members || []).map(m => [paidKey(m), m]));
  let n = 0;
  for (const c of (d.members || [])) {
    const m = map.get(paidKey(c));
    if (!m) continue;
    if (c.gold_paid && !m.gold_paid) {
      await SB.rpc('bill_set_paid', {
        p_bill_id: ST.localId, p_member_id: c.id, p_field: 'gold', p_value: false, p_code: ''
      });
      n++;
    }
    if (c.rmb_paid && !m.rmb_paid) {
      await SB.rpc('bill_set_paid', {
        p_bill_id: ST.localId, p_member_id: c.id, p_field: 'rmb', p_value: false, p_code: ''
      });
      n++;
    }
  }
  return n;
}

function applyPaidToForm(members) {
  let rows = [];
  if (typeof appMode !== 'undefined' && appMode === 'house') {
    let body = null;
    try { body = resultTableBody; } catch (e) { body = $('resultTableBody'); }
    if (body) rows = $$('tr', body).filter(tr => tr.querySelector('.paid-check'));
  } else if (typeof generalPeopleBody !== 'undefined' && generalPeopleBody) {
    rows = $$('tr.g-person-row', generalPeopleBody);
  }
  rows.forEach((tr, i) => {
    const m = members[i];
    if (!m) return;
    const cbs = tr.querySelectorAll('.paid-check');
    if (cbs[0]) cbs[0].checked = !!m.gold_paid;
    if (cbs[1]) cbs[1].checked = !!m.rmb_paid;
  });
}


/* ============================================================
 * 1. 后端接口
 * ============================================================ */
const SB = (function () {
  const A = window.XSB_AUTH || {};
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
      const err = new Error('网络连不上，检查一下网络或稍后再试');
      err.offline = true;
      throw err;
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error_description || data.hint)) || ('请求失败（HTTP ' + res.status + '）');
      const err = new Error(msg);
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

/* ============================================================
 * 5. 把当前表单收集成一份账单
 * ============================================================ */
function readPaid(tr) {
  const cbs = tr.querySelectorAll('.paid-check');
  return {
    gold: !!(cbs[0] && cbs[0].checked),
    rmb: !!(cbs[1] && cbs[1].checked)
  };
}

function collectItems() {
  return $$('.item-row', itemsContainer).map((row, i) => {
    const st = row.querySelector('.status-switch');
    const tm = row.querySelector('.taxmode-switch');
    const mk = row.querySelector('.milk-switch');
    return {
      name: (row.querySelector('.item-name-input').value || '').trim(),
      qty: num(row.querySelector('.item-quantity-input').value) || 1,
      price_gold: num(row.querySelector('.item-gold-input').value),
      price_rmb: num(row.querySelector('.item-rmb-input').value),
      tax_mode: tm ? (tm.dataset.taxmode === 'face' ? 'face' : (tm.dataset.taxmode === 'none' ? 'none' : 'free')) : 'none',
      status: st && st.dataset.status === 'sell' ? 'sell' : 'claim',
      pool: mk && mk.dataset.milk === '1' ? 'milk' : 'general',
      per_unit: !!(row.querySelector('.item-perunit-tax') && row.querySelector('.item-perunit-tax').checked),
      sort_no: i
    };
  }).filter(x => x.name || x.price_gold || x.price_rmb);
}

function collectBill() {
  const d = $('missionDate');
  const t = $('missionType');
  const base = {
    bill_date: (d && d.value) || today(),
    raid_type: ((t && t.value) || '').trim(),
    bill_name: (($('billName') && $('billName').value) || '').trim().slice(0, 40),
    notice: (($('billNotice') && $('billNotice').value) || '').trim().slice(0, 500),
    mode: (typeof appMode !== 'undefined') ? appMode : 'general',
    pay_mode: (typeof payMode !== 'undefined') ? payMode : 'direct',
    tax_rate: num($('goldRate') && $('goldRate').value) || null,
    remark: '',
    schema_ver: 1,
    items: collectItems(),
    members: [],
    fixed: [],
    result: {}
  };

  if (base.mode === 'general') {
    if (typeof calculateGeneral !== 'function') return null;
    calculateGeneral();
    const r = (typeof currentGeneralResult !== 'undefined') ? currentGeneralResult : null;
    if (!r) return null;

    const trs = $$('tr.g-person-row', generalPeopleBody);
    base.members = trs.map((tr, i) => {
      const p = r.people[i] || {};
      const paid = readPaid(tr);
      return {
        name: (tr.querySelector('.g-name-input').value || '').trim(),
        job: tr.querySelector('.g-job-select').value || '',
        weight: num(tr.querySelector('.g-weight-input').value),
        team: parseInt(tr.dataset.team, 10) || 1,
        leader: tr.dataset.leader === '1',
        chief: tr.dataset.chief === '1',
        gold_final: num(p.gold),
        rmb_final: num(p.rmb),
        gold_paid: paid.gold,
        rmb_paid: paid.rmb
      };
    });

    base.fixed = $$('tr', fixedPeopleBody).map(tr => {
      const paid = readPaid(tr);
      return {
        job: tr.querySelector('.f-job-select').value || '',
        name: (tr.querySelector('.f-name-input').value || '').trim(),
        gold: num(tr.querySelector('.f-gold-input').value),
        rmb: num(tr.querySelector('.f-rmb-input').value),
        note: (tr.querySelector('.f-note-input').value || '').trim(),
        gold_paid: paid.gold,
        rmb_paid: paid.rmb
      };
    });

    base.total_gold = num(r.totalGold);
    base.total_rmb = num(r.totalRmb);
    base.result = {
      netGold: num(r.netGold), netRmb: num(r.netRmb),
      goldTax: num(r.goldTaxTotal),
      fixedGold: num(r.fixedGold), fixedRmb: num(r.fixedRmb),
      generalPoolGold: num(r.generalPoolGold), milkPoolGold: num(r.milkPoolGold),
      teams: (r.teams || []).map(x => ({
        team: x.team, leader: x.leaderName, count: x.count,
        totalG: num(x.totalG), netG: num(x.netG),
        totalR: num(x.totalR), netR: num(x.netR)
      }))
    };
  } else {
    // 家务模式
    if (typeof calculateDistribution === 'function') calculateDistribution();
    const names = (typeof currentPersonNames !== 'undefined') ? currentPersonNames : [];
    const golds = (typeof currentGoldEarnings !== 'undefined') ? currentGoldEarnings : [];
    const rmbs = (typeof currentRmbEarnings !== 'undefined') ? currentRmbEarnings : [];
    let body = null;
    try { body = resultTableBody; } catch (e) { body = $('resultTableBody'); }
    const trs = body ? $$('tr', body).filter(tr => tr.querySelector('.paid-check')) : [];

    base.members = names.map((nm, i) => {
      const paid = trs[i] ? readPaid(trs[i]) : { gold: false, rmb: false };
      return {
        name: nm || ('第' + (i + 1) + '人'),
        job: '', weight: 0, team: 1, leader: false, chief: false,
        gold_final: num(golds[i]), rmb_final: num(rmbs[i]),
        gold_paid: paid.gold, rmb_paid: paid.rmb
      };
    });
    base.total_gold = num(golds.reduce((s, v) => s + num(v), 0));
    base.total_rmb = num(rmbs.reduce((s, v) => s + num(v), 0));
  }

  base.members = base.members.filter(m => m.name || m.gold_final > 0 || m.rmb_final > 0);
  if (!base.members.length && !base.items.length) return null;
  return base;
}

/* ============================================================
 * 6. 把一份账单回填到表单（详情页「编辑这张账单」）
 * ============================================================ */
function applyBill(p, opts) {
  if (!p || typeof p !== 'object') return false;
  opts = opts || {};

  if (p.mode && typeof appMode !== 'undefined' && appMode !== p.mode && typeof setMode === 'function') {
    setMode(p.mode);
  }

  const d = $('missionDate');
  if (d) d.value = p.bill_date || today();
  const t = $('missionType');
  if (t) t.value = p.raid_type || '';
  const bn = $('billName');
  if (bn) bn.value = p.bill_name || '';
  const nt = $('billNotice');
  if (nt) {
    const notice = (typeof p.notice === 'string') ? p.notice
      : ((p.payload && typeof p.payload.notice === 'string') ? p.payload.notice : '');
    nt.value = notice;
  }
  markNoticeTemplateForText();
  const g = $('goldRate');
  if (g) g.value = (p.tax_rate == null ? '' : p.tax_rate);

  // 支付方式
  if (typeof payMode !== 'undefined' && p.pay_mode) {
    payMode = p.pay_mode === 'team' ? 'team' : 'direct';
    $$('#payModeSwitch .pay-opt').forEach(b => b.classList.toggle('active', b.dataset.pay === payMode));
  }

  // 物品
  if (Array.isArray(p.items) && typeof itemsCache !== 'undefined') {
    itemsCache = p.items.map(it => ({
      name: it.name || '',
      qty: it.qty != null ? String(it.qty) : '1',
      gold: it.price_gold ? String(it.price_gold) : '',
      rmb: it.price_rmb ? String(it.price_rmb) : '',
      perUnit: !!(it.per_unit || it.perUnit),   // 云端字段是 per_unit，本地缓存是 perUnit
      status: it.status === 'sell' ? 'sell' : 'claim',
      taxMode: it.tax_mode === 'none' ? 'none' : (it.tax_mode === 'face' ? 'face' : 'free'),
      unionTax: false,
      milk: it.pool === 'milk',
      templateName: ''
    }));
    if (typeof rebuildItems === 'function') rebuildItems();
  }

  // 人员
  if (Array.isArray(p.members) && typeof generalPeopleCache !== 'undefined' && p.mode !== 'house') {
    generalPeopleCache = p.members.map(m => ({
      job: m.job || '',
      name: m.name || '',
      weight: m.weight != null ? m.weight : 1,
      team: m.team || 1,
      leader: !!m.leader,
      chief: !!m.chief
    }));
    // 勾选状态按「名字 + 列」写回本地，让编辑页显示一致
    p.members.forEach(m => {
      const nm = m.name || '';
      try {
        localStorage.setItem('xsb_paid_g0_' + nm, m.gold_paid ? '1' : '0');
        localStorage.setItem('xsb_paid_g1_' + nm, m.rmb_paid ? '1' : '0');
      } catch (e) {}
    });
    if (typeof rebuildGeneralPeople === 'function') rebuildGeneralPeople();
  }

  // 固定工资人员
  if (Array.isArray(p.fixed) && typeof fixedPeopleCache !== 'undefined') {
    fixedPeopleCache = p.fixed.map(f => ({
      job: f.job || '', name: f.name || '',
      gold: f.gold || '', rmb: f.rmb || '', note: f.note || ''
    }));
    p.fixed.forEach(f => {
      const nm = f.name || '';
      try {
        localStorage.setItem('xsb_paid_f0_' + nm, f.gold_paid ? '1' : '0');
        localStorage.setItem('xsb_paid_f1_' + nm, f.rmb_paid ? '1' : '0');
      } catch (e) {}
    });
    if (typeof rebuildGeneralPeople === 'function') rebuildGeneralPeople();
  }

  if (typeof calculateGeneral === 'function') calculateGeneral();
  if (typeof calculateDistribution === 'function') calculateDistribution();

  ST.localId = p.public_id || p.id || ST.localId;
  ST.cloudId = p.public_id || p.id || ST.cloudId;
  ST.uploadedAt = p.updated_at || null;
  ST.ownerName = p.owner_name || '';
  ST.dirty = false;
  // 从云端载入 / 刚上传的才算同步；恢复本地草稿时要由调用方判断
  ST.cloudDirty = !!opts.cloudDirty;
  renderBillState();
  renderSaveBtn();
  return true;
}

/* ============================================================
 * 7. 编辑页状态条
 * ============================================================ */
/* 编辑页底部「在查询页打开」：有改动没上传时先用自绘弹窗提醒（G6） */
async function openCurrentBillInQuery() {
  if (!ST.cloudId) return;
  if (ST.cloudDirty) {
    const choice = await askUi({
      title: '还有改动没上传',
      body: '<p>现在去查询页，看到的还是云端上一版。</p>' +
        '<p class="ui-note">队友也还看不到这次改动。</p>',
      buttons: [
        { label: '取消', cls: 'btn btn-secondary', value: null },
        { label: '只看云端旧版', cls: 'btn btn-secondary', value: 'old' },
        { label: '上传后再打开', cls: 'btn', value: 'upload' }
      ]
    });
    if (!choice) return;
    if (choice === 'upload') {
      await saveAndUpload();
      if (ST.cloudDirty) return;   // 上传失败就别跳了
    }
  }
  switchPane('query');
  openBill(ST.cloudId);
}

function renderBillState() {
  const box = $('billState');
  if (!box) return;
  const parts = [];
  if (ST.localId) {
    parts.push('<span class="chip">本地草稿 ' + ESC(ST.localId.slice(0, 8)) + '</span>');
  }
  if (ST.cloudId) {
    if (ST.cloudDirty) {
      parts.push('<span class="chip warn">云端是上一版 · 这次改动还没传</span>');
    } else {
      parts.push('<span class="chip ok">已上传 · ' + ESC(shortTime(ST.uploadedAt)) + '</span>');
    }
    parts.push('<button type="button" class="auth-mini" id="bsNewBtn" style="padding:4px 11px;">新建一张空白账单</button>');
  } else if (ST.localId) {
    parts.push('<span class="chip warn">还没上传 · 队友暂时查不到</span>');
    parts.push('<button type="button" class="auth-mini" id="bsNewBtn" style="padding:4px 11px;">新建一张空白账单</button>');
  }

  // 「在查询页打开」不在顶部状态条里，而是放在编辑页底部操作栏
  const openBtn = $('bsOpenBtn');
  if (openBtn) {
    openBtn.hidden = !ST.cloudId;
    openBtn.onclick = ST.cloudId ? openCurrentBillInQuery : null;
    if (window.hydrateIcons) hydrateIcons(openBtn);
  }
  const actionBar = $('actionButtons');
  if (actionBar) actionBar.classList.toggle('has-open', !!ST.cloudId);

  if (!parts.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = '';
  box.innerHTML = parts.join('');
  if (window.hydrateIcons) hydrateIcons(box);

  const newBtn = $('bsNewBtn');
  if (newBtn) newBtn.addEventListener('click', () => newBlankBill());
}

/* 当前这张账单是否「安全」—— 没有没保存的改动
 * 不安全的情况：改了东西但自动保存还没落盘（dirty），或者有内容却从没存过 */
function hasContent() {
  try {
    const anyItem = $$('.item-row', itemsContainer).some(r => {
      const n = r.querySelector('.item-name-input');
      const g = r.querySelector('.item-gold-input');
      const m = r.querySelector('.item-rmb-input');
      return (n && n.value.trim()) || num(g && g.value) || num(m && m.value);
    });
    const anyPerson = $$('tr.g-person-row', generalPeopleBody).some(r => {
      const n = r.querySelector('.g-name-input');
      return n && n.value.trim();
    });
    const anyFixed = $$('tr', fixedPeopleBody).some(r => {
      const n = r.querySelector('.f-name-input');
      return n && n.value.trim();
    });
    return anyItem || anyPerson || anyFixed;
  } catch (e) { return false; }
}

function isWorkSafe() {
  if (ST.dirty) return false;          // 有改动还没保存
  if (!ST.localId) return !hasContent(); // 有内容却没存过
  return true;
}

function queryLink(id) {
  const base = location.origin + location.pathname;
  return base + (id ? ('?bill=' + encodeURIComponent(id)) : '');
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
  return new Promise((res, rej) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); res();
    } catch (e) { rej(e); }
  });
}

function newBlankBill(skipConfirm) {
  if (!skipConfirm && !isWorkSafe()) {
    const why = ST.dirty
      ? '这张账单刚改过，还没存到本地（大约 1 秒后才会自动存）。'
      : '这张账单还没保存过。';
    if (!confirm(why + '\n\n新建一张空白账单，这些内容就找不回来了。\n\n确定新建吗？')) return;
  }
  ST.localId = null; ST.cloudId = null; ST.uploadedAt = null; ST.dirty = false; ST.cloudDirty = false;
  if (typeof generalPeopleCache !== 'undefined') generalPeopleCache = [];
  if (typeof fixedPeopleCache !== 'undefined') fixedPeopleCache = [];
  if (typeof itemsCache !== 'undefined') itemsCache = [];
  if (typeof rebuildItems === 'function') rebuildItems();
  if (typeof rebuildGeneralPeople === 'function') rebuildGeneralPeople();
  const t = $('missionType'); if (t) t.value = '';
  const bn = $('billName'); if (bn) bn.value = '';
  const g = $('goldRate'); if (g) g.value = '';
  const d = $('missionDate'); if (d) d.value = today();
  const nta = $('billNotice'); if (nta) nta.value = '';
  selectedNoticeTplId = null;
  renderBillNoticeTemplates();
  applyDefaultNoticeTemplate();
  if (typeof calculateGeneral === 'function') calculateGeneral();
  renderBillState(); renderSaveBtn();
  toast('已新建空白账单');
}

/* ============================================================
 * 8. 保存 / 上传
 * ============================================================ */
let saveTimer = null;
/* 轻量表单快照：只读 DOM，不触发重算。用来兜底发现「没冒泡上来」的改动 */
function formSnapshot() {
  try {
    const parts = [];
    $$('.item-row', itemsContainer).forEach(r => {
      const q = (sel) => { const el = r.querySelector(sel); return el ? (el.value !== undefined ? el.value : '') : ''; };
      const ds = (sel, attr) => { const el = r.querySelector(sel); return el && el.dataset ? (el.dataset[attr] || '') : ''; };
      parts.push([q('.item-name-input'), q('.item-quantity-input'), q('.item-gold-input'), q('.item-rmb-input'),
                  ds('.status-switch', 'status'), ds('.taxmode-switch', 'taxmode'), ds('.milk-switch', 'milk')].join('|'));
    });
    $$('tr.g-person-row', generalPeopleBody).forEach(r => {
      const q = (sel) => { const el = r.querySelector(sel); return el ? el.value : ''; };
      parts.push([q('.g-name-input'), q('.g-job-select'), q('.g-weight-input'),
                  r.dataset.team || '', r.dataset.leader || '', r.dataset.chief || ''].join('|'));
    });
    $$('tr', fixedPeopleBody).forEach(r => {
      const n = r.querySelector('.f-name-input');
      if (!n) return;
      parts.push([n.value, r.querySelector('.f-gold-input').value, r.querySelector('.f-rmb-input').value].join('|'));
    });
    const md = $('missionDate'), mt = $('missionType'), gr = $('goldRate'), bnm = $('billName'), nt = $('billNotice');
    parts.push([md ? md.value : '', mt ? mt.value : '', bnm ? bnm.value : '', gr ? gr.value : '',
                nt ? nt.value : '', (typeof payMode !== 'undefined' ? payMode : '')].join('|'));
    return parts.join('\n');
  } catch (e) { return ''; }
}

function markDirty() {
  ST.dirty = true;
  ST.cloudDirty = true;   // 只要改过，云端就跟本地不一样了
  renderSaveBtn();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autoSaveLocal, 1200);
}

async function autoSaveLocal() {
  const bill = collectBill();
  if (!bill) return;
  if (!ST.localId) ST.localId = uuid();
  const rec = {
    localId: ST.localId,
    cloudId: ST.cloudId,
    uploadedAt: ST.uploadedAt,   // 上次成功上传的时刻，用来判断草稿有没有比云端新
    updatedAt: Date.now(),
    bill
  };
  await Store.put(rec);
  await Store.metaPut('lastBillId', ST.localId);   // 记下这次草稿，下次打开能找回
  ST.dirty = false;         // 本地存好了
  // cloudDirty 不能清 —— 云端还是旧版
  renderSaveBtn();
  renderBillState();
}

/* 把账单写一份到用户选的文件夹（不弹窗、不报错，失败就算了） */
async function saveLocalCopy(bill) {
  if (!bill) return false;
  const h = await ensureFolder(false);
  if (!h) return false;
  if (!ST.localId) ST.localId = uuid();
  const name = billFileName(bill, ST.localId);
  const payload = {
    schema: 1,
    localId: ST.localId,
    cloudId: ST.cloudId || null,
    savedAt: Date.now(),
    bill: Object.assign({ public_id: ST.localId }, bill)
  };
  try {
    const fh = await h.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(payload, null, 2));
    await w.close();
    renderFolderName();
    updateFolderBtn();
    return true;
  } catch (e) {
    console.warn('[backup]', e);
    return false;
  }
}

/* 第一次上传前问一次：要不要绑定备份文件夹 */
async function maybeAskBackupFolder() {
  if (await ensureFolder(false)) return true;          // 已经绑过了
  let asked = '';
  try { asked = localStorage.getItem('xsb_ask_backup') || ''; } catch (e) {}
  if (asked === 'no') return false;                    // 之前拒绝过，不再烦他
  if (!window.showDirectoryPicker) return false;       // 浏览器不支持，跳过
  if (navigator.webdriver || /noblock/.test(location.search)) return false;   // 自动化测试里不弹系统对话框

  const want = confirm(
    '要不要顺便绑定一个本地备份文件夹？\n\n' +
    '绑定之后，每次点「上传云端」都会自动在本地也存一份 json。\n' +
    '（云端是测试版，暂时没有容灾备份，自己多留一份更稳。）'
  );
  if (!want) {
    try { localStorage.setItem('xsb_ask_backup', 'no'); } catch (e) {}
    return false;
  }
  // 系统选目录对话框在无头环境里可能永远不返回，加个超时兜底
  const h = await Promise.race([
    pickLocalFolder().catch(() => null),
    new Promise(r => setTimeout(() => r(null), 2500))
  ]);
  if (h) { try { localStorage.removeItem('xsb_ask_backup'); } catch (e) {} }
  return !!h;
}

async function saveAndUpload() {
  const btn = $('saveAndUploadBtn');
  if (btn && btn.disabled) return;

  let bill = collectBill();
  if (!bill) { toast('还没有可保存的内容，先填物品和人员', 'err'); return; }

  const online = Auth.isOn();
  if (btn) busy(btn, true, online ? '上传中…' : '保存中…');

  try {
    if (!ST.localId) ST.localId = uuid();

    // 1) 本地一定先存
    const rec = { localId: ST.localId, cloudId: ST.cloudId, uploadedAt: ST.uploadedAt, updatedAt: Date.now(), bill };
    await Store.put(rec);
    ST.dirty = false;

    if (!online) {
      renderBillState(); renderSaveBtn();
      toast('内容已存在本机。登录后才能上传给队友查');
      openAuth('login');
      return;
    }

    // 上传前问一次要不要绑定备份文件夹（问过就不再烦）
    await maybeAskBackupFolder();

    // ④ 云端同 UID 但日期/远征类型/账单名称对不上 → 让用户选覆盖还是另建
    const pre = await preflightUpload(bill);
    if (pre.action === 'cancel') {
      toast('已取消上传，改动还在本机');
      return;
    }
    if (pre.action === 'new') {
      await Store.put({ localId: ST.localId, cloudId: null, uploadedAt: null, updatedAt: Date.now(), bill });
      toast('已换新 UID，云端旧账单不会被覆盖');
    }

    // ① 打勾差异：按用户选择先合并 / 覆盖（以本地为准要先取消云端多勾的）
    if (pre.adjust) {
      if (pre.adjust.target === 'merge') bill = mergePaid(bill, pre.adjust.detail);
      else if (pre.adjust.target === 'cloud') bill = useCloudPaid(bill, pre.adjust.detail);
      else if (pre.adjust.target === 'local') await cancelCloudExtras(bill, pre.adjust.detail);
    }

    // 2) 上传
    const payload = Object.assign({}, bill, { public_id: ST.localId });
    const res = await SB.rpc('bill_save', { p: payload });
    if (!res || !res.ok) throw new Error('上传失败');

    ST.cloudId = res.id;
    ST.uploadedAt = res.updated_at;
    ST.cloudDirty = false;
    await Store.put({ localId: ST.localId, cloudId: res.id, uploadedAt: res.updated_at, updatedAt: Date.now(), bill });
    await Store.metaPut('lastBillId', ST.localId);

    // 合并 / 覆盖打勾后，把最终状态刷回编辑页，避免界面还显示旧勾
    if (pre.adjust) {
      applyPaidToForm(bill.members);
      await autoSaveLocal();
      ST.cloudDirty = false;
    }

    // 顺带存一份到本地文件夹（绑过才存）
    const backedUp = await saveLocalCopy(bill);

    renderBillState(); renderSaveBtn();
    const left = (res.unsettled_gold || 0) + (res.unsettled_rmb || 0);
    // 没有金额可结的空账单别说「全部已结清」
    const noAmount = billHasNoAmount(bill);
    toast('已上传' + (backedUp ? '，本地也存了一份' : '') +
          '。现在队友可以在「查询账单」里查到了' + ((left || noAmount) ? '' : '（全部已结清）'));
  } catch (e) {
    console.error('[bill_save]', e);
    toast(e.message || '上传失败，本地已保存', 'err');
    // 401/过期 → 引导重新登录
    if (e.status === 401 || /JWT|jwt|token/i.test(e.message || '')) {
      if (window.XSB_AUTH) XSB_AUTH.dropToken();
      renderAuthBar();
      openAuth('login');
    }
  } finally {
    if (btn) busy(btn, false);
    renderSaveBtn();
  }
}

/* ============================================================
 * 9. 详情页
 * ============================================================ */
const BM_CHECKIN_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M12 14v3l2 1"/></svg>';
const BM_NOTICE_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>';

let detailCheckinState = null;
let noticeTemplates = null;       // null = 还没读；[] = 没有模板
let selectedNoticeTplId = null;   // 编辑页当前选中的模板（只用于高亮）
let noticeTplMenuOpen = false;    // 编辑页公告模板选择面板是否展开
let noticeModalMode = 'bill';     // bill = 写本账单公告；templates = 只管模板
let noticeModalBillId = '';
let noticeReturnFocus = null;
let noticeTplEditId = null;       // 正在编辑的模板 id；null = 新增

function checkinDurationMin(c) {
  const n = Number(c && c.duration_min);
  return (n > 0) ? n : 60;
}

function checkinLeftText(ms) {
  const mins = Math.floor(Math.max(0, ms) / 60000);
  if (mins < 1) return '不到 1 分钟';
  if (mins < 60) return mins + ' 分钟';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) return h + ' 小时' + (m ? ' ' + m + ' 分钟' : '');
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return d + ' 天' + (rh ? ' ' + rh + ' 小时' : '');
}

function checkinStatusInfo(c, nowMs) {
  if (!c || !c.checkin_at) return null;
  const start = new Date(c.checkin_at).getTime();
  if (isNaN(start)) return null;
  const end = start + checkinDurationMin(c) * 60000;
  const now = (typeof nowMs === 'number') ? nowMs : Date.now();
  if (now < start) {
    const t = checkinLeftText(start - now);
    return { cls: 'is-before', label: '未开始',
      aux: (t === '不到 1 分钟' ? '还有不到 1 分钟' : '还有 ' + t) + '开始' };
  }
  if (now < end) {
    const t = checkinLeftText(end - now);
    return { cls: 'is-now', label: '团长正在结账',
      aux: (t === '不到 1 分钟' ? '还有不到 1 分钟' : '还有 ' + t) + '结束' };
  }
  return { cls: 'is-after', label: '已结束', aux: '' };
}

function checkinRangeText(c) {
  const start = new Date(c && c.checkin_at);
  if (isNaN(start)) return '';
  const end = new Date(start.getTime() + checkinDurationMin(c) * 60000);
  const day = d => (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEK_CN[d.getDay()];
  const hm = d => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const sameDay = start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() && start.getDate() === end.getDate();
  return day(start) + ' ' + hm(start) + ' – ' + (sameDay ? hm(end) : day(end) + ' ' + hm(end));
}

/* 详情顶部：下次结账时间段。标题行（图标+标题+按钮）/ 时间地点 / 状态+剩余时间；
 * 没设置过时显示「未安排」；只有账单主人（且已认证）有设置入口。 */
function checkinStripHtml(d, c) {
  const has = !!(c && c.checkin_at && !isNaN(new Date(c.checkin_at).getTime()));
  const certified = (c && Object.prototype.hasOwnProperty.call(c, 'is_certified'))
    ? !!c.is_certified : !!(d && d.owner_certified);
  const canSet = !!(d && d.is_owner) && certified;
  let state = '<span class="bm-checkin-state"><span class="bm-checkin-empty">未安排</span></span>';
  let info = '';
  if (has) {
    const st = checkinStatusInfo(c) || { cls: 'is-before', label: '未开始', aux: '' };
    const place = String(c.place || '').trim() || '地点待定';
    state = '<span class="bm-checkin-state">' +
      '<span class="bm-checkin-status ' + st.cls + '">' + ESC(st.label) + '</span>' +
      '<span class="bm-checkin-aux"' + (st.aux ? '' : ' hidden') + '>' + ESC(st.aux || '') + '</span>' +
      '</span>';
    info = '<span class="bm-checkin-info">' +
      '<span class="bm-checkin-when">' + ESC(checkinRangeText(c)) + '</span>' +
      '<span class="bm-checkin-dot" aria-hidden="true">·</span>' +
      '<span class="bm-checkin-place">' + ESC(place) + '</span>' +
      '</span>';
  }
  const btn = canSet
    ? '<button type="button" class="bm-tool-btn bm-checkin-btn" id="bmCheckinBtn" title="设置下次结账时间段" aria-label="' +
      (has ? '修改下次结账时间段' : '设置下次结账时间段') + '">' + (has ? '修改' : '设置') + '</button>'
    : '';
  return '<span class="bm-checkin-head">' +
      '<span class="bm-checkin-ico" aria-hidden="true">' + BM_CHECKIN_ICO + '</span>' +
      '<span class="bm-checkin-k">下次结账时间段</span>' + btn +
    '</span>' +
    '<span class="bm-checkin-body">' + info + state + '</span>';
}

function paintDetailCheckin(d, c) {
  const box = $('bmCheckin');
  if (!box) return;
  detailCheckinState = (c && c.checkin_at) ? c : null;
  box.innerHTML = checkinStripHtml(d, c);
  box.hidden = false;
  const btn = box.querySelector('#bmCheckinBtn');
  if (btn) btn.addEventListener('click', () => openCheckinModal(btn));
}

function loadDetailCheckin(d) {
  const box = $('bmCheckin');
  if (!box) return;
  detailCheckinState = null;
  if (!d || !d.owner_uid) { paintDetailCheckin(d, null); return; }
  const billId = d.id;
  SB.rpc('leader_get_checkin', { p_uid: d.owner_uid }).then(c => {
    if (!ST.bill || ST.bill.id !== billId) return;
    paintDetailCheckin(d, c);
  }).catch(() => {
    if (!ST.bill || ST.bill.id !== billId) return;
    paintDetailCheckin(d, null);
  });
}

function updateDetailCheckinStatus() {
  if (!ST.bill || !detailCheckinState) return;
  const box = $('bmCheckin');
  if (!box) return;
  const st = checkinStatusInfo(detailCheckinState);
  if (!st) return;
  const badge = box.querySelector('.bm-checkin-status');
  if (badge) {
    badge.className = 'bm-checkin-status ' + st.cls;
    badge.textContent = st.label;
  }
  const aux = box.querySelector('.bm-checkin-aux');
  if (aux) {
    aux.textContent = st.aux || '';
    aux.hidden = !st.aux;
  }
}

/* ============================================================
 * 团长公告：详情展示 / 写本账单公告 / 公告模板
 * ============================================================ */
function noticeTextOf(d) {
  return (d && d.payload && typeof d.payload.notice === 'string') ? d.payload.notice : '';
}

async function loadNoticeTemplates(force) {
  if (!Auth.isOn()) { noticeTemplates = []; return []; }
  if (noticeTemplates && !force) return noticeTemplates;
  try {
    const rows = await SB.rpc('leader_notice_templates', {});
    noticeTemplates = Array.isArray(rows) ? rows : [];
  } catch (e) {
    console.warn('[leader_notice_templates]', e);
    if (!noticeTemplates) noticeTemplates = [];
  }
  return noticeTemplates;
}

function markNoticeTemplateForText() {
  const ta = $('billNotice');
  const text = ta ? String(ta.value || '').trim() : '';
  const hit = text ? (noticeTemplates || []).find(t => String(t.content || '').trim() === text) : null;
  selectedNoticeTplId = hit ? String(hit.id) : null;
  renderBillNoticeTemplates();
}

function renderBillNoticeTemplates() {
  const box = $('billNoticeTpls');
  if (!box) return;
  const toggle = $('billNoticeTplBtn');
  const authed = Auth.isOn();
  if (toggle) {
    toggle.hidden = !authed;
    toggle.setAttribute('aria-expanded', (authed && noticeTplMenuOpen) ? 'true' : 'false');
  }
  if (!authed) {
    noticeTplMenuOpen = false;
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const list = noticeTemplates || [];
  let html = '';
  if (!list.length) {
    html = '<div class="notice-tpl-empty">还没有公告模板</div>';
  } else {
    html = list.map(t => {
      const raw = String(t.content || '').replace(/\s+/g, ' ').trim();
      const chars = Array.from(raw);
      const label = (chars.length > 60 ? chars.slice(0, 60).join('') + '…' : raw) || '（空模板）';
      return '<button type="button" class="notice-tpl-opt' +
        (selectedNoticeTplId === String(t.id) ? ' is-active' : '') +
        '" data-id="' + ESC(t.id) + '" title="' + ESC(t.content || '') + '">' +
        '<span class="notice-tpl-opt-text">' + ESC(label) + '</span>' +
        (t.is_default ? '<span class="ntc-def">默认</span>' : '') +
        '</button>';
    }).join('');
  }
  html += '<button type="button" class="notice-tpl-manage" data-notice-tpl-manage="1">管理模板</button>';
  box.innerHTML = html;
  box.hidden = !noticeTplMenuOpen;

  $$('.notice-tpl-opt', box).forEach(btn => btn.addEventListener('click', () => {
    const t = list.find(x => String(x.id) === btn.dataset.id);
    if (!t) return;
    const ta = $('billNotice');
    if (!ta) return;
    ta.value = t.content || '';
    selectedNoticeTplId = String(t.id);
    noticeTplMenuOpen = false;
    renderBillNoticeTemplates();
    markDirty();
    try { ta.focus({ preventScroll: true }); } catch (e) { try { ta.focus(); } catch (e2) {} }
  }));

  const manage = box.querySelector('[data-notice-tpl-manage]');
  if (manage) manage.addEventListener('click', () => {
    noticeTplMenuOpen = false;
    renderBillNoticeTemplates();
    openNoticeModal({ mode: 'templates', trigger: toggle || manage });
  });
}

/* 空白新账单：自动选中默认模板并填进公告框；已有内容 / 已有账单不覆盖 */
async function applyDefaultNoticeTemplate() {
  const ta = $('billNotice');
  if (!ta) return;
  if (ST.localId || ST.cloudId) { markNoticeTemplateForText(); return; }
  if ((ta.value || '').trim()) { markNoticeTemplateForText(); return; }
  if (!Auth.isOn()) { selectedNoticeTplId = null; renderBillNoticeTemplates(); return; }
  const list = await loadNoticeTemplates();
  if (!ST.localId && !ST.cloudId && !(ta.value || '').trim()) {
    const def = list.find(t => t.is_default);
    if (def) {
      ta.value = def.content || '';
      selectedNoticeTplId = String(def.id);
    } else {
      selectedNoticeTplId = null;
    }
  }
  renderBillNoticeTemplates();
}

function paintDetailNotice(d) {
  const box = $('bmNotice');
  if (!box) return;
  const notice = noticeTextOf(d);
  const canEdit = !!(d && d.is_owner);
  const btn = canEdit
    ? '<button type="button" class="bm-tool-btn" id="bmNoticeBtn" title="' +
      (notice ? '编辑团长公告' : '写团长公告') + '">' + (notice ? '编辑' : '写公告') + '</button>'
    : '';
  box.innerHTML =
    '<span class="bm-notice-head">' +
      '<span class="bm-notice-ico" aria-hidden="true">' + BM_NOTICE_ICO + '</span>' +
      '<span class="bm-notice-k">团长公告</span>' + btn +
    '</span>' +
    '<span class="bm-notice-body">' +
      (notice
        ? '<span class="bm-notice-text">' + ESC(notice) + '</span>'
        : '<span class="bm-notice-empty">' + (canEdit ? '还没有公告' : '暂无公告') + '</span>') +
    '</span>';
  box.hidden = false;
  const b = box.querySelector('#bmNoticeBtn');
  if (b) b.addEventListener('click', () => openNoticeModal({ mode: 'bill', billId: d.id, trigger: b }));
}

function setNoticeMsg(text, isErr) {
  const el = $('noticeMsg');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'chk-msg' + (isErr ? ' is-err' : '');
}

function resetNoticeTplEditor() {
  noticeTplEditId = null;
  const box = $('noticeTplEdit');
  if (box) box.hidden = true;
  const ta = $('noticeTplText');
  if (ta) ta.value = '';
  const cb = $('noticeTplDefault');
  if (cb) cb.checked = false;
  const save = $('noticeTplSave');
  if (save) save.textContent = '保存模板';
}

function newNoticeTemplate() {
  resetNoticeTplEditor();
  const box = $('noticeTplEdit');
  if (box) box.hidden = false;
  setNoticeMsg('');
  const ta = $('noticeTplText');
  if (ta) {
    try { ta.focus({ preventScroll: true }); } catch (e) { try { ta.focus(); } catch (e2) {} }
    try { ta.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
}

function editNoticeTemplate(id) {
  const t = (noticeTemplates || []).find(x => String(x.id) === String(id));
  if (!t) return;
  noticeTplEditId = String(t.id);
  const box = $('noticeTplEdit');
  if (box) box.hidden = false;
  const ta = $('noticeTplText');
  if (ta) {
    ta.value = t.content || '';
    try { ta.focus({ preventScroll: true }); } catch (e) { try { ta.focus(); } catch (e2) {} }
    try { ta.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
  const cb = $('noticeTplDefault');
  if (cb) cb.checked = !!t.is_default;
  const save = $('noticeTplSave');
  if (save) save.textContent = '保存修改';
  setNoticeMsg('');
}

function renderNoticeTplList() {
  const box = $('noticeTplList');
  if (!box) return;
  const list = noticeTemplates || [];
  if (!list.length) {
    box.innerHTML = '<div class="cert-empty">还没有公告模板，点「新增模板」写一段</div>';
    return;
  }
  box.innerHTML = list.map(t => {
    const id = String(t.id);
    let ops = '';
    if (noticeModalMode === 'bill') {
      ops += '<button type="button" class="cert-mini" data-tpl-use="' + ESC(id) + '">填入</button>';
    }
    ops += '<button type="button" class="cert-mini" data-tpl-def="' + ESC(id) + '">' +
      (t.is_default ? '取消默认' : '设为默认') + '</button>';
    ops += '<button type="button" class="cert-mini" data-tpl-edit="' + ESC(id) + '">编辑</button>';
    ops += '<button type="button" class="cert-mini danger" data-tpl-del="' + ESC(id) + '">删除</button>';
    return '<div class="notice-tpl-item" data-tpl="' + ESC(id) + '">' +
      '<div class="notice-tpl-content">' +
        (t.is_default ? '<span class="notice-tpl-badge">默认</span>' : '') + ESC(t.content || '') +
      '</div>' +
      '<div class="notice-tpl-ops">' + ops + '</div>' +
    '</div>';
  }).join('');

  $$('[data-tpl-use]', box).forEach(btn => btn.addEventListener('click', () => {
    const t = list.find(x => String(x.id) === btn.dataset.tplUse);
    if (!t) return;
    const ta = $('noticeText');
    if (ta) {
      ta.value = t.content || '';
      try { ta.focus({ preventScroll: true }); } catch (e) { try { ta.focus(); } catch (e2) {} }
    }
    setNoticeMsg('已填入，改好后点「保存公告」');
  }));
  $$('[data-tpl-def]', box).forEach(btn => btn.addEventListener('click', () => {
    const t = list.find(x => String(x.id) === btn.dataset.tplDef);
    if (!t) return;
    setNoticeTemplateDefault(t, !t.is_default, btn);
  }));
  $$('[data-tpl-edit]', box).forEach(btn => btn.addEventListener('click', () => {
    editNoticeTemplate(btn.dataset.tplEdit);
  }));
  $$('[data-tpl-del]', box).forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.tplDel;
    if (btn.dataset.armed === '1') {
      if (btn._armTimer) clearTimeout(btn._armTimer);
      deleteNoticeTemplate(id, btn);
      return;
    }
    btn.dataset.armed = '1';
    btn.classList.add('is-armed');
    btn.textContent = '确认删除';
    btn._armTimer = setTimeout(() => {
      btn.dataset.armed = '';
      btn.classList.remove('is-armed');
      btn.textContent = '删除';
    }, 3000);
  }));
}

async function setNoticeTemplateDefault(t, wantDefault, btn) {
  if (!!t.is_default === !!wantDefault) return;
  if (btn) btn.disabled = true;
  try {
    await SB.rpc('leader_notice_template_save', {
      p_id: Number(t.id),
      p_content: t.content,
      p_is_default: !!wantDefault
    });
    await loadNoticeTemplates(true);
    renderNoticeTplList();
    markNoticeTemplateForText();
    setNoticeMsg(wantDefault ? '已设为默认模板' : '已取消默认模板');
  } catch (e) {
    setNoticeMsg(e.message || '保存失败', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function deleteNoticeTemplate(id, btn) {
  if (btn) btn.disabled = true;
  try {
    await SB.rpc('leader_notice_template_delete', { p_id: Number(id) });
    await loadNoticeTemplates(true);
    if (noticeTplEditId === String(id)) resetNoticeTplEditor();
    renderNoticeTplList();
    markNoticeTemplateForText();
    setNoticeMsg('模板已删除');
  } catch (e) {
    if (btn) btn.disabled = false;
    setNoticeMsg(e.message || '删除失败', true);
  }
}

async function saveNoticeTemplate(btn) {
  const ta = $('noticeTplText');
  const text = ta ? String(ta.value || '').trim() : '';
  const isDef = !!($('noticeTplDefault') && $('noticeTplDefault').checked);
  if (!text) { setNoticeMsg('模板内容不能为空', true); return; }
  if (Array.from(text).length > 500) { setNoticeMsg('模板内容最多 500 字', true); return; }
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
  let saved = false;
  try {
    await SB.rpc('leader_notice_template_save', {
      p_id: noticeTplEditId ? Number(noticeTplEditId) : null,
      p_content: text,
      p_is_default: isDef
    });
    saved = true;
    await loadNoticeTemplates(true);
    renderNoticeTplList();
    resetNoticeTplEditor();
    markNoticeTemplateForText();
    setNoticeMsg('模板已保存');
  } catch (e) {
    setNoticeMsg(e.message || '保存失败', true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = saved ? '保存模板' : old;
    }
  }
}

async function saveBillNotice(btn) {
  const ta = $('noticeText');
  const text = ta ? String(ta.value || '').trim() : '';
  if (Array.from(text).length > 500) { setNoticeMsg('公告最多 500 字', true); return; }
  if (!noticeModalBillId) { setNoticeMsg('没有打开任何账单', true); return; }
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
  try {
    const r = await SB.rpc('bill_set_notice', { p_bill_id: noticeModalBillId, p_notice: text });
    const d = ST.bill;
    if (d && String(d.id) === String(noticeModalBillId)) {
      if (!d.payload) d.payload = {};
      if (r && r.notice) d.payload.notice = r.notice;
      else delete d.payload.notice;
      if (r && r.updated_at) d.updated_at = r.updated_at;
      paintDetailNotice(d);
    }
    const tip = text ? '公告已保存' : '公告已清空';
    closeNoticeModal();
    toast(tip);
  } catch (e) {
    setNoticeMsg(e.message || '保存失败', true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old; }
  }
}

async function openNoticeModal(opts) {
  opts = opts || {};
  const modal = $('noticeModal');
  if (!modal) return;
  if (!Auth.isOn()) {
    if (opts.trigger) showAnchorTip(opts.trigger, '请先登录', 'err');
    else toast('请先登录', 'err');
    return;
  }
  hideAnchorTip();
  noticeModalMode = (opts.mode === 'templates') ? 'templates' : 'bill';
  noticeModalBillId = (noticeModalMode === 'bill') ? String(opts.billId || '') : '';
  noticeReturnFocus = opts.trigger || document.activeElement;

  $('noticeTitle').textContent = noticeModalMode === 'templates' ? '账单公告模板' : '编辑团长公告';
  const billField = $('noticeBillField');
  if (billField) billField.hidden = noticeModalMode !== 'bill';
  if (noticeModalMode === 'bill') {
    const d = (ST.bill && String(ST.bill.id) === noticeModalBillId) ? ST.bill : null;
    const ta = $('noticeText');
    if (ta) ta.value = d ? noticeTextOf(d) : '';
  }
  resetNoticeTplEditor();
  setNoticeMsg('');

  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  const box = modal.querySelector('.cert-box');
  if (box) {
    try { box.focus({ preventScroll: true }); } catch (e) { try { box.focus(); } catch (e2) {} }
  }
  const list = $('noticeTplList');
  if (list) list.innerHTML = '<div class="cert-empty">正在读模板…</div>';
  await loadNoticeTemplates(true);
  if (!modal.classList.contains('is-open')) return;
  renderNoticeTplList();
}

function closeNoticeModal() {
  const modal = $('noticeModal');
  if (!modal) return;
  resetNoticeTplEditor();
  setNoticeMsg('');
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  const target = noticeReturnFocus;
  noticeReturnFocus = null;
  if (target && target.isConnected) {
    try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) {} }
  }
}

function canEditTeam(bill, team) {
  if (!bill) return false;
  if (bill.is_owner) return true;
  // 只有「这一次用分享码打开」才算队长模式；关掉详情就失效
  const sc = ST.sessCode;
  return !!(sc && sc.billId === bill.id && Number(sc.team) === Number(team));
}

function sessCodeOf(billId) {
  const sc = ST.sessCode;
  return (sc && sc.billId === billId) ? sc.code : '';
}

/* 手机上详情面板整体滚动，关闭按钮固定在右上角；桌面抬头常驻，按钮随抬头 */
let detailOpenSeq = 0;

async function openBill(id, opt) {
  opt = opt || {};
  const modal = $('billModal');
  if (!modal) return;
  const seq = ++detailOpenSeq;
  $('bmBody').innerHTML = '';
  $('bmBar').innerHTML = '';
  detailCheckinState = null;
  $('bmTitle').textContent = '账单';
  $('bmDate').textContent = '';
  $('bmUploaded').textContent = '';
  $('bmSub').textContent = '';
  modal.classList.add('is-open');
  const box = modal.querySelector('.bill-modal-box');
  if (box) box.scrollTop = 0;
  bmLastScrollTop = 0;
  const closeB = $('bmClose');
  if (closeB) closeB.classList.remove('is-hidden');

  // 请求超过 200ms 还没回来才画骨架，避免快请求闪一下
  const cancelSkel = skelDelay(function () {
    if (seq !== detailOpenSeq || !modal.classList.contains('is-open')) return;
    paintDetailSkeleton();
  });

  try {
    const d = await SB.rpc('bill_detail', { p_bill_id: id });
    cancelSkel();
    if (seq !== detailOpenSeq) return; // 等待期间已关了或换了别的账单
    ST.bill = d;
    ST.sessCode = opt.code ? { billId: d.id, team: Number(opt.team), code: opt.code } : null;
    if (opt.code) rememberMyTeam(d, opt.team, opt.code, opt.codeAt);
    // 先出详情，不等团长铭牌 / 星级：那一段回来后再只补抬头里的团长徽章
    renderBillDetail(d);
    if (opt.highlight) flashMemberRow(opt.highlight);
    if (d.owner_uid) {
      loadLeaderCards([d.owner_uid]).then(function () {
        if (!ST.bill || String(ST.bill.id) !== String(d.id)) return; // 已关 / 已换别的账单
        const host = document.querySelector('#bmSub .bm-owner-name');
        if (host) host.innerHTML = leaderBadgeHtml(d.owner_uid, d.owner_name, d.owner_certified, ST.leaderCards[d.owner_uid]);
      });
    }
  } catch (e) {
    cancelSkel();
    if (seq !== detailOpenSeq) return;
    console.error('[bill_detail]', e);
    // 骨架可能已经画上抬头了，失败时把抬头清干净，只留错误提示
    $('bmDate').textContent = '';
    $('bmTitle').textContent = '账单';
    $('bmSub').textContent = '';
    $('bmUploaded').textContent = '';
    $('bmBar').innerHTML = '';
    $('bmBody').innerHTML = '<div class="q-empty">' + ESC(e.message || '账单打不开') + '</div>';
  }
}

function closeBill() {
  detailOpenSeq++;
  const modal = $('billModal');
  if (modal) modal.classList.remove('is-open');
  ST.bill = null;
  ST.sessCode = null;   // 队长模式只在这一次有效
  detailCheckinState = null;
  // 分享链接直达时首屏列表是延后的：关掉详情后把列表补上（切到查询页就能看到）
  const q = $('qResult');
  if (q && !q.dataset.loaded) {
    q.dataset.loaded = '1';
    loadCloud(1);
  }
}

/* 历史版本：列出这张账单被覆盖过几次，可以挑一版导回编辑页 */
async function openHistory(d) {
  let rows = [];
  try {
    const res = await SB.rpc('bill_history_list', { p_bill_id: d.id });
    rows = (res && res.rows) || [];
  } catch (e) {
    toast(e.message || '读不到历史版本', 'err');
    return;
  }

  const modal = $('billModal');
  const box = modal ? modal.querySelector('.bill-modal-box') : null;
  if (!box) return;

  const old = $('bmHistoryPanel');
  if (old) old.remove();

  const panel = document.createElement('div');
  panel.id = 'bmHistoryPanel';
  panel.className = 'bm-history';
  panel.innerHTML =
    '<div class="bm-history-head"><b>历史版本（' + rows.length + ' 版）</b>' +
    '<button type="button" class="bm-close" id="bmHistClose" style="width:26px;height:26px;font-size:.95rem;">✕</button></div>' +
    (rows.length
      ? '<div class="bm-history-list">' + rows.map((r, i) => {
          const when = shortTime(r.saved_at);
          const day = r.bill_date ? String(r.bill_date).slice(0, 10) : '—';
          return '<div class="bm-history-row">' +
            '<div class="bm-history-info"><b>第 ' + (rows.length - i) + ' 版</b>' +
              '<span>' + ESC(day) + ' · ' + ESC(r.raid_type || '未填远征') + ' · ' + (r.member_count || 0) + ' 人</span>' +
              '<span class="bm-history-when">被覆盖于 ' + ESC(when) + '</span>' +
            '</div>' +
            '<button type="button" class="bm-mini" data-hist="' + r.history_id + '">导回编辑页</button>' +
            '</div>';
        }).join('') + '</div>'
      : '<p class="bm-hint" style="margin:0;">还没有历史版本。以后再覆盖这张账单，旧版本会自动存在这里。</p>') +
    '<p class="bm-hint" style="margin:10px 0 0;">「导回编辑页」只是把那一版填进编辑页，确认无误后再点「上传改动」才会真正覆盖云端。</p>';

  box.appendChild(panel);

  $('bmHistClose').addEventListener('click', () => panel.remove());
  $$('[data-hist]', panel).forEach(b => {
    b.addEventListener('click', async () => {
      try {
        busy(b, true, '读取中…');
        const r = await SB.rpc('bill_history_get', { p_history_id: parseInt(b.dataset.hist, 10) });
        if (!r || !r.ok) throw new Error('读不到这一版');
        panel.remove();
        closeBill();
        switchPane('edit');
        const okk = applyBill(Object.assign({ public_id: r.public_id }, r.payload || {}), { cloudDirty: true });
        if (okk) toast('已把第 ' + (r.bill_date || '') + ' 那一版导回编辑页，确认后点「上传改动」');
        else toast('这一版的数据读不出来', 'err');
      } catch (e) {
        toast(e.message || '导入失败', 'err');
        busy(b, false);
      }
    });
  });
}

function billLink(id) {
  return location.origin + location.pathname + '?bill=' + encodeURIComponent(id);
}

/* html2canvas 会把原生 checkbox 一律画成灰白方块，勾没勾看不出来。
   截图克隆里把这些 input 换成同一套 .bm-check 的可视化方块（已勾绿底白勾 / 未勾空框），
   和页面保持一致，也能沿用已领状态（disabled 的灰勾）。 */
function drawShotChecks(root) {
  root.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    const mark = document.createElement('span');
    mark.className = 'bm-check' + (cb.checked ? ' is-on' : '') + (cb.disabled ? ' is-disabled' : '');
    mark.setAttribute('aria-hidden', 'true');
    cb.replaceWith(mark);
  });
}

/* 复制截图：把整张账单截成 PNG 写进剪贴板 */
async function copyBillImage(btn) {
  const box = document.querySelector('#billModal .bill-modal-box');
  if (!box) return;

  // 手机上复制按钮只剩 36px 图标，忙碌时别塞进「生成中…」把按钮撑破
  busy(btn, true, window.matchMedia('(max-width: 620px)').matches ? '…' : '生成中…');
  const clone = box.cloneNode(true);
  try {
    const html2canvas = await ensureHtml2Canvas();
    clone.style.maxHeight = 'none';
    clone.style.height = 'auto';
    clone.style.overflow = 'visible';
    clone.style.position = 'fixed';
    clone.style.left = '-20000px';
    clone.style.top = '0';
    clone.style.width = box.offsetWidth + 'px';
    clone.style.boxShadow = 'none';
    // 截图里不要按钮、也不要「生成分享码」那段操作说明
    clone.querySelectorAll('.bm-close, .bm-bar, .bm-danger, .q-page, .bm-hint-share, .bm-sec-teamsum, .bm-checkin-btn').forEach(el => el.remove());
    drawShotChecks(clone);
    document.body.appendChild(clone);

    const canvas = await html2canvas(clone, {
      backgroundColor: '#ffffff',
      scale: Math.min(2, window.devicePixelRatio || 1.5),
      useCORS: true,
      logging: false
    });

    const dataUrl = canvas.toDataURL('image/png');
    let copied = false;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        if (blob) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          copied = true;
        }
      } catch (e1) { copied = false; }
    }

    if (copied) {
      showAnchorTip(btn, '账单截图已复制，直接粘到群里');
    } else {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = '账单_' + (ST.bill.bill_date || '') + '_' + (ST.bill.raid_type || '') + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      showAnchorTip(btn, '浏览器不让写剪贴板，截图已经下载了');
    }
  } catch (e) {
    console.error('[shot]', e);
    showAnchorTip(btn, '生成截图失败：' + (e.message || ''), 'err');
  } finally {
    if (clone.parentNode) clone.parentNode.removeChild(clone);
    busy(btn, false);
  }
}

/* 账单里有没有可结的金额：没物品 / 金额全是「—」时，没有东西可结 */
function billHasNoAmount(b) {
  if (!b) return true;
  if (Array.isArray(b.members)) {
    const fixed = (b.payload && Array.isArray(b.payload.fixed)) ? b.payload.fixed : [];
    const has = b.members.some(m => (Number(m.gold_final) || 0) > 0 || (Number(m.rmb_final) || 0) > 0) ||
                fixed.some(f => f && ((Number(f.gold) || 0) > 0 || (Number(f.rmb) || 0) > 0));
    return !has;
  }
  // 列表行没有明细，只看总额
  return !((Number(b.total_gold) || 0) > 0 || (Number(b.total_rmb) || 0) > 0);
}

/* 未结人数为 0、而且确实有金额可结，才算结清；
 * 空账单（没物品、金额全是「—」）勾不勾都没意义，不能显示成已结清（Bug①） */
function billSettled(b) {
  if (!b) return false;
  if ((Number(b.unsettled_gold) || 0) > 0 || (Number(b.unsettled_rmb) || 0) > 0) return false;
  return !billHasNoAmount(b);
}

/* 结账状态以「未结人数」为准（含固定工资人员），不要再自己按 members 重算 */
function detailStatusText(bill) {
  if (bill.status === 'pending') return '待售';
  if (billSettled(bill)) return '已结清';
  const fixed = (bill.payload && Array.isArray(bill.payload.fixed)) ? bill.payload.fixed : [];
  const anyPaid = (bill.members || []).some(m => m.gold_paid || m.rmb_paid) ||
                  fixed.some(f => f && (f.gold_paid || f.rmb_paid));
  return anyPaid ? '部分已结' : '未结清';
}

function statusPill(bill) {
  const t = detailStatusText(bill);
  const cls = t === '待售' ? 'bst-sell' : (t === '已结清' ? 'bst-done' : 'bst-part');
  return '<span class="bst-pill ' + cls + '">' + t + '</span>';
}

/* 打勾成功后，只更新这一行的金额状态标签（电脑端每项一个、手机端合并一个），不整表重绘 */
function syncDetailPaidLabels(tr, d, m) {
  if (!tr || !d || !m) return;
  // 电脑端：金币 / 人民币金额格里的「可领 / 已领」标签
  tr.querySelectorAll('.bm-amt').forEach(amt => {
    const cell = amt.closest('td');
    const chkTd = cell && cell.nextElementSibling;
    const cb = chkTd && chkTd.querySelector('.bm-check[data-field]');
    if (!cb) return;
    const paid = cb.dataset.field === 'gold' ? !!m.gold_paid : !!m.rmb_paid;
    const tag = amt.querySelector('.bm-amt-top .amt-tag');
    if (!tag) return;
    const label = paid ? '已领' : (d.status === 'pending' ? '待售' : '可领');
    tag.className = 'amt-tag ' + (paid ? 'tag-done' : (label === '待售' ? 'tag-sell' : 'tag-claim'));
    tag.textContent = label;
  });
  // 手机端：姓名格右上角的合并状态（两项金额都有但只勾一项时是「部分已领」）
  const mTag = tr.querySelector('.bm-m-tags .amt-tag');
  if (mTag) {
    const hasRmb = num(d.total_rmb) > 0;
    const goldOn = memberDisplayAmount(d, m, 'gold') > 0;
    const rmbOn = hasRmb && memberDisplayAmount(d, m, 'rmb') > 0;
    const amountCount = (goldOn ? 1 : 0) + (rmbOn ? 1 : 0);
    const paidCount = (goldOn && m.gold_paid ? 1 : 0) + (rmbOn && m.rmb_paid ? 1 : 0);
    let label = d.status === 'pending' ? '待售' : '可领';
    let cls = label === '待售' ? 'tag-sell' : 'tag-claim';
    if (paidCount) {
      const allPaid = paidCount >= amountCount;
      label = allPaid ? '已领' : '部分已领';
      cls = allPaid ? 'tag-done' : 'tag-part';
    }
    mTag.className = 'amt-tag ' + cls;
    mTag.textContent = label;
  }
  // 同一行有电脑 / 手机两套勾选框时，一起同步，切换窗口宽度不会看到旧状态
  tr.querySelectorAll('.bm-check[data-mid]').forEach(cb => {
    if (cb.dataset.field === 'gold') cb.checked = !!m.gold_paid;
    else if (cb.dataset.field === 'rmb') cb.checked = !!m.rmb_paid;
  });
}

/* 勾完一个人，只刷新数据条，不整表重绘 */
function updateDetailFacts(d) {
  const bar = $('bmBar');
  if (!bar) return;
  const ugEl = bar.querySelector('[data-k="ug"]');
  if (ugEl) {
    ugEl.className = 'chip ' + ((d.unsettled_gold || 0) ? 'warn' : 'ok');
    ugEl.textContent = '金币未结 ' + (d.unsettled_gold || 0) + ' 人';
  }
  const urEl = bar.querySelector('[data-k="ur"]');
  if (urEl) {
    urEl.className = 'chip ' + ((d.unsettled_rmb || 0) ? 'warn' : 'ok');
    urEl.textContent = '人民币未结 ' + (d.unsettled_rmb || 0) + ' 人';
  }
  const p = bar.querySelector('.bst-pill');
  if (p && d.status !== 'pending') {
    const t = detailStatusText(d);
    p.className = 'bst-pill ' + (t === '已结清' ? 'bst-done' : 'bst-part');
    p.textContent = t;
  }
}

function renderBillDetail(d) {
  // 抬头和查询列表一个读法：日期块（居中两行）｜ 上排 类型·名称、下排 团长信息
  $('bmDate').innerHTML = billDateMetaHtml(d.bill_date, d.updated_at);
  $('bmTitle').textContent = (d.raid_type || '未填远征类型') +
    (d.bill_name ? ' · ' + d.bill_name : '');
  const contactStr = d.owner_contact
    ? '<button type="button" class="bm-contact-btn" id="bmContactBtn" title="点击复制联系方式">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92Z"/></svg>' +
      (d.owner_contact_type === 'kook' ? 'KOOK' : 'QQ') + ' ' + ESC(d.owner_contact) + '</button>'
    : '';

  $('bmUploaded').textContent = d.updated_at ? ('上传于 ' + shortTime(d.updated_at)) : '';
  const isSettled = billSettled(d);
  const noAmount = billHasNoAmount(d);

  $('bmSub').innerHTML =
    '<span class="bm-owner-line">' +
      '<span class="bm-owner-label">团长</span>' +
      '<span class="bm-owner-name">' + leaderBadgeHtml(d.owner_uid, d.owner_name, d.owner_certified, ST.leaderCards[d.owner_uid]) + '</span>' +
      contactStr +
      bannerWallLink(d.owner_uid, d.owner_name, d.owner_certified) +
    '</span>';
  bindWallLinks($('bmSub'));

  // 数据条：状态 / 好评率 / 人数 / 总额 / 未结 —— 只放事实
  const facts = [];
  facts.push(statusPill(d));
  const rateHtml = billRateHtml(d, '好评率');
  if (rateHtml) facts.push('<span id="bmFactsRate">' + rateHtml + '</span>');
  facts.push('<span class="chip">' + d.member_count + ' 人 / ' + d.item_count + ' 项物品</span>');
  // 金额为 0 时不要拼出「— 万」这种半截单位
  const gTxt = num(d.total_gold) > 0 ? fmtG(d.total_gold) + ' 万' : '—';
  const rTxt = num(d.total_rmb) > 0 ? '¥' + num(d.total_rmb).toFixed(2) : '—';
  facts.push('<span class="chip">总额 <b>' + gTxt + '</b> / <b>' + rTxt + '</b></span>');
  // 没有金额可结时不显示「未结人数」：0 人未结却标未结清会自相矛盾（Bug①）
  if (!noAmount) {
    facts.push('<span class="chip ' + ((d.unsettled_gold || 0) ? 'warn' : 'ok') + '" data-k="ug">金币未结 ' + (d.unsettled_gold || 0) + ' 人</span>');
    if (num(d.total_rmb) > 0) {
      facts.push('<span class="chip ' + ((d.unsettled_rmb || 0) ? 'warn' : 'ok') + '" data-k="ur">人民币未结 ' + (d.unsettled_rmb || 0) + ' 人</span>');
    }
  }

  // 操作条：管理动作在左、复制/分享在右；按钮统一一套风格，图标用 SVG
  const icoHistory = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>';
  const icoEdit = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const icoTrash = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
  const icoBell = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
  const icoShot = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>';
  const icoLink = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>';
  const acts = [];
  if (d.is_owner) {
    acts.push('<button type="button" class="bm-tool-btn is-primary" id="bmEditBtn">' + icoEdit +
      '<span class="bm-act-full">编辑这张账单</span><span class="bm-act-short">编辑</span></button>');
    acts.push('<button type="button" class="bm-tool-btn" id="bmHistoryBtn" title="这张账单被覆盖过的旧版本，可以翻回去">' + icoHistory +
      '<span class="bm-act-full">历史版本</span><span class="bm-act-short">历史</span></button>');
    acts.push('<button type="button" class="bm-tool-btn is-danger" id="bmDeleteBtn" title="删除这张账单">' + icoTrash + '<span>删除</span></button>');
  }
  if (!d.is_owner) {
    const guest = !Auth.isOn();
    acts.push('<button type="button" class="bm-tool-btn' + (guest ? ' is-guest' : '') + '" id="bmFollowBtn"' +
      (guest ? ' aria-disabled="true"' : '') +
      ' title="' + (guest ? '登录后才能关注结账' : '关注结账；团长安排结账时会提醒你') + '">' + icoBell +
      '<span class="bm-act-full">关注结账</span><span class="bm-act-short">关注</span></button>');
  }
  const shareBtns =
    '<button type="button" class="bm-tool-btn bm-share" id="bmShotBtn" title="把整张账单截成图片复制到剪贴板" aria-label="复制截图">' + icoShot +
      '<span class="bm-share-lbl">复制截图</span></button>' +
    '<button type="button" class="bm-tool-btn bm-share" id="bmLinkBtn" title="复制这张账单的链接" aria-label="复制链接">' + icoLink +
      '<span class="bm-share-lbl">复制链接</span></button>';

  $('bmBar').innerHTML =
    '<div class="bm-facts">' + facts.join('') + '</div>' +
    '<div class="bm-tools">' +
      '<div class="bm-acts">' + acts.join('') + '</div>' +
      '<div class="bm-tools-share">' + shareBtns + '</div>' +
    '</div>';

  const editBtn = $('bmEditBtn');
  if (editBtn) editBtn.addEventListener('click', () => {
    closeBill();
    switchPane('edit');
    if (applyBill(Object.assign({ public_id: d.id, updated_at: d.updated_at, owner_name: d.owner_name }, d.payload || {}))) {
      toast('已载入编辑页，改完点「保存并上传」会覆盖原账单');
    } else {
      toast('这份账单的数据格式读不出来，无法编辑', 'err');
    }
  });

  const delBtn = $('bmDeleteBtn');
  if (delBtn) delBtn.addEventListener('click', () => showDeleteConfirm(d));

  const histBtn = $('bmHistoryBtn');
  if (histBtn) histBtn.addEventListener('click', () => openHistory(d));

  const shotBtn = $('bmShotBtn');
  if (shotBtn) shotBtn.addEventListener('click', () => copyBillImage(shotBtn));
  const linkBtn = $('bmLinkBtn');
  if (linkBtn) linkBtn.addEventListener('click', () => {
    const name = (d.bill_name || '').trim();
    const text = '【' + (d.bill_date || '') + ' ' + (d.raid_type || '') +
      (name ? ' · ' + name : '') + '】' + billLink(d.id);
    copyText(text).then(() => showAnchorTip(linkBtn, '账单链接已复制'))
      .catch(() => openUiModal({
        title: '复制链接',
        body: '<p class="ui-note">浏览器不让自动复制，请手动复制下面这段：</p>' +
          '<p class="ui-link-row"><code>' + ESC(text) + '</code></p>',
        buttons: [{ label: '关闭', cls: 'btn btn-secondary' }]
      }));
  });

  const followBtn = $('bmFollowBtn');
  if (followBtn) {
    let following = false;
    const paintFollow = () => {
      const full = followBtn.querySelector('.bm-act-full');
      const short = followBtn.querySelector('.bm-act-short');
      if (full) full.textContent = following ? '已关注 · 结账时提醒' : '关注结账';
      if (short) short.textContent = following ? '已关注' : '关注';
      followBtn.classList.toggle('is-on', following);
      followBtn.classList.remove('is-guest');
      followBtn.removeAttribute('aria-disabled');
      followBtn.title = following ? '已关注；团长安排结账时会提醒你' : '关注结账；团长安排结账时会提醒你';
    };
    if (Auth.isOn()) {
      SB.rpc('bill_follow_info', { p_bill_id: d.id }).then(info => {
        following = !!(info && info.following);
        paintFollow();
      }).catch(() => {});
    }
    followBtn.addEventListener('click', async () => {
      if (!Auth.isOn()) {
        showAnchorTip(followBtn, '登录后才能关注结账', 'err');
        return;
      }
      followBtn.disabled = true;
      try {
        const r = await SB.rpc('bill_follow_set', { p_bill_id: d.id, p_follow: !following });
        following = !!(r && r.following);
        paintFollow();
        showAnchorTip(followBtn, following ? '已关注，团长安排结账时会给你发信息' : '已取消关注');
      } catch (e) {
        showAnchorTip(followBtn, e.message || '操作失败', 'err');
      } finally {
        followBtn.disabled = false;
      }
    });
  }

  const cbtn = $('bmContactBtn');
  if (cbtn) cbtn.addEventListener('click', () => {    const orig = cbtn.innerHTML;
    const done = () => {
      cbtn.classList.add('is-copied');
      cbtn.innerHTML = '已复制 ✓';
      setTimeout(() => {
        cbtn.classList.remove('is-copied');
        cbtn.innerHTML = orig;
      }, 1400);
    };
    copyText(d.owner_contact).then(done).catch(() => showAnchorTip(cbtn, '复制失败，请长按联系方式手动复制', 'err'));
  });

  // 主体：团长公告在下次结账时间段上面
  const html = [];
  html.push('<div class="bm-notice" id="bmNotice" hidden></div>');
  html.push('<div class="bm-checkin" id="bmCheckin" hidden></div>');
  html.push(renderItemsTable(d));
  html.push(renderTaxChips(d));
  html.push(renderMembersTable(d));
  html.push(renderPayModeHint(d));
  html.push(reviewSectionHtml(d, isSettled));

  $('bmBody').innerHTML = html.join('');
  if (window.hydrateIcons) hydrateIcons($('bmBody'));
  bindDetailEvents(d);
  paintDetailNotice(d);
  loadDetailCheckin(d);
  loadBillReviews(d);
}

/* 删除：三重保险，避免手滑
 *   1) 点「删除」不会立刻删，只弹一条红色警示
 *   2) 确认按钮先灰 3 秒，读完警示才解锁
 *   3) 15 秒内不点就自动收起
 *   中间任何时候点「不删了」或再点一次「删除」都会撤销。 */
function showDeleteConfirm(d) {
  const old = $('bmDanger');
  if (old) { old.remove(); return; }

  const bar = $('bmBar');
  if (!bar) return;
  bar.insertAdjacentHTML('afterend',
    '<div class="bm-danger" id="bmDanger">' +
      '<span class="bm-danger-ico">⚠</span>' +
      '<span class="bm-danger-text">删除后 <b>队友就再也查不到这张账单</b>，也不能再打勾了。' +
      '原始数据仍留在数据库里，万一删错了可以找群主恢复。</span>' +
      '<span class="bm-danger-btns">' +
        '<button type="button" class="auth-mini" id="bmDangerCancel">不删了</button>' +
        '<button type="button" class="auth-mini danger" id="bmDangerOk" disabled>请稍候 3</button>' +
      '</span>' +
    '</div>');

  const okBtn = $('bmDangerOk');
  const cancelBtn = $('bmDangerCancel');
  if (!okBtn || !cancelBtn) return;

  let left = 3;
  const tick = setInterval(() => {
    left--;
    if (!okBtn.isConnected) { clearInterval(tick); return; }
    if (left > 0) { okBtn.textContent = '请稍候 ' + left; return; }
    clearInterval(tick);
    okBtn.disabled = false;
    okBtn.textContent = '确认删除';
    try { okBtn.focus(); } catch (e) {}
    setTimeout(() => {
      const s = $('bmDanger');
      const b = $('bmDangerOk');
      if (s && b && !b.disabled) { s.remove(); }
    }, 15000);
  }, 1000);

  cancelBtn.addEventListener('click', () => {
    clearInterval(tick);
    const s = $('bmDanger');
    if (s) s.remove();
    toast('已取消，什么都没有删');
  });

  okBtn.addEventListener('click', async () => {
    if (okBtn.disabled) return;
    clearInterval(tick);
    busy(okBtn, true, '删除中…');
    try {
      await SB.rpc('bill_delete', { p_bill_id: d.id });
      const s = $('bmDanger');
      if (s) s.remove();
      toast('已删除，队友查不到了');
      closeBill();
      loadCloud(1);
    } catch (e) {
      toast(e.message || '删除失败', 'err');
      busy(okBtn, false);
    }
  });
}

function itemTaxText(it) {
  const price = num(it.price_gold);
  const qty = num(it.qty) || 1;
  if (!price) return '—';
  const tm = it.tax_mode;
  if (tm === 'none') return '免税';
  let rate = 2;
  if (typeof getTaxRateByAmount === 'function') {
    try { rate = getTaxRateByAmount(price); } catch (e) { rate = 2; }
  }
  const tax = price * qty * rate / 100;
  if (tm === 'face') return '当面 · ' + tax.toFixed(2) + '万';
  return '金币 ' + tax.toFixed(2) + '万 (' + rate + '%)';
}

function renderItemsTable(d) {
  if (!d.items || !d.items.length) return '';
  const pills = {
    claim: '<span class="bm-pill bm-pill-claim">可领</span>',
    sell: '<span class="bm-pill bm-pill-sell">待售</span>',
    general: '<span class="bm-pill bm-pill-general">均分</span>',
    milk: '<span class="bm-pill bm-pill-milk">奶补</span>',
    free: '<span class="bm-pill bm-pill-free">摆摊</span>',
    face: '<span class="bm-pill bm-pill-face">当面</span>',
    none: '<span class="bm-pill bm-pill-none">取消</span>'
  };
  const rows = d.items.map(it => {
    const st = it.status === 'sell' ? pills.sell : pills.claim;
    const pool = it.pool === 'milk' ? pills.milk : pills.general;
    const tm = it.tax_mode === 'face' ? pills.face : (it.tax_mode === 'none' ? pills.none : pills.free);
    const taxTxt = itemTaxText(it);
    return '<tr class="item-row bm-item-row">' +
      '<td><span class="bm-item-name">' + ESC(it.name || '—') + '</span></td>' +
      '<td class="num" data-label="数量"><span class="bm-qty">' + (num(it.qty) || 1) + '</span></td>' +
      '<td class="num" data-label="金币（万）">' + (num(it.price_gold) ? num(it.price_gold).toFixed(2) : '—') + '</td>' +
      '<td class="num" data-label="人民币（元）">' + (num(it.price_rmb) ? num(it.price_rmb).toFixed(2) : '—') + '</td>' +
      '<td class="th-check" data-label="状态">' + st + '</td>' +
      '<td class="th-check" data-label="类型">' + pool + '</td>' +
      '<td class="th-check" data-label="交易税">' + tm + '</td>' +
      '<td class="th-check" data-label="单价计税">' + (it.per_unit
        ? '<span class="bm-box bm-box-on">✓</span><span class="bm-bool">是</span>'
        : '<span class="bm-box"></span><span class="bm-bool">否</span>') + '</td>' +
      '<td class="bm-taxline' + (taxTxt === '—' ? ' is-empty' : '') + '" data-label="税额">' + ESC(taxTxt) + '</td>' +
      '</tr>';
  }).join('');

  return '<div class="bm-sec bm-items-wrap"><h4>物品（' + d.items.length + ' 项）</h4>' +
    '<div class="items-table-wrap"><table class="items-table bm-items-table">' +
    '<colgroup>' +
    '<col style="width:112px"><col style="width:42px"><col style="width:62px"><col style="width:62px">' +
    '<col style="width:60px"><col style="width:60px"><col style="width:84px"><col style="width:62px"><col style="width:140px">' +
    '</colgroup>' +
    '<thead><tr>' +
    '<th>物品</th><th class="num">数量</th><th class="num">金币（万）</th><th class="num">人民币（元）</th>' +
    '<th class="th-check">状态</th><th class="th-check">类型</th><th class="th-check">交易税</th>' +
    '<th class="th-check">单价计税</th><th>税额明细</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
}


/* 税费汇总条（和编辑页那排 chips 一样） */
/* 支付方式说明：模式已经显示在分配表标题上，这里只解释反直觉的金额 */
function renderPayModeHint(d) {
  if (d.pay_mode !== 'team') return '';
  return '<p class="bm-hint"><b>团长付队长</b>：团长把<b>整队税前总额</b>一次性交给队长，' +
    '队长在面对面交易时扣掉一次交易税，再按权重分给队里的人。' +
    '所以<b>队长那一行显示的是税前队总额</b>（他要从团长手里接过的钱），' +
    '<b>队员那几行是扣税后各自到手的钱</b>。</p>';
}

function renderTaxChips(d) {
  const r = (d.payload && d.payload.result) || {};
  const nog = (v) => (v === undefined || v === null) ? '—' : (num(v) ? num(v).toFixed(2) : '—');
  const chips = [];
  chips.push('<span class="tax-chip"><span>交易税</span><span class="chip-value">' + nog(r.goldTax) + ' 万</span></span>');
  chips.push('<span class="tax-chip net"><span>净金币</span><span class="chip-value">' + nog(r.netGold) + ' 万</span></span>');
  chips.push('<span class="tax-chip net"><span>净人民币</span><span class="chip-value">' + (num(r.netRmb) ? '¥' + num(r.netRmb).toFixed(2) + ' 元' : '—') + '</span></span>');
  const fixed = (num(r.fixedGold) || num(r.fixedRmb))
    ? num(r.fixedGold).toFixed(2) + ' 万 / ' + num(r.fixedRmb).toFixed(2) + ' 元' : '—';
  chips.push('<span class="tax-chip"><span>固定支出</span><span class="chip-value">' + fixed + '</span></span>');
  chips.push('<span class="tax-chip"><span>均分池</span><span class="chip-value">' + nog(r.generalPoolGold) + ' 万</span></span>');
  chips.push('<span class="tax-chip"><span>奶补池</span><span class="chip-value">' + nog(r.milkPoolGold) + ' 万</span></span>');
  return '<div class="bm-sec bm-chips">' + chips.join('') + '</div>';
}

/* 固定工资人员 */
function renderFixedTable(d) {
  const fixed = (d.payload && Array.isArray(d.payload.fixed)) ? d.payload.fixed : [];
  // 记住原始下标：后端按 payload.fixed 的下标改打勾，过滤空行后不能错位
  const rows = fixed.map((f, idx) => ({ f: f, idx: idx }))
    .filter(x => x.f && (x.f.name || num(x.f.gold) || num(x.f.rmb)));
  if (!rows.length) return '';
  const canPay = !!d.is_owner;                    // 固定人员不属于任何一队，只有团长能勾
  const dis = canPay ? '' : ' disabled';
  const ttl = canPay ? '点一下就记下「已给」' : '只有团长能勾固定工资人员';
  const box = (x, field) => {
    const v = field === 'gold' ? x.f.gold_paid : x.f.rmb_paid;
    return '<td class="th-check"><input type="checkbox" class="bm-check bm-check-fixed"' +
      ' data-fixed-idx="' + x.idx + '" data-field="' + field + '" title="' + ttl + '"' +
      (v ? ' checked' : '') + dis + '></td>';
  };
  // 金额是「—」的那一栏没有「已领」可勾，和编辑页一个逻辑
  const cell = (x, field) => {
    const v = field === 'gold' ? num(x.f.gold) : num(x.f.rmb);
    return v ? box(x, field) : '<td class="th-check"></td>';
  };
  return '<div class="bm-sec bm-sec-fixed"><h4>固定工资人员（不参与权重）</h4>' +
    '<table class="bm-table bm-fixed-table"><thead><tr>' +
    '<th>职业</th><th>游戏角色名</th><th class="num">固定金币（万）</th><th class="th-check">已领</th>' +
    '<th class="num">固定人民币（元）</th><th class="th-check">已领</th><th>备注</th>' +
    '<th class="bm-m">固定工资</th>' +
    '</tr></thead><tbody>' + rows.map(x => {
      const gOn = num(x.f.gold) > 0;
      const rOn = num(x.f.rmb) > 0;
      const jobTxt = visibleJob(x.f.job);
      const lineCheck = (field, on) => {
        if (gOn && rOn) {
          return '<button type="button" class="bm-m-pair bm-m-line-check" data-fixed-pair="' + x.idx + '"' +
            ' title="点开确认要给哪一项" aria-label="' + (field === 'gold' ? '金币已领，点开确认' : '人民币已领，点开确认') + '"' +
            (canPay ? '' : ' disabled') + '>' +
            '<span class="bm-m-box' + (on ? ' is-on' : '') + '"></span></button>';
        }
        return '<input type="checkbox" class="bm-check bm-check-fixed" data-fixed-idx="' + x.idx + '" data-field="' + field + '"' +
          (on ? ' checked' : '') + dis + '>';
      };
      const amtLines = [];
      if (gOn) {
        amtLines.push('<span class="bm-amt-line">' +
          '<button type="button" class="bm-m-amt bm-fx-amt">' + mobileMoneyHtml(x.f.gold, 0) + '</button>' +
          '<span class="bm-m-chk">' + lineCheck('gold', x.f.gold_paid) + '</span></span>');
      }
      if (rOn) {
        amtLines.push('<span class="bm-amt-line">' +
          '<button type="button" class="bm-m-amt bm-fx-amt">' + mobileMoneyHtml(0, x.f.rmb) + '</button>' +
          '<span class="bm-m-chk">' + lineCheck('rmb', x.f.rmb_paid) + '</span></span>');
      }
      const amtLinesHtml = amtLines.length ? amtLines.join('') :
        '<span class="bm-amt-line"><span class="bm-money"><span class="bm-money-v is-dash">—</span></span></span>';
      return '<tr>' +
        '<td>' + ESC(x.f.job || '—') + '</td>' +
        '<td class="who bm-m-name"><span class="bm-m-name-main"><span class="bm-m-name-text">' +
          ESC(x.f.name || '—') + '</span>' + (jobTxt ? '<span class="bm-m-job">' + ESC(jobTxt) + '</span>' : '') + '</span></td>' +
        '<td class="num">' + (num(x.f.gold) ? num(x.f.gold).toFixed(2) : '—') + '</td>' +
        cell(x, 'gold') +
        '<td class="num">' + (num(x.f.rmb) ? '¥' + num(x.f.rmb).toFixed(2) : '—') + '</td>' +
        cell(x, 'rmb') +
        '<td class="bm-m-note">' + ESC(x.f.note || '') + '</td>' +
        '<td class="bm-m"><span class="bm-m-main">' + amtLinesHtml + '</span></td>' +
        '</tr>';
    }).join('') + '</tbody></table></div>';
}

function renderMembersTable(d) {
  if (!d.members || !d.members.length) return '';
  const hasRmb = num(d.total_rmb) > 0;
  const hasGold = num(d.total_gold) > 0 || d.members.some(m => num(m.gold_final) > 0);
  // 手机端金额只有一列：哪一项不存在就不写哪一项，避免总是「金币 / 人民币」
  const mobileAmountHead = hasGold && hasRmb ? '金币 / 人民币' : (hasRmb ? '人民币' : (hasGold ? '金币' : '金额'));
  const editAll = !!d.is_owner;

  const rows = (() => {
    const seen = new Set();
    return d.members.map(m => {
      const isHead = !seen.has(m.team);
      if (isHead) seen.add(m.team);
      const can = canEditTeam(d, m.team);
      // 一人付所有（direct）模式下没有队长这一层，不显示「队长」标签（Bug①）
      const tags = (m.chief ? '<span class="bm-tag chief">团长</span>' : '') +
                   ((d.pay_mode === 'team' && m.leader) ? '<span class="bm-tag leader">队长</span>' : '');
      const dis = can ? '' : ' disabled';
      const ttl = can ? '点一下就记下「已给」' : '没有这一队的权限';
      // 金额是「—」的那一栏没有「已给」可勾，和编辑页、固定工资表一个逻辑（Bug①）
      // 团长付队长模式下，队长那一行按整队税前总额显示 / 打勾（和桌面端、编辑页一致）
      const goldVal = memberDisplayAmount(d, m, 'gold');
      const rmbVal = memberDisplayAmount(d, m, 'rmb');
      const goldOn = goldVal > 0;
      const rmbOn = hasRmb && rmbVal > 0;
      const checkBox = (field, on) => on
        ? '<td style="text-align:center;"><input type="checkbox" class="bm-check" data-mid="' + m.id +
          '" data-field="' + field + '" title="' + ttl + '"' +
          ((field === 'gold' ? m.gold_paid : m.rmb_paid) ? ' checked' : '') + dis + '></td>'
        : '<td class="th-check"></td>';
      // 「找团长 / 找队长」「可领 / 待售」不能省，手机放在姓名这一行的右上角
      const payFrom = d.pay_mode === 'team' ? (m.leader ? '找团长' : '找队长') : '找团长';
      const payCls = (d.pay_mode === 'team' && !m.leader) ? 'pay-member' : 'pay-leader';
      // 打勾后状态跟着变「已领」；两项金额都有但只勾了一项时显示「部分已领」
      const amtFields = (goldOn ? 1 : 0) + (rmbOn ? 1 : 0);
      const paidFields = (goldOn && m.gold_paid ? 1 : 0) + (rmbOn && m.rmb_paid ? 1 : 0);
      let amtLbl = d.status === 'pending' ? '待售' : '可领';
      let tagCls = amtLbl === '待售' ? 'tag-sell' : 'tag-claim';
      if (paidFields) {
        const allPaid = paidFields >= amtFields;
        amtLbl = allPaid ? '已领' : '部分已领';
        tagCls = allPaid ? 'tag-done' : 'tag-part';
      }
      const mTags = (goldOn || rmbOn)
        ? '<span class="bm-m-tags"><span class="pay-from ' + payCls + '">' + payFrom + '</span>' +
          '<span class="amt-tag ' + tagCls + '">' + amtLbl + '</span></span>'
        : '';
      // 手机端：金币、人民币各占一行，各自的打勾跟着自己的那一行；
      // 两行都有时点打勾仍先打开确认窗，避免误勾。
      const mobileLines = [];
      const lineCheck = (field, on) => {
        if (goldOn && rmbOn) {
          return '<button type="button" class="bm-m-pair bm-m-line-check" data-pair="' + m.id + '"' +
            ' title="点开确认要给哪一项" aria-label="' + (field === 'gold' ? '金币已领，点开确认' : '人民币已领，点开确认') + '"' +
            (can ? '' : ' disabled') + '>' +
            '<span class="bm-m-box' + (on ? ' is-on' : '') + '"></span></button>';
        }
        return '<input type="checkbox" class="bm-check" data-mid="' + m.id + '" data-field="' + field + '"' +
          (on ? ' checked' : '') + dis + '>';
      };
      if (goldOn) {
        mobileLines.push('<span class="bm-amt-line">' +
          '<button type="button" class="bm-m-amt" data-weight="' + (num(m.weight) || 0) + '">' + mobileMoneyHtml(goldVal, 0) + '</button>' +
          '<span class="bm-m-chk">' + lineCheck('gold', m.gold_paid) + '</span></span>');
      }
      if (rmbOn) {
        mobileLines.push('<span class="bm-amt-line">' +
          '<button type="button" class="bm-m-amt" data-weight="' + (num(m.weight) || 0) + '">' + mobileMoneyHtml(0, rmbVal) + '</button>' +
          '<span class="bm-m-chk">' + lineCheck('rmb', m.rmb_paid) + '</span></span>');
      }
      const mobileLinesHtml = mobileLines.length ? mobileLines.join('') :
        '<span class="bm-amt-line"><span class="bm-money"><span class="bm-money-v is-dash">—</span></span></span>';
      // 一人付所有没有队长这一层，也不高亮「队长行」（Bug①）
      const rowCls = [isHead ? 'team-start' : '',
        m.chief ? 'bm-chief-row' : ((d.pay_mode === 'team' && m.leader) ? 'bm-leader-row' : '')]
        .filter(Boolean).join(' ');
      const jobTxt = visibleJob(m.job);
      return '<tr' + (rowCls ? ' class="' + rowCls + '"' : '') + '>' +
        '<td class="num bm-team">' + (isHead ? (m.team || 1) + ' 队' : '<span class="bm-dash">└</span>') + '</td>' +
        '<td class="who bm-m-name"><span class="bm-m-name-main"><span class="bm-m-name-text">' +
          ESC(m.name || '（未填名字）') + tags + '</span>' +
          (jobTxt ? '<span class="bm-m-job">' + ESC(jobTxt) + '</span>' : '') + '</span>' + mTags + '</td>' +
        '<td>' + ESC(m.job || '—') + '</td>' +
        '<td class="num">' + (num(m.weight) || 0) + '</td>' +
        bmAmountCell(d, m, 'gold') +
        checkBox('gold', goldOn) +
        (hasRmb ? bmAmountCell(d, m, 'rmb') : '<td class="num">—</td>') +
        checkBox('rmb', rmbOn) +
        '<td class="bm-m"><span class="bm-m-main">' + mobileLinesHtml + '</span></td>' +
        '</tr>';
    }).join('');
  })();

  // 队伍小计 + 分享码只对「团长付队长」有意义；一人付所有不显示队长相关（Bug①）
  let teamRows = '';
  const teamList = (d.teams && d.teams.length)
    ? d.teams.map(Number).filter(t => t > 0)
    : Array.from(new Set((d.members || []).map(m => Number(m.team) || 1))).sort((a, b) => a - b);

  if (teamList.length && d.pay_mode === 'team') {
    const calc = teamList.map(t => {
      const ms = (d.members || []).filter(m => (Number(m.team) || 1) === t);
      const sumG = ms.reduce((s, m) => s + num(m.gold_final), 0);
      const sumR = ms.reduce((s, m) => s + num(m.rmb_final), 0);
      // 有队汇总就用税前总额（和队长行一致），没有就退回成员汇总
      const tg = teamTotalOf(d, t, 'gold');
      const tr = teamTotalOf(d, t, 'rmb');
      const leader = ms.find(m => m.leader);
      return {
        team: t, count: ms.length,
        totalG: (tg === null ? sumG : tg),
        totalR: (tr === null ? sumR : tr),
        leader: leader ? leader.name : ''
      };
    });

    teamRows = '<div class="bm-sec bm-sec-teamsum"><h4>各队小计</h4><table class="bm-table bm-teamsum-table"><thead><tr>' +
      '<th><span class="bm-tf">队伍</span><span class="bm-tn">队</span></th><th>分享码</th><th>队长</th><th class="num">人数</th><th class="num">队总额（万）</th><th class="num">人民币（元）</th>' +
      '<th class="bm-m">总额 / 人民币</th>' +
      '</tr></thead><tbody>' + calc.map(t => {
        const tot = mobileMoneyHtml(t.totalG, t.totalR);
        return '<tr>' +
          '<td class="who bm-team-cell"><span class="bm-tf">第 ' + t.team + ' 队</span><span class="bm-tn">' + t.team + '</span></td>' +
          '<td>' + teamCodeCell(d, t.team) + '</td>' +
          '<td>' + ESC(t.leader || '—') + '</td>' +
          '<td class="num">' + t.count + '</td>' +
          '<td class="num">' + fmtG(t.totalG) + '</td>' +
          '<td class="num">' + (t.totalR ? '¥' + t.totalR.toFixed(2) : '—') + '</td>' +
          '<td class="bm-m">' + tot + '</td>' +
          '</tr>';
      }).join('') + '</tbody></table>' +
      (d.is_owner
        ? '<p class="bm-hint bm-hint-share" style="margin-top:8px;">生成后点「复制分享码」，会复制一整句话，直接发给该队队长。' +
          '他打开链接粘进查询框，就能给<b>本队</b>打勾，勾不了别的队。重新生成会让旧码立刻失效。</p>'
        : '') + '</div>';
  }

  const modeChip = '<span class="bm-mode-chip">' +
    (d.pay_mode === 'team' ? '团长付队长' : '一人付所有') + '</span>';

  return '<div class="bm-sec bm-sec-members"><h4>分配表（' + d.members.length + ' 人）' + modeChip +
    (editAll ? '' : '<span class="bm-hint" style="font-weight:400;margin-left:6px;">' +
      (d.pay_mode === 'team' ? '灰色勾表示你没有这一队的权限' : '灰色勾表示只有团长能改') + '</span>') +
    '</h4><table class="bm-table bm-members-table"><thead><tr>' +
    '<th class="num">队</th><th>游戏角色名</th><th>职业</th><th class="num">权重</th>' +
    '<th class="num">金币（万）</th><th style="text-align:center;">已领</th>' +
    '<th class="num">人民币（元）</th><th style="text-align:center;">已领</th>' +
    '<th class="bm-m">' + mobileAmountHead + '</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>' + renderFixedTable(d) + teamRows;
}

/* 手机端确认单：两项都有金额时，点「口/口」先弹这个，勾完再提交，避免一次点错两项 */
function openPayConfirm(opts) {
  const old = $('bmPaySheet');
  if (old) old.remove();
  const items = opts.items || [];
  if (items.length < 2) return;

  document.body.insertAdjacentHTML('beforeend',
    '<div class="bm-pay-sheet" id="bmPaySheet">' +
      '<div class="bm-pay-box" role="dialog" aria-modal="true" aria-label="确认已给">' +
        '<div class="bm-pay-head"><b>' + ESC(opts.title || '确认已给') + '</b><span>' + ESC(opts.sub || '') + '</span>' +
          '<button type="button" class="bm-pay-x" data-pay-cancel aria-label="关闭">✕</button></div>' +
        '<div class="bm-pay-list">' +
          items.map(it => '<button type="button" class="bm-pay-item' + (it.on ? ' is-on' : '') + '" data-pay-field="' + it.key + '">' +
            '<span class="bm-pay-k">' + ESC(it.k) + '</span>' +
            '<span class="bm-pay-v">' + ESC(it.v) + '</span>' +
            '<span class="bm-pay-tick" aria-hidden="true"></span>' +
          '</button>').join('') +
        '</div>' +
        '<div class="bm-pay-foot">' +
          '<button type="button" class="auth-mini" data-pay-cancel>取消</button>' +
          '<button type="button" class="auth-mini primary" data-pay-ok>确定</button>' +
        '</div>' +
      '</div>' +
    '</div>');

  const sheet = $('bmPaySheet');
  const onKey = ev => { if (ev.key === 'Escape') close(); };
  function close() {
    if (sheet && sheet.isConnected) sheet.remove();
    document.removeEventListener('keydown', onKey);
  }
  document.addEventListener('keydown', onKey);
  sheet.addEventListener('click', ev => { if (ev.target === sheet) close(); });
  $$('[data-pay-cancel]', sheet).forEach(b => b.addEventListener('click', close));

  const itemEls = $$('.bm-pay-item', sheet);
  itemEls.forEach(b => b.addEventListener('click', () => b.classList.toggle('is-on')));

  const okBtn = sheet.querySelector('[data-pay-ok]');
  okBtn.addEventListener('click', async () => {
    const want = {};
    itemEls.forEach(b => { want[b.dataset.payField] = b.classList.contains('is-on'); });
    const changed = items.filter(it => !!want[it.key] !== it.on);
    if (!changed.length) { close(); return; }
    okBtn.disabled = true;
    okBtn.textContent = '提交中…';
    try {
      await opts.onOk(want, changed);
      updateDetailFacts(ST.bill);
      toast('已更新收款状态');
      close();
      renderBillDetail(ST.bill);
      loadCloud(ST.query.page || 1);
    } catch (e) {
      okBtn.disabled = false;
      okBtn.textContent = '确定';
      toast(e.message || '改不动，稍后再试', 'err');
    }
  });
}

function openMemberPaySheet(d, mid) {
  const m = (d.members || []).find(x => x.id === mid);
  if (!m) return;
  const items = [];
  const goldVal = memberDisplayAmount(d, m, 'gold');
  const rmbVal = memberDisplayAmount(d, m, 'rmb');
  if (goldVal > 0) {
    items.push({ key: 'gold', k: '金币', v: fmtG(goldVal) + ' 万', on: !!m.gold_paid });
  }
  if (rmbVal > 0) {
    items.push({ key: 'rmb', k: '人民币', v: '¥' + num(rmbVal).toFixed(2), on: !!m.rmb_paid });
  }
  openPayConfirm({
    title: '确认已给', sub: m.name || '', items,
    onOk: async (want, changed) => {
      const code = sessCodeOf(d.id);
      for (const it of changed) {
        const res = await SB.rpc('bill_set_paid', {
          p_bill_id: d.id, p_member_id: mid, p_field: it.key, p_value: !!want[it.key], p_code: code || ''
        });
        if (it.key === 'gold') m.gold_paid = res.gold_paid; else m.rmb_paid = res.rmb_paid;
        d.unsettled_gold = res.unsettled_gold;
        d.unsettled_rmb = res.unsettled_rmb;
      }
    }
  });
}

function openFixedPaySheet(d, idx) {
  const arr = (d.payload && Array.isArray(d.payload.fixed)) ? d.payload.fixed : [];
  const f = arr[idx];
  if (!f) return;
  const items = [];
  if (num(f.gold) > 0) items.push({ key: 'gold', k: '固定金币', v: num(f.gold).toFixed(2) + ' 万', on: !!f.gold_paid });
  if (num(f.rmb) > 0) items.push({ key: 'rmb', k: '固定人民币', v: '¥' + num(f.rmb).toFixed(2), on: !!f.rmb_paid });
  openPayConfirm({
    title: '确认已给', sub: f.name || '', items,
    onOk: async (want, changed) => {
      for (const it of changed) {
        const res = await SB.rpc('bill_set_fixed_paid', {
          p_bill_id: d.id, p_index: idx, p_field: it.key, p_value: !!want[it.key]
        });
        if (it.key === 'gold') f.gold_paid = !!want[it.key]; else f.rmb_paid = !!want[it.key];
        d.unsettled_gold = res.unsettled_gold;
        d.unsettled_rmb = res.unsettled_rmb;
      }
    }
  });
}

/* 某队当前手上的分享码（自己生成的，或者别人给过的） */
function codeOf(d, team) {
  const a = ST.access[d.id];
  if (!a) return '';
  if (a.codes && a.codes[team]) return a.codes[team];
  if (Number(a.team) === Number(team) && a.code) return a.code;
  return '';
}

function teamCodeCell(d, team) {
  if (!d.is_owner) {
    return '<span class="bm-hint">—</span>';
  }
  const c = codeOf(d, team);
  // 桌面：文字按钮；手机：复制图标 + 「码」字（G5 精简）
  return '<span class="bm-team-code">' +
    '<button type="button" class="bm-mini bm-team-share" data-share-team="' + team + '" title="复制分享码">' +
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>' +
      '<span class="bm-lbl">复制分享码</span>' +
      '<span class="bm-code-text">码</span>' +
    '</button>' +
    (c ? '<button type="button" class="bm-mini ghost bm-reissue" data-issue="' + team + '" title="重新生成，旧码立刻失效">' +
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>' +
      '<span class="bm-lbl">换一个</span></button>' : '') +
    '</span>';
}

/* 点「复制分享码」：没有就先生成，然后连文案一起复制 */
async function shareTeamToClipboard(d, team, btn) {
  let code = codeOf(d, team);
  try {
    if (!code) {
      busy(btn, true, '生成中…');
      const res = await SB.rpc('bill_issue_code', { p_bill_id: d.id, p_team: team });
      code = res.code;
      const a = ST.access[d.id] || {};
      a.codes = a.codes || {};
      a.codes[team] = code;
      if (!a.team) { a.team = team; a.code = code; }
      ST.access[d.id] = a;
      saveAccess();
    }
    const text = shareCodeText(team, code);
    try {
      await copyText(text);
      toast('已复制第 ' + team + ' 队的分享码，直接发给队长');
    } catch (e) {
      prompt('复制这段话发给第 ' + team + ' 队队长：', text);
    }
    renderBillDetail(d);   // 刷新出「换一个」按钮
  } catch (e) {
    toast(e.message || '生成分享码失败', 'err');
    busy(btn, false);
  }
}

/* 复制出去的那一整句话（队长照着粘贴就能查） */
function shareCodeText(team, code) {
  const d = ST.bill;
  const leader = ((d && d.members) || []).find(m => Number(m.team) === Number(team) && m.leader);
  const name = (leader && leader.name) || '队长';
  const who = (name === '队长') ? '队长' : ('「' + name + '」队长');
  const url = location.origin + location.pathname + '?paste=1';
  const tag = (d && d.bill_date ? d.bill_date + ' ' : '') + (d && d.raid_type ? d.raid_type : '') +
    (d && d.bill_name ? ' · ' + d.bill_name : '');
  return '【账单码】' + url + ' ' + who + '，这是你的队伍分享码 ' + code +
         (tag ? '（' + tag + ' · 第 ' + team + ' 队）' : '') +
         '。打开链接会自动弹出粘贴窗口，把整段话粘进去，就能打开账单给本队队友的账单打勾。';
}

/* 认证码那一段话 */
function certCodeText(name, code) {
  const url = location.origin + location.pathname + '?cert=1';
  const who = name ? ('「' + name + '」') : '';
  return '【认证码】' + url + ' 尊敬的' + who + '团长您好，恭喜通过认证。打开链接会自动弹出兑换窗口，' +
         '把整段话粘进去，就成为认证团长（没弹出就点右上角的认证按钮）。' +
         '您的认证码：' + code + '（仅限本人使用，用一次即失效）';
}

function bindDetailEvents(d) {
  // 「给团长送锦旗」在评价区里（body 渲染完才有这个节点），所以放在这儿绑
  const bannerBtn = $('bmBannerBtn');
  if (bannerBtn) {
    // 这张账单我送过没有（看送出记录，团长删了锦旗也算）
    let mySent = false;
    if (Auth.isOn() && d.owner_uid) {
      SB.rpc('banner_sent_info', { p_bill_id: d.id }).then(function (res) {
        if (!res || !res.sent) return;
        mySent = true;
        bannerBtn.classList.add('bm-banner-off');
        bannerBtn.title = '你已经给这张账单送过锦旗了';
      }).catch(function () {});
    }
    bannerBtn.addEventListener('click', () => {
      if (!Auth.isOn()) {
        showAnchorTip(bannerBtn, '登录后才能给团长送锦旗', 'err');
        return;
      }
      // 「不能给自己送」拦在这一层，别等打开制作窗口才说
      if (d.owner_uid && String(d.owner_uid) === String(Auth.uid())) {
        showAnchorTip(bannerBtn, '不能给自己送锦旗', 'err');
        return;
      }
      if (mySent) {
        showAnchorTip(bannerBtn, '你已经给这张账单送过锦旗了，不能再送', 'err');
        return;
      }
      if (!d.owner_certified) {
        showAnchorTip(bannerBtn, '这位团长还没认证，锦旗墙还没开', 'err');
        return;
      }
      if (!billSettled(d)) {
        showAnchorTip(bannerBtn, '这张账单还没结清，结清后才能送锦旗', 'err');
        return;
      }
      openBanner({
        ownerUid: d.owner_uid,
        ownerName: d.owner_name,
        billId: d.id,
        members: d.reviewable || []      // 只给「名单里非团长的人」，团长不参与赠送
      });
    });
  }
  // 固定工资人员的勾单独处理：他们不在 bill_member 里，走 bill_set_fixed_paid
  $$('.bm-check-fixed', $('bmBody')).forEach(cb => {
    cb.addEventListener('change', async () => {
      const idx = parseInt(cb.dataset.fixedIdx, 10);
      const field = cb.dataset.field;
      const want = cb.checked;
      cb.disabled = true;
      try {
        const res = await SB.rpc('bill_set_fixed_paid', {
          p_bill_id: d.id, p_index: idx, p_field: field, p_value: want
        });
        const arr = (d.payload && Array.isArray(d.payload.fixed)) ? d.payload.fixed : [];
        const f = arr[idx];
        if (f) { if (field === 'gold') f.gold_paid = want; else f.rmb_paid = want; }
        d.unsettled_gold = res.unsettled_gold;
        d.unsettled_rmb = res.unsettled_rmb;
        updateDetailFacts(d);
        toast(want ? '记下了：已给' : '已取消勾选');
      } catch (e) {
        cb.checked = !want;
        toast(e.message || '改不动这个勾', 'err');
      } finally {
        cb.disabled = false;
      }
    });
  });

  $$('.bm-check', $('bmBody')).forEach(cb => {
    if (cb.dataset.fixedIdx !== undefined) return;   // 固定人员那条已经单独绑过
    cb.addEventListener('change', async () => {
      const mid = parseInt(cb.dataset.mid, 10);
      const field = cb.dataset.field;
      const want = cb.checked;
      const code = sessCodeOf(d.id);
      cb.disabled = true;
      try {
        const res = await SB.rpc('bill_set_paid', {
          p_bill_id: d.id, p_member_id: mid, p_field: field, p_value: want, p_code: code || ''
        });
        // 更新本地模型
        const m = (d.members || []).find(x => x.id === mid);
        if (m) { if (field === 'gold') m.gold_paid = res.gold_paid; else m.rmb_paid = res.rmb_paid; }
        d.unsettled_gold = res.unsettled_gold;
        d.unsettled_rmb = res.unsettled_rmb;
        // 只刷新这一行的状态标签和数据条，避免整表重绘
        syncDetailPaidLabels(cb.closest('tr'), d, m);
        updateDetailFacts(d);
        toast(want ? '记下了：已给' : '已取消勾选');
        loadCloud(ST.query.page || 1);
      } catch (e) {
        cb.checked = !want;
        toast(e.message || '改不动这个勾', 'err');
      } finally {
        cb.disabled = false;
      }
    });
  });

  // 手机：点金额看权重，两项都有时点「口/口」弹确认单
  if (window.matchMedia && window.matchMedia('(max-width: 620px)').matches) {
    $$('.bm-members-table .bm-m-amt', $('bmBody')).forEach(btn => {
      btn.addEventListener('click', () => showAnchorTip(btn, '权重：' + (btn.dataset.weight || '0')));
    });
    $$('.bm-m-pair[data-pair]', $('bmBody')).forEach(btn => {
      btn.addEventListener('click', () => openMemberPaySheet(d, parseInt(btn.dataset.pair, 10)));
    });
    $$('.bm-m-pair[data-fixed-pair]', $('bmBody')).forEach(btn => {
      btn.addEventListener('click', () => openFixedPaySheet(d, parseInt(btn.dataset.fixedPair, 10)));
    });
  }

  $$('[data-issue]', $('bmBody')).forEach(btn => {
    btn.addEventListener('click', async () => {
      const team = parseInt(btn.dataset.issue, 10);
      const has = codeOf(d, team);
      if (has && !confirm('重新生成第 ' + team + ' 队的分享码？\n旧码会立刻失效，已经发出去的链接打不开了。')) return;
      try {
        busy(btn, true, '生成中…');
        const res = await SB.rpc('bill_issue_code', { p_bill_id: d.id, p_team: team });
        const a = ST.access[d.id] || {};
        a.codes = a.codes || {};
        a.codes[team] = res.code;
        if (!a.team) { a.team = team; a.code = res.code; }
        ST.access[d.id] = a;
        saveAccess();
        renderBillDetail(d);
        toast('第 ' + team + ' 队分享码已生成，点「复制分享码」发给队长');
      } catch (e) {
        toast(e.message || '生成失败', 'err');
        busy(btn, false);
      }
    });
  });

  $$('[data-share-team]', $('bmBody')).forEach(btn => {
    btn.addEventListener('click', () => shareTeamToClipboard(d, parseInt(btn.dataset.shareTeam, 10), btn));
  });
}

/* ============================================================
 * 10. 查询页（云端 / 本地文件夹 两个来源）
 * ============================================================ */
const PAGE_SIZE = 20;

let dirHandle = null;          // 当前选中的文件夹（File System Access）
let dirReady = false;          // 本次会话是否已确认过权限

/* ---------- 骨架屏（查询列表 / 账单详情） ----------
 * 请求超过 200ms 才显示占位，避免快请求闪一下；回来 / 失败时清掉。
 * 骨架结构复用真实卡片的布局类，视觉在 index.html 的 .sk* 样式里。 */
const SKEL_DELAY = 200;

/* 延迟显示：返回 cancel 函数；cancel 后即使计时器还在跑也不会再显示 */
function skelDelay(show) {
  let done = false;
  const timer = setTimeout(function () { if (!done) show(); }, SKEL_DELAY);
  return function () { done = true; clearTimeout(timer); };
}

function skSrHtml() {
  return '<span class="sk-sr" role="status">正在加载…</span>';
}

function billCardSkeletonHtml() {
  return '<div class="q-bill sk-card" aria-hidden="true">' +
    '<div class="q-bill-date-cell">' +
      '<span class="sk sk-date"></span><span class="sk sk-date-sub"></span>' +
    '</div>' +
    '<div class="q-bill-main">' +
      '<div class="q-bill-top"><span class="sk sk-pill"></span></div>' +
      '<span class="q-bill-leader"><span class="sk sk-avatar"></span><span class="sk sk-leader"></span></span>' +
    '</div>' +
    '<div class="q-bill-right">' +
      '<div class="q-bill-figures">' +
        '<span class="q-bill-rate"><span class="sk sk-rate"></span></span>' +
        '<div class="q-bill-actions"><span><span class="sk sk-fig"></span></span><span><span class="sk sk-fig sk-fig2"></span></span></div>' +
      '</div>' +
      '<span class="sk sk-open"></span>' +
    '</div>' +
    '<div class="q-bill-status-wrap"><span class="q-bill-status sk sk-status"></span></div>' +
  '</div>';
}

function lineCardSkeletonHtml() {
  return '<div class="q-line sk-card" aria-hidden="true">' +
    '<div class="q-line-main">' +
      '<div class="q-line-top"><span class="sk sk-name"></span><span class="sk sk-tag"></span></div>' +
      '<div class="q-line-sub"><span class="sk sk-sub"></span></div>' +
    '</div>' +
    '<div class="q-line-amt"><span class="sk sk-amt"></span><span class="sk sk-amt2"></span></div>' +
    '<span class="sk sk-open sk-line-open"></span>' +
  '</div>';
}

function localCardSkeletonHtml() {
  return '<div class="q-bill q-bill--local sk-card sk-local" aria-hidden="true">' +
    '<div class="q-bill-main">' +
      '<div class="q-bill-top"><span class="sk sk-date"></span><span class="sk sk-pill"></span><span class="sk sk-state"></span></div>' +
      '<div class="q-bill-meta"><span class="sk sk-meta"></span><span class="sk sk-meta"></span><span class="sk sk-meta"></span></div>' +
    '</div>' +
    '<div class="q-bill-right"><span class="sk sk-btn"></span><span class="sk sk-btn"></span></div>' +
  '</div>';
}

function querySkeletonHtml(kind) {
  const one = kind === 'line' ? lineCardSkeletonHtml : (kind === 'local' ? localCardSkeletonHtml : billCardSkeletonHtml);
  const n = kind === 'line' ? 6 : (kind === 'local' ? 4 : 5);
  let h = skSrHtml();
  for (let i = 0; i < n; i++) h += one();
  return h;
}

function skHeadRowHtml(widths) {
  return '<div class="sk-tr sk-thead">' + widths.map(function (w) {
    return '<span class="sk" style="width:' + w + '%"></span>';
  }).join('') + '</div>';
}

function skRowHtml(widths) {
  return '<div class="sk-tr">' + widths.map(function (w) {
    return '<span class="sk sk-cell" style="width:' + w + '%"></span>';
  }).join('') + '</div>';
}

function detailBodySkeletonHtml() {
  const itemHead = [22, 8, 13, 14, 9];
  const itemRow = [24, 7, 12, 13, 10];
  const memHead = [7, 20, 14, 14, 10, 10];
  const memRow = [7, 22, 13, 13, 9, 9];
  let h = '<div class="sk-detail" aria-hidden="true">';
  h += '<div class="sk-sec"><span class="sk sk-sec-title"></span><div class="sk-table">' +
    skHeadRowHtml(itemHead) + skRowHtml(itemRow) + skRowHtml(itemRow) + skRowHtml(itemRow) +
    '</div></div>';
  h += '<div class="sk-sec"><span class="sk sk-sec-title"></span><div class="sk-table">' +
    skHeadRowHtml(memHead) + skRowHtml(memRow) + skRowHtml(memRow) + skRowHtml(memRow) + skRowHtml(memRow) +
    '</div></div>';
  h += '<div class="sk-sec"><span class="sk sk-sec-title"></span>' +
    '<div class="sk-rv"><span class="sk sk-rv-line" style="width:34%"></span><span class="sk sk-rv-line" style="width:82%"></span></div>' +
    '<div class="sk-rv"><span class="sk sk-rv-line" style="width:28%"></span><span class="sk sk-rv-line" style="width:66%"></span></div>' +
    '</div>';
  h += '</div>';
  return h;
}

/* 详情弹层打开时的整块骨架：头部日期 / 标题 / 团长行 / 操作条 / 主体 */
function paintDetailSkeleton() {
  $('bmDate').innerHTML = '<span class="sk sk-d-date" aria-hidden="true"></span><span class="sk sk-d-date-sub" aria-hidden="true"></span>';
  $('bmTitle').innerHTML = '<span class="sk sk-d-title" aria-hidden="true"></span>';
  $('bmSub').innerHTML = '<span class="sk sk-d-sub" aria-hidden="true"></span>';
  $('bmUploaded').innerHTML = '<span class="sk sk-d-up" aria-hidden="true"></span>';
  const chip = '<span class="sk sk-chip"></span>';
  const tool = '<span class="sk sk-tool"></span>';
  $('bmBar').innerHTML =
    '<div class="bm-facts" aria-hidden="true">' + chip + chip + chip + chip + '</div>' +
    '<div class="bm-tools" aria-hidden="true">' +
      '<div class="bm-acts">' + tool + tool + '</div>' +
      '<div class="bm-tools-share">' + tool + tool + '</div>' +
    '</div>';
  $('bmBody').innerHTML = skSrHtml() + detailBodySkeletonHtml();
}

function reviewSkeletonHtml() {
  let h = skSrHtml();
  for (let i = 0; i < 2; i++) {
    h += '<div class="bm-review-row" aria-hidden="true">' +
      '<div class="rv-top"><span class="sk sk-rev-top"></span></div>' +
      '<div class="rv-text"><span class="sk sk-rev-line"></span></div>' +
    '</div>';
  }
  return h;
}

/* ---------- 过滤面板 ---------- */
function currentFilters() {
  return {
    name: ($('qName') && $('qName').value || '').trim(),
    item: ($('qItem') && $('qItem').value || '').trim(),
    date_from: $('qFrom').value || '',
    date_to: $('qTo').value || '',
    raid_type: ($('qRaid').value || '').trim(),
    owner: ($('qOwner').value || '').trim(),
    only_claim: $('qOnlyClaim').checked,
    hide_settled: $('qHideSettled').checked,
    unpaid_only: $('qUnpaidOnly').checked,
    certified_only: $('qCertified') ? $('qCertified').checked : false,
    mine: $('qMine') ? $('qMine').checked : false,
    followed: $('qFollowed') ? $('qFollowed').checked : false
  };
}

function anyFilterOn() {
  const f = currentFilters();
  return !!(f.name || f.item || f.date_from || f.date_to || f.raid_type || f.owner ||
            f.only_claim || f.hide_settled || f.unpaid_only || f.certified_only || f.mine ||
            f.followed);
}

function toggleFilters(force) {
  const box = $('qFilters');
  const btn = $('qFilterBtn');
  if (!box) return;
  const open = (force !== undefined) ? !!force : (box.style.display === 'none');
  box.style.display = open ? '' : 'none';
  if (btn) btn.classList.toggle('is-active', open);
}

/* 过滤窗：chip 选中态跟着勾选框走；「只看我发布的 / 只看我关注的」未登录时禁用 */
function syncFilterChips() {
  $$('.qf-chip').forEach(chip => {
    const input = chip.querySelector('input');
    if (input) chip.classList.toggle('is-on', !!input.checked);
  });
  const on = Auth.isOn();
  const setAuthChip = function (wrapId, inputId, onTitle, offTitle) {
    const wrap = $(wrapId);
    const input = $(inputId);
    if (!wrap || !input) return;
    input.disabled = !on;
    wrap.classList.toggle('is-disabled', !on);
    wrap.title = on ? onTitle : offTitle;
  };
  setAuthChip('qMineWrap', 'qMine', '只看当前账号发布的账单', '登录后才能按发布者筛选');
  setAuthChip('qFollowedWrap', 'qFollowed', '只看我关注的账单', '登录后才能按关注筛选');
  const hint = $('qFilterHint');
  if (hint) {
    const f = currentFilters();
    const n = [f.date_from, f.date_to, f.raid_type, f.item, f.owner,
      f.only_claim, f.hide_settled, f.unpaid_only, f.certified_only, f.mine, f.followed].filter(Boolean).length;
    hint.textContent = n ? ('已启用 ' + n + ' 个筛选条件') : '按时间、内容、发布者、状态筛账单';
  }
}

/* ---------- 云端列表 ---------- */
/* 测试账单（__TEST / __E2E / __PAGE）只在本地开发环境显示：
   线上用户查询时默认被后端过滤掉，避免看到一堆测试数据。
   判断依据是访问主机 —— 本地 / 私有网段算测试环境，正式域名算线上。
   后端 bill_search / bill_lines 的 include_test 默认 false。 */
const IS_DEV_HOST = (function () {
  const h = (location.hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h === '' ||
    /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /\.local$/.test(h);
})();

let cloudPaintSeq = 0;
let cloudReqSeq = 0;

async function loadCloud(page) {
  if (ST.query.loading) return;
  ST.query.loading = true;
  const reqSeq = ++cloudReqSeq;

  const box = $('qResult');
  const rbtn = $('qRefreshBtn');
  busy(rbtn, true, '刷新中…');
  // 请求超过 200ms 还没回来才显示骨架；先保留旧列表，避免快请求闪一下
  const cancelSkel = skelDelay(function () {
    if (!box || !ST.query.loading) return;
    box.innerHTML = querySkeletonHtml(ST.query.view === 'line' ? 'line' : 'bill');
    const pg = $('qPager');
    if (pg) pg.innerHTML = '';
    const cnt = $('qCount');
    if (cnt) cnt.textContent = '';
  });

  try {
    const f = currentFilters();
    // 填了「角色名」才按人看明细，否则一律按账单
    ST.query.view = f.name ? 'line' : 'bill';

    const p = Object.assign(f, {
      limit: PAGE_SIZE,
      offset: Math.max(0, (page - 1) * PAGE_SIZE),
      include_test: IS_DEV_HOST
    });
    const fn = ST.query.view === 'bill' ? 'bill_search' : 'bill_lines';
    const res = await SB.rpc(fn, { p: p });
    const rows = (res && res.rows) || [];
    const view = ST.query.view;
    const paintSeq = ++cloudPaintSeq;

    ST.query.total = (res && res.total) || 0;
    ST.query.page = page;

    const paint = function () {
      if (!rows.length) {
        box.innerHTML = '<div class="q-empty">' + (page > 1
          ? '这一页没有内容了，回上一页看看。'
          : (anyFilterOn() ? '没有符合条件的账单，换个条件或放宽日期试试。' : '云端还没有账单。'))
          + '</div>';
      } else {
        box.innerHTML = (view === 'bill' ? rows.map(billCardHtml) : rows.map(lineCardHtml)).join('');
        bindOpenBtns(box);
        bindWallLinks(box);
      }
      renderPager(ST.query.total, page);

      const cnt = $('qCount');
      if (cnt) cnt.textContent = ST.query.total
        ? ('共 ' + ST.query.total + (view === 'line' ? ' 人' : ' 张'))
        : '';
    };
    paint();

    // 团长铭牌 / 星级 / 累计好评率是第二段数据，不再挡首屏：
    // 先出账单卡片，leader_cards 回来后补一次；期间用户换了页 / 重新筛选就不动。
    if (rows.length) {
      loadLeaderCards(rows.map(r => r.owner_uid)).then(function () {
        // 这期间又发起了新的查询（比如切到按角色名查明细）就别用旧结果重画，
        // 否则会把新查询的骨架 / 新结果盖回旧列表
        if (reqSeq !== cloudReqSeq) return;
        if (paintSeq === cloudPaintSeq && ST.query.page === page) paint();
      });
    }
  } catch (e) {
    console.error('[loadCloud]', e);
    if (box) box.innerHTML = '<div class="q-empty">' + ESC(e.message || '加载失败') + '</div>';
  } finally {
    cancelSkel();
    ST.query.loading = false;
    busy(rbtn, false);
  }
}

function bindOpenBtns(root) {
  $$('[data-open-bill]', root).forEach(btn => {
    if (btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => openBill(btn.dataset.openBill, { highlight: currentFilters().name }));
  });
}

function renderPager(total, page) {
  const box = $('qPager');
  if (!box) return;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total <= PAGE_SIZE) { box.innerHTML = ''; return; }
  box.innerHTML =
    '<button type="button" class="q-page" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
    '<span class="q-page-info">第 ' + page + ' / ' + pages + ' 页</span>' +
    '<button type="button" class="q-page" data-page="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>下一页</button>';
  $$('.q-page', box).forEach(b => {
    b.addEventListener('click', () => {
      const p = parseInt(b.dataset.page, 10);
      if (p >= 1 && p <= pages) {
        loadCloud(p);
        const card = $('paneQuery');
        if (card) window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });
}

/* ---------- 本地文件夹 ---------- */
async function pickLocalFolder() {
  if (!window.showDirectoryPicker) {
    toast('这个浏览器不支持选文件夹，请用 Chrome 或 Edge', 'err');
    return null;
  }
  try {
    const h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'xsb-bill-folder' });
    dirHandle = h;
    dirReady = true;
    await Store.metaPut('dirName', h.name);
    savedDirName = h.name;
    try { await Store.metaPut('dirHandle', h); } catch (e) { /* 有些浏览器不能存 handle */ }
    renderFolderName();
    updateFolderBtn();
    return h;
  } catch (e) {
    if (e && e.name === 'AbortError') return null;
    throw e;
  }
}

function renderFolderName() {
  const el = $('qFolderName');
  if (!el) return;
  el.textContent = dirHandle ? dirHandle.name : '还没选';
}

async function ensureFolder(interactive) {
  if (dirHandle && dirReady) return dirHandle;

  if (dirHandle) {
    const perm = await dirHandle.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
    if (perm === 'granted') { dirReady = true; renderFolderName(); return dirHandle; }
  }

  if (!dirHandle) {
    const saved = await Store.metaGet('dirHandle');
    if (saved) {
      const perm = await saved.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
      dirHandle = saved;
      if (perm === 'granted') { dirReady = true; renderFolderName(); return dirHandle; }
    }
  }

  if (!interactive) return null;

  // 需要用户点一下授权（浏览器要求手势）
  if (dirHandle) {
    const r = await dirHandle.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
    if (r === 'granted') { dirReady = true; renderFolderName(); return dirHandle; }
  }
  return pickLocalFolder();
}

async function readLocalBills() {
  const h = await ensureFolder(false);
  if (!h) return null;

  const out = [];
  try {
    for await (const entry of h.values()) {
      if (!entry || entry.kind !== 'file') continue;
      if (!/\.json$/i.test(entry.name)) continue;
      try {
        const file = await entry.getFile();
        const txt = await file.text();
        const data = JSON.parse(txt);
        const bill = data.bill || data;
        if (!bill || typeof bill !== 'object') continue;
        out.push({
          fileName: entry.name,
          savedAt: Number(data.savedAt) || file.lastModified || 0,
          localId: data.localId || bill.public_id || '',
          cloudId: data.cloudId || bill.public_id || null,
          bill: bill
        });
      } catch (e) { /* 坏文件跳过 */ }
    }
  } catch (e) {
    console.warn('[readLocalBills]', e);
    toast('读文件夹失败：' + (e.message || e.name), 'err');
    return null;
  }

  out.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return out;
}

async function fetchCloudVersions(ids) {
  const clean = Array.from(new Set(ids.filter(x => /^[0-9a-f-]{36}$/i.test(x || ''))));
  if (!clean.length) return {};
  try {
    const res = await SB.rpc('bill_versions', { p_ids: clean });
    return res || {};
  } catch (e) {
    console.warn('[bill_versions]', e);
    return {};
  }
}

let localLoadSeq = 0;

async function loadLocal() {
  const box = $('qLocalResult');
  const rbtn = $('qLocalRefreshBtn');
  const seq = ++localLoadSeq;
  busy(rbtn, true, '读取中…');
  // 读文件夹超过 200ms 还没结果才显示骨架
  const cancelSkel = skelDelay(function () {
    if (seq !== localLoadSeq || !box) return;
    box.innerHTML = querySkeletonHtml('local');
    const cnt = $('qCount');
    if (cnt) cnt.textContent = '';
  });

  try {
    const list = await readLocalBills();
    if (!list) {
      if (box) {
        box.innerHTML = '<div class="q-empty">还没有选文件夹，或者还没给文件夹授权。<br>' +
          '点上面的「选择文件夹」挑一个存账单的目录；下次打开点「重新读取」会再问一次权限。</div>';
      }
      ST.local.list = [];
      return;
    }
    ST.local.list = list;
    ST.local.versions = await fetchCloudVersions(list.map(x => x.localId));
    renderLocalRows();
  } catch (e) {
    console.error('[loadLocal]', e);
    if (box) box.innerHTML = '<div class="q-empty">' + ESC(e.message || '读取失败') + '</div>';
  } finally {
    cancelSkel();
    busy(rbtn, false);
  }
}

function localBillState(rec) {
  const v = ST.local.versions[rec.localId];
  if (!v) return 'green';          // 云端还没有
  const cloudTs = new Date(v).getTime();
  const localTs = Number(rec.savedAt) || 0;
  return cloudTs > localTs + 1000 ? 'cloud' : 'gray';
}

function renderLocalRows() {
  const box = $('qLocalResult');
  if (!box) return;
  const list = ST.local.list || [];
  if (!list.length) {
    box.innerHTML = '<div class="q-empty">这个文件夹里还没有账单文件（`*.json`）。<br>' +
      '在编辑页点「本地保存」就会写进来。</div>';
    return;
  }

  const f = currentFilters();
  const qName = (f.name || '').toLowerCase();
  const qItem = (f.item || '').toLowerCase();
  const rows = list.filter(rec => {
    const b = rec.bill || {};
    if (f.date_from && String(b.bill_date || '') < f.date_from) return false;
    if (f.date_to && String(b.bill_date || '') > f.date_to) return false;
    if (f.raid_type && String(b.raid_type || '').toLowerCase().indexOf(f.raid_type.toLowerCase()) < 0) return false;
    if (f.owner && String(b.owner_name || '').toLowerCase().indexOf(f.owner.toLowerCase()) < 0) return false;
    if (f.only_claim) {
      const hasSell = (b.items || []).some(i => i.status === 'sell');
      if (hasSell) return false;
    }
    if (f.hide_settled || f.unpaid_only) {
      const anyUnpaid = (b.members || []).some(m => (num(m.gold_final) > 0 && !m.gold_paid) || (num(m.rmb_final) > 0 && !m.rmb_paid));
      if (!anyUnpaid) return false;
    }
    // 本地账单一般就是自己存的；带了 owner_uid 就按当前账号比
    if (f.mine) {
      const myUid = Auth.uid();
      if (myUid && b.owner_uid && String(b.owner_uid) !== String(myUid)) return false;
    }
    // 关注记录只在云端；本地文件夹判断不了，开了这个筛选就先不列本地账单
    if (f.followed) return false;
    if (qName && !(b.members || []).some(m => String(m.name || '').toLowerCase().indexOf(qName) >= 0)) return false;
    if (qItem && !(b.items || []).some(i => String(i.name || '').toLowerCase().indexOf(qItem) >= 0)) return false;
    return true;
  });

  const cnt = $('qCount');
  if (cnt) cnt.textContent = rows.length ? ('本地 ' + rows.length + ' 份') : '';

  if (!rows.length) {
    box.innerHTML = '<div class="q-empty">文件夹里没有符合当前过滤条件的账单。</div>';
    return;
  }
  box.innerHTML = rows.map(localCardHtml).join('');
  bindOpenBtns(box);

  $$('[data-local-import]', box).forEach(btn => {
    btn.addEventListener('click', () => importLocal(btn.dataset.localImport));
  });
}

function localCardHtml(rec) {
  const b = rec.bill || {};
  const state = localBillState(rec);
  const idx = (ST.local.list || []).indexOf(rec);
  const hasCloud = state !== 'green';

  let badge = '';
  const dotCls = state === 'cloud' ? 'dot-cloud' : (state === 'green' ? 'dot-green' : 'dot-gray');
  if (state === 'cloud') badge = '<span class="q-state q-state-cloud">云端有更新</span>';
  else if (state === 'green') badge = '<span class="q-state q-state-green">云端还没有</span>';
  else badge = '<span class="q-state q-state-gray">两边一致</span>';
  badge = '<span class="q-dot ' + dotCls + '"></span>' + badge;

  const anySell = (b.items || []).some(i => i.status === 'sell');
  const st = anySell ? '<span class="bst-pill bst-sell">待售</span>' : '<span class="bst-pill bst-claim">可领</span>';

  const totalG = (b.members || []).reduce((s, m) => s + num(m.gold_final), 0);
  const totalR = (b.members || []).reduce((s, m) => s + num(m.rmb_final), 0);

  return '<div class="q-bill q-bill--local">' +
    '<div class="q-bill-main">' +
      '<div class="q-bill-top">' +
        '<span class="q-bill-date">' + ESC(b.bill_date || '—') + '</span>' +
        '<span class="q-bill-raid">' + ESC(b.raid_type || '未填远征类型') + '</span>' +
        st + badge +
      '</div>' +
      '<div class="q-bill-meta">' +
        '<span>' + (b.members || []).length + ' 人</span>' +
        '<span>金币 <b>' + (totalG ? totalG.toFixed(2) : '—') + '</b></span>' +
        '<span>人民币 <b>' + (totalR ? '¥' + totalR.toFixed(2) : '—') + '</b></span>' +
        '<span>存于 ' + ESC(shortTime(rec.savedAt ? new Date(rec.savedAt).toISOString() : '')) + '</span>' +
        '<span class="q-file">' + ESC(rec.fileName) + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="q-bill-right">' +
      (hasCloud ? '<button type="button" class="q-bill-open" data-open-bill="' + ESC(rec.localId) + '">看云端</button>' : '') +
      '<button type="button" class="q-bill-open" data-local-import="' + idx + '">导入编辑</button>' +
    '</div>' +
  '</div>';
}

function importLocal(idx) {
  const rec = (ST.local.list || [])[Number(idx)];
  if (!rec) return;
  const id = rec.localId || uuid();
  ST.localId = id;
  ST.cloudId = rec.cloudId || null;
  const ok = applyBill(Object.assign({ public_id: id }, rec.bill), { cloudDirty: !!rec.cloudId });
  if (!ok) { toast('这份文件的格式读不出来', 'err'); return; }
  switchPane('edit');
  toast('已从本地导入，改完点「保存并上传」');
}

/* ---------- 来源切换 / 刷新 ---------- */
function switchQSource(src) {
  ST.query.src = src === 'local' ? 'local' : 'cloud';
  $$('.q-src-btn').forEach(b => b.classList.toggle('is-active', b.dataset.src === ST.query.src));
  const cv = $('qCloudView'), lv = $('qLocalView');
  if (cv) cv.style.display = ST.query.src === 'cloud' ? '' : 'none';
  if (lv) lv.style.display = ST.query.src === 'local' ? '' : 'none';
  if (ST.query.src === 'local') {
    renderFolderName();
    const hasList = (ST.local.list || []).length > 0;
    if (hasList) renderLocalRows();
    else loadLocal();
  } else {
    loadCloud(ST.query.page || 1);
  }
}

function refreshQuery() {
  if (ST.query.src === 'local') loadLocal();
  else loadCloud(ST.query.page || 1);
}

/* ---------- 卡片渲染 ---------- */
/* 团长付队长模式下，队长那行要显示「整队税前总额」（和编辑页一致），
   队员显示扣税后各自到手的。队总额存在 payload.result.teams 里。 */
function teamTotalOf(d, team, which) {
  const teams = (d.payload && d.payload.result && Array.isArray(d.payload.result.teams))
    ? d.payload.result.teams : [];
  const t = teams.find(x => Number(x.team) === Number(team));
  if (!t) return null;
  const v = which === 'gold' ? t.totalG : t.totalR;
  if (v === undefined || v === null) return null;
  return num(v);
}

/* 团长付队长模式：队长实际从团长手里接的是整队税前总额（不是队长自己那份）。
   编辑页 / 详情页桌面端都按这个口径显示；手机端也必须走同一个函数，否则队长金额会少一截。 */
function memberDisplayAmount(d, m, which) {
  let val = which === 'gold' ? num(m.gold_final) : num(m.rmb_final);
  if (d.pay_mode === 'team' && m.leader) {
    const t = teamTotalOf(d, m.team, which);
    if (t !== null) val = t;
  }
  return val;
}

function bmAmountCell(d, m, which) {
  const val = memberDisplayAmount(d, m, which);
  if (val <= 0.004) return '<td class="num">—</td>';
  const isTeam = d.pay_mode === 'team';
  const payFrom = isTeam ? (m.leader ? '找团长' : '找队长') : '找团长';
  const payCls = (isTeam && !m.leader) ? 'pay-member' : 'pay-leader';
  const paid = which === 'gold' ? !!m.gold_paid : !!m.rmb_paid;
  const amt = paid ? '已领' : (d.status === 'pending' ? '待售' : '可领');
  const tagCls = paid ? 'tag-done' : (amt === '待售' ? 'tag-sell' : 'tag-claim');
  const txt = which === 'gold' ? fmtG(val) : '¥' + val.toFixed(2);
  return '<td class="num"><span class="bm-amt">' +
    '<span class="bm-amt-top"><span class="pay-from ' + payCls + '">' + payFrom + '</span>' +
    '<span class="amt-tag ' + tagCls + '">' + amt + '</span></span>' +
    '<span class="bm-amt-val">' + txt + '</span></span></td>';
}

function flashMemberRow(name) {
  const key = String(name || '').toLowerCase().trim();
  if (!key) return;
  const rows = $$('#bmBody .bm-table tbody tr');
  const hit = rows.find(tr => {
    const cell = tr.querySelector('.who');
    return cell && cell.textContent.toLowerCase().indexOf(key) >= 0;
  });
  if (!hit) return;
  hit.classList.add('bm-found');
  try { hit.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
}

function certTag(on) {
  if (!on) return '';
  return '<span class="vtag"><svg class="vtag-ico" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2 20 5v6c0 5-3.4 9.2-8 11-4.6-1.8-8-6-8-11V5l8-3Z"/>' +
    '<path d="m8.6 11.6 2.4 2.4 4.4-4.8"/></svg>认证团长</span>';
}

/* ============================================================
 * ⑧ 团长铭牌 / 星级
 * 等级按威望值：每张已结清账单基础 5 分 + 账单里每名成员 1 分。
 * 门槛必须和 sql/27-nameplate-points.sql 的 leader_nameplate_level() 一致。
 * ============================================================ */
const LEADER_BASE_POINTS = 5;
const LEADER_MEMBER_POINTS = 1;
const LEADER_LEVELS = [
  { key: 'diamond', label: '钻石', min: 720 },
  { key: 'tungsten', label: '钨钢', min: 300 },
  { key: 'gold', label: '黄金', min: 120 },
  { key: 'silver', label: '白银', min: 36 },
  { key: 'bronze', label: '青铜', min: 0 }
];

function leaderLevel(points) {
  points = Math.max(0, parseInt(points, 10) || 0);
  for (const l of LEADER_LEVELS) if (points >= l.min) return l;
  return LEADER_LEVELS[LEADER_LEVELS.length - 1];
}

function leaderLevelByIndex(idx) {
  idx = parseInt(idx, 10);
  if (!isFinite(idx)) return null;
  idx = Math.max(0, Math.min(LEADER_LEVELS.length - 1, idx));
  return LEADER_LEVELS[LEADER_LEVELS.length - 1 - idx];
}

function leaderLevelIndex(lv) {
  const i = LEADER_LEVELS.indexOf(lv);
  return i < 0 ? -1 : LEADER_LEVELS.length - 1 - i;
}

/* 等级只升不降：取「服务端记录的等级」和「按当前威望值算出的等级」中较高者。
 * 服务端记录的等级可能来自改规则之前，因而比按威望值算出的等级高；不能让它掉。 */
function leaderLevelForStats(stats) {
  const stored = (stats && stats.nameplate_level !== undefined)
    ? leaderLevelByIndex(stats.nameplate_level) : null;
  const byPoints = leaderLevel(stats && stats.nameplate_points);
  if (!stored) return byPoints;
  return leaderLevelIndex(byPoints) > leaderLevelIndex(stored) ? byPoints : stored;
}

function starLevel(rate) {
  const r = Number(rate);
  if (!isFinite(r)) return 0;
  if (r >= 0.95) return 5;
  if (r >= 0.80) return 4;
  if (r >= 0.60) return 3;
  if (r >= 0.40) return 2;
  return 1;
}

const RATING_LABELS = { 5: '好评如潮', 4: '多半好评', 3: '褒贬不一', 2: '多半差评', 1: '差评如潮' };

function starsHtml(stats) {
  const total = (stats && stats.review_total) || 0;
  const rated = total >= 5;
  const lv = rated ? starLevel(stats.rate) : 0;
  const star = (i) => '<svg viewBox="0 0 24 24" class="' + (i <= lv ? 'st-on' : 'st-off') +
    '" fill="' + (i <= lv ? '#fbbf24' : '#e2e8f0') + '" stroke-width="1.4" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5L2.6 9.4l6.5-.9L12 2.6Z"/></svg>';
  // 两行星：上 3 下 2（紧凑，不占一整行）
  const rows = '<span class="ls-row">' + [1, 2, 3].map(star).join('') + '</span>' +
               '<span class="ls-row">' + [4, 5].map(star).join('') + '</span>';
  const tip = rated
    ? ('好评率 ' + Math.round((Number(stats.rate) || 0) * 100) + '% · ' + total + ' 张有效账单 · ' + RATING_LABELS[lv])
    : ('有效账单还不够（' + total + '/5 张，5 人以上评价过才算）');
  const aria = rated ? ('好评率 ' + Math.round((Number(stats.rate) || 0) * 100) + '%，' + RATING_LABELS[lv]) : '暂无评分';
  return '<span class="leader-stars' + (rated ? '' : ' is-dim') + '" tabindex="0" data-tip="' + ESC(tip) +
    '" aria-label="' + ESC(aria) + '">' + rows + '</span>';
}

function leaderBadgeHtml(uid, name, certified, stats) {
  const label = name || '—';
  if (!certified || !uid) return '<span class="leader-name-plain">' + ESC(label) + '</span>';
  const n = Math.max(0, parseInt(stats && stats.settled_bills, 10) || 0);
  const people = Math.max(0, parseInt(stats && stats.settled_man_times, 10) || 0);
  const points = Math.max(0, parseInt(stats && stats.nameplate_points, 10) || 0);
  const lv = leaderLevelForStats(stats);
  // 气泡固定两行：第一行是身份和威望值，第二行是结清账单 / 带团人次。
  // 用换行符分段，显示时由 .leader-tip 的 white-space: pre-line 渲染成两行。
  const tipHead = '认证团长 · ' + lv.label + '铭牌' +
    ((stats && stats.nameplate_points !== undefined && stats.nameplate_points !== null)
      ? ' · 威望值 ' + points + ' 分' : '');
  const tipStats = (n || people) ? ('已结清 ' + n + ' 张账单 · 带团 ' + people + ' 人次') : '';
  const tip = [tipHead, tipStats].filter(Boolean).join('\n');
  return '<span class="leader-name lb-' + lv.key + '" tabindex="0" data-tip="' + ESC(tip) + '">' +
    '<span class="lb-clip" aria-hidden="true">' +
      '<span class="lb-tex"></span>' +
      '<span class="lb-shine"></span>' +
    '</span>' +
    '<svg class="lb-cert" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 20 5v6c0 5-3.4 9.2-8 11-4.6-1.8-8-6-8-11V5l8-3Z"/><path d="m8.6 11.6 2.4 2.4 4.4-4.8"/></svg>' +
    '<span class="lb-text">' + ESC(label) + '</span>' +
  '</span>' + starsHtml(stats);
}

function leaderRateHtml(stats) {
  if (!stats || (stats.review_total || 0) < 5) return '';
  const pct = Math.round((Number(stats.rate) || 0) * 100);
  return '<span class="leader-rate-pill" title="好评率 ' + pct + '% · ' + stats.review_total + ' 张有效账单">好评率 ' + pct + '%</span>';
}

/* 查询卡片 / 详情弹窗里的“这张账单的好评率”：只看这一张账单，不是团长累计。
 * 至少 5 个人评价过才显示好评率；不足 5 人时详情页只显示评价人数。 */
function billRateHtml(r, label) {
  const total = Number(r && r.review_total) || 0;
  if (total < 5) return '';
  const pct = Math.round((Number(r.review_rate) || 0) * 100);
  return '<span class="leader-rate-pill is-bill" title="这张账单好评率 ' + pct + '% · ' + total + ' 人评价">' +
    (label || '本单好评') + ' ' + pct + '%</span>';
}

async function loadLeaderCards(uids) {
  const list = Array.from(new Set((uids || []).filter(x => /^[0-9a-f-]{36}$/i.test(x || ''))));
  if (!list.length) return ST.leaderCards;
  try {
    const map = await SB.rpc('leader_cards', { p_uids: list });
    Object.assign(ST.leaderCards, map || {});
  } catch (e) { /* 拿不到就按普通名字显示 */ }
  return ST.leaderCards;
}

/* ============================================================
 * ⑧ 账单评价：好评 / 差评 / 文字评价
 * ============================================================ */
function reviewStatLine(d) {
  const total = d.review_total || 0;
  if (!total) return '还没有评价';
  if (total < 5) return total + ' 人评价';
  const pct = Math.round((d.review_rate || 0) * 100);
  return '好评率 ' + pct + '% · ' + total + ' 人评价';
}

function reviewSectionHtml(d, settled) {
  return '<div class="bm-review" id="bmReview">' +
    '<div class="bm-review-head">' +
      '<b>评价团长</b>' +
      '<span class="bm-review-stat" id="bmReviewStat">' + ESC(reviewStatLine(d)) + '</span>' +
      // 送锦旗紧跟好评率，左对齐；没登录也显示（灰的），点了提示要登录
      bannerGiftBtn(settled, !!d.owner_certified, Auth.isOn(),
        !!(d.owner_uid && Auth.isOn() && String(d.owner_uid) === String(Auth.uid()))) +
      '<span class="bm-bar-push"></span>' +
      '<div class="bm-review-actions" id="bmReviewActions"></div>' +
    '</div>' +
    '<div class="bm-review-list" id="bmReviewList"></div>' +
  '</div>';
}

function reviewVoteBtn(vote, on, locked) {
  const up = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';
  const down = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>';
  const cls = 'bm-vote-btn' + (on ? (vote > 0 ? ' is-on-up' : ' is-on-down') : '');
  return '<button type="button" class="' + cls + '" data-vote="' + vote + '"' + (locked ? ' disabled' : '') + '>' + (vote > 0 ? up : down) + (vote > 0 ? '好评' : '差评') + '</button>';
}

function paintReviewActions(d) {
  const box = $('bmReviewActions');
  if (!box) return;
  if (d.is_owner) {
    box.innerHTML = '<span class="bm-review-hint">团长不能评价自己的账单</span>' +
      '<button type="button" class="bm-vote-btn" id="bmViewAll">查看全部评价</button>';
    const vb = $('bmViewAll');
    if (vb) vb.addEventListener('click', () => openAllReviews(d));
    return;
  }
  if (d.my_review) {
    const mine = d.my_review.vote > 0 ? 1 : -1;
    const canEdit = !!d.my_review.can_edit;
    const lockTip = !canEdit
      ? '<span class="bm-review-hint">' + (d.review_closed ? '账单结清超过 7 天，评价已锁定' : '评价已超过 7 天，不能再改') + '</span>'
      : '';
    // 已评价：好评 / 差评里选中的那个保持高亮，旁边多一个「写评价」
    box.innerHTML = reviewVoteBtn(1, mine > 0, !canEdit) + reviewVoteBtn(-1, mine < 0, !canEdit) +
      (canEdit ? '<button type="button" class="bm-vote-btn" id="bmWriteReview">写评价</button>' : '') + lockTip;
    if (canEdit) {
      $$('#bmReviewActions .bm-vote-btn[data-vote]', box).forEach(b => {
        if (Number(b.dataset.vote) === mine) return; // 当前选中的那个不用再点
        b.addEventListener('click', () => doVote(d, Number(b.dataset.vote)));
      });
      const wb = $('bmWriteReview');
      if (wb) wb.addEventListener('click', () => openWriteReview(d));
    }
    return;
  }
  if (!d.can_review) {
    box.innerHTML = '<span class="bm-review-hint">' +
      (d.review_closed ? '账单结清超过 7 天，不能再补评价' : '这张账单的名单已经评满了') + '</span>';
    return;
  }
  box.innerHTML = reviewVoteBtn(1) + reviewVoteBtn(-1);
  $$('.bm-vote-btn', box).forEach(b => {
    b.addEventListener('click', () => doVote(d, Number(b.dataset.vote)));
  });
}

/* ---------- 可输入搜索的下拉（和账单编辑页物品栏同一套交互） ----------
 * items: [{ value, label, meta }]
 * 选中后 input.value = label，input.dataset.id = value（没选中就没有 dataset.id）
 */
function mountSearchSelect(opts) {
  opts = opts || {};
  const input = opts.input, panel = opts.panel, list = opts.list;
  if (!input || !panel || !list) return null;
  const items = (opts.items || []).slice();
  let filtered = items.slice();
  let active = 0;

  function paint() {
    list.innerHTML = filtered.length
      ? filtered.map(function (it, i) {
          return '<div class="combo-item' + (i === active ? ' active' : '') + '" data-idx="' + i + '">' +
            '<span class="combo-name">' + ESC(it.label || '') + '</span>' +
            (it.meta ? '<span class="combo-meta">' + ESC(it.meta) + '</span>' : '') + '</div>';
        }).join('')
      : '<div class="combo-empty">' + ESC(opts.empty || '没有匹配项') + '</div>';
    const el = list.querySelector('.combo-item.active');
    if (el) {
      const top = el.offsetTop, bottom = top + el.offsetHeight;
      if (top < panel.scrollTop) panel.scrollTop = top;
      else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight;
    }
  }
  function filter(q) {
    q = String(q == null ? '' : q).trim().toLowerCase();
    filtered = !q ? items.slice() : items.filter(function (it) {
      return String(it.label || '').toLowerCase().indexOf(q) >= 0 ||
             String(it.meta || '').toLowerCase().indexOf(q) >= 0;
    });
    active = 0;
    paint();
  }
  function show() { panel.classList.add('show'); filter(''); }
  function hide() { panel.classList.remove('show'); }
  function choose(i) {
    const it = filtered[i];
    if (!it) return;
    input.value = it.label || '';
    input.dataset.id = it.value;
    hide();
    if (opts.onPick) opts.onPick(it);
  }

  // 用 on* 属性而不是 addEventListener：同一个输入框再次挂载时会直接覆盖，不会越绑越多
  input.onfocus = show;
  input.oninput = function () { delete input.dataset.id; panel.classList.add('show'); filter(input.value); };
  input.onkeydown = function (ev) {
    const open = panel.classList.contains('show');
    if (!open) {
      if (ev.key === 'ArrowDown' || ev.key === 'Enter') { ev.preventDefault(); show(); }
      return;
    }
    if (ev.key === 'ArrowDown') { ev.preventDefault(); if (filtered.length) { active = (active + 1) % filtered.length; paint(); } }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (filtered.length) { active = (active - 1 + filtered.length) % filtered.length; paint(); } }
    else if (ev.key === 'Enter') { ev.preventDefault(); choose(active); }
    else if (ev.key === 'Escape') { ev.preventDefault(); hide(); }
    else if (ev.key === 'Tab') { hide(); }
  };
  input.onblur = function () { setTimeout(hide, 150); };
  list.onmousedown = function (ev) {
    const it = ev.target.closest('.combo-item');
    if (!it) return;
    ev.preventDefault();
    choose(parseInt(it.dataset.idx, 10));
  };

  const preset = opts.value == null ? '' : String(opts.value);
  if (preset) {
    const it = items.find(function (x) { return String(x.value) === preset; });
    if (it) { input.value = it.label || ''; input.dataset.id = it.value; }
  }
  return { items: items, show: show, hide: hide, choose: choose, input: input };
}

/* 名单 → 可搜索下拉的选项（写文字 / 改评价时才用） */
function reviewMemberItems(d) {
  return (d.reviewable || []).map(function (m) {
    return {
      value: String(m.id),
      label: m.name || '（未填名字）',
      meta: (m.team ? '第 ' + m.team + ' 队' : '') + (m.job ? ' · ' + m.job : '')
    };
  });
}

/* 点好评 / 差评直接生效，不选名单；写文字才需要署名 */
/* 只刷新评价区，不重开整个账单详情（否则页面会滚回顶部，看不到刚点的按钮） */
async function refreshReviews(d) {
  const fresh = await SB.rpc('bill_detail', { p_bill_id: d.id });
  d.my_review = fresh.my_review;
  d.can_review = fresh.can_review;
  d.review_closed = fresh.review_closed;
  d.settled_at = fresh.settled_at;
  d.review_total = fresh.review_total;
  d.review_likes = fresh.review_likes;
  d.review_dislikes = fresh.review_dislikes;
  d.review_rate = fresh.review_rate;
  const st = $('bmReviewStat');
  if (st) st.textContent = reviewStatLine(d);
  // 头部数据条里的好评率也要跟着变，不然点完好评头部还是旧数字
  const rateHtml = billRateHtml(d, '好评率');
  let rateBox = $('bmFactsRate');
  if (!rateBox && rateHtml) {
    rateBox = document.createElement('span');
    rateBox.id = 'bmFactsRate';
    const factsBox = document.querySelector('#bmBar .bm-facts');
    const pill = factsBox && factsBox.querySelector('.bst-pill');
    if (pill) pill.insertAdjacentElement('afterend', rateBox);
    else if (factsBox) factsBox.appendChild(rateBox);
    else rateBox = null;
  }
  if (rateBox) rateBox.innerHTML = rateHtml;
  await loadBillReviews(d);
}

async function doVote(d, vote) {
  try {
    await SB.rpc('bill_review_submit', {
      p_bill_id: d.id,
      p_member_id: null,
      p_vote: vote,
      // null = 只切换好评 / 差评，保留已经写过的文字
      p_comment: null
    });
    await refreshReviews(d);
    const btn = document.querySelector('#bmReviewActions .bm-vote-btn[data-vote="' + vote + '"]');
    showAnchorTip(btn || $('bmReviewActions'), vote > 0 ? '已给出好评' : '已给出差评');
  } catch (e) {
    toast(e.message || '评价失败', 'err');
  }
}

/* 「写评价」：好 / 差评已经点过之后，再补署名和文字（7 天内可改） */
function openWriteReview(d) {
  const r = d.my_review || {};
  const vote = r.vote > 0 ? 1 : -1;
  const members = reviewMemberItems(d);
  openUiModal({
    title: '写评价',
    bodyClass: 'is-picker',
    body:
      '<div class="bm-review-form">' +
        '<div class="bm-review-field">' +
          '<label class="bm-review-label">署名 <span>必填，从名单里选你自己</span></label>' +
          '<div class="combo inline">' +
            '<input type="text" id="reviewMember" class="xsb-input" placeholder="从名单里选一个名字" autocomplete="off" spellcheck="false">' +
            '<div class="combo-panel" id="reviewMemberPanel"><div class="combo-list" id="reviewMemberList"></div></div>' +
          '</div>' +
        '</div>' +
        '<div class="bm-review-field">' +
          '<label class="bm-review-label">想说的话</label>' +
          '<textarea id="reviewComment" maxlength="200" placeholder="比如：分账清楚、结账很快">' + ESC(r.comment || '') + '</textarea>' +
        '</div>' +
        '<p class="bm-review-tip">署名会显示在评价旁边；7 天内还能改。</p>' +
      '</div>',
    onMount: function () {
      // 不默认展开下拉，先让用户看到「署名 / 想说的话」两个字段；点署名输入框才展开
      mountSearchSelect({
        input: $('reviewMember'),
        panel: $('reviewMemberPanel'),
        list: $('reviewMemberList'),
        items: members,
        value: r.member_id,
        empty: '没有这个名字'
      });
      const ta = $('reviewComment');
      if (ta) setTimeout(function () { try { ta.focus(); } catch (e) {} }, 80);
    },
    buttons: [
      { label: '取消', cls: 'btn btn-secondary' },
      {
        label: '保存', cls: 'btn',
        onClick: async (close) => {
          const ta = $('reviewComment');
          const sel = $('reviewMember');
          const mid = (sel && sel.dataset.id) ? Number(sel.dataset.id) : 0;
          if (!mid) { toast('先从名单里选一个名字', 'err'); return; }
          try {
            await SB.rpc('bill_review_submit', {
              p_bill_id: d.id,
              p_member_id: mid,
              p_vote: vote,
              p_comment: ta ? String(ta.value || '').trim() : ''
            });
            toast('评价已保存');
            close();
            await refreshReviews(d);
          } catch (e) {
            toast(e.message || '保存失败', 'err');
          }
        }
      }
    ]
  });
}

/* 评价列表里的「谁评的」和「时间」：自动好评写明是结清后第 3 天补的 */
function reviewRowWho(r, withAccount) {
  if (r.is_auto) return '3 天未评价自动好评';
  return (r.reviewer_name && withAccount)
    ? ((r.member_name || '未署名') + '（账号：' + r.reviewer_name + '）')
    : (r.member_name || '未署名');
}
function reviewRowTime(r) {
  if (r.is_auto) return '结清后第 3 天 · ' + shortTime(r.created_at);
  return shortTime(r.created_at);
}

let reviewLoadSeq = 0;

async function loadBillReviews(d) {
  paintReviewActions(d);
  const box = $('bmReviewList');
  if (!box) return;
  const seq = ++reviewLoadSeq;
  // 评价是详情里的第二段数据：超过 200ms 还没回来才显示评价列表骨架
  const cancelSkel = skelDelay(function () {
    if (seq !== reviewLoadSeq || !box.isConnected) return;
    box.innerHTML = reviewSkeletonHtml();
  });
  try {
    const res = await SB.rpc('bill_reviews', { p_bill_id: d.id });
    cancelSkel();
    if (seq !== reviewLoadSeq || !box.isConnected) return; // 已换别的账单 / 详情重画过
    const rows = (res && res.rows) || [];
    const withText = rows.filter(r => String(r.comment || '').trim());
    if (!withText.length) {
      box.innerHTML = '<div class="bm-review-empty">还没有文字评价。' +
        (d.is_owner ? '点「查看全部评价」可以看纯好评 / 差评。' : '') + '</div>';
      return;
    }
    box.innerHTML = withText.slice(0, 30).map(r => {
      const up = r.vote > 0;
      const who = reviewRowWho(r, res.is_owner);
      return '<div class="bm-review-row">' +
        '<div class="rv-top">' +
          '<span class="bm-pill ' + (up ? 'bm-pill-claim' : 'bm-pill-sell') + '">' + (up ? '好评' : '差评') + '</span>' +
          '<span class="rv-name">' + ESC(who) + '</span>' +
          '<span>' + ESC(reviewRowTime(r)) + '</span>' +
        '</div>' +
        (r.comment ? '<div class="rv-text">' + ESC(r.comment) + '</div>' : '') +
      '</div>';
    }).join('') +
    (withText.length > 30 ? '<div class="bm-review-empty">还有 ' + (withText.length - 30) + ' 条…</div>' : '');
  } catch (e) {
    cancelSkel();
    if (seq !== reviewLoadSeq || !box.isConnected) return;
    box.innerHTML = '<div class="bm-review-empty">评价读不到，稍后再试</div>';
  }
}

/* 仅账单创建人：弹窗看全部评价（含纯好评 / 差评） */
async function openAllReviews(d) {
  try {
    const res = await SB.rpc('bill_reviews', { p_bill_id: d.id });
    const rows = (res && res.rows) || [];
    const html = rows.length ? rows.map(r => {
      const up = r.vote > 0;
      const who = reviewRowWho(r, true);
      return '<div class="bm-review-row">' +
        '<div class="rv-top">' +
          '<span class="bm-pill ' + (up ? 'bm-pill-claim' : 'bm-pill-sell') + '">' + (up ? '好评' : '差评') + '</span>' +
          '<span class="rv-name">' + ESC(who) + '</span>' +
          '<span>' + ESC(reviewRowTime(r)) + '</span>' +
        '</div>' +
        (r.comment ? '<div class="rv-text">' + ESC(r.comment) + '</div>' : '') +
      '</div>';
    }).join('') : '<div class="bm-review-empty">还没有人评价。</div>';
    openUiModal({
      title: '全部评价（' + rows.length + ' 条）',
      body: html,
      buttons: [{ label: '关闭', cls: 'btn btn-secondary' }]
    });
  } catch (e) {
    toast(e.message || '评价读不到，稍后再试', 'err');
  }
}

function bannerWallLink(uid, name, certified) {
  if (!certified || !uid) return '';
  return '<button type="button" class="q-banner-link" data-banner-wall="' + ESC(uid) +
    '" data-banner-name="' + ESC(name || '团长') + '" title="看这位团长的锦旗墙">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 4h18"/>' +
    '<path d="M7 4v12h10V4"/>' +
    '<path d="M10 16v3M14 16v3"/>' +
    '<circle cx="3" cy="4" r="1.1"/><circle cx="21" cy="4" r="1.1"/></svg>锦旗墙</button>';
}

/* 「给团长送锦旗」：放在评价区，紧跟「评价团长 + 好评率」。没登录 / 自己账单 / 未认证 / 未结清都是灰的 */
function bannerGiftBtn(settled, certified, loggedIn, isSelf) {
  const off = (loggedIn && settled && certified && !isSelf) ? '' : ' bm-banner-off';
  const tip = !loggedIn ? '登录后才能给团长送锦旗'
    : (isSelf ? '不能给自己送锦旗'
      : (!certified ? '这位团长还没认证，锦旗墙还没开'
        : (settled ? '' : '这张账单结清后才能送锦旗')));
  return '<button type="button" class="auth-mini bm-gift-btn' + off + '" id="bmBannerBtn"' +
    (tip ? ' title="' + tip + '"' : '') + '>' +
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 4h18"/><path d="M7 4v12h10V4"/><path d="M10 16v3M14 16v3"/>' +
    '<circle cx="3" cy="4" r="1.1"/><circle cx="21" cy="4" r="1.1"/></svg>给团长送锦旗</button>';
}

function bindWallLinks(root) {  $$('[data-banner-wall]', root || document).forEach(function (btn) {
    if (btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', function () {
      openWall({ ownerUid: btn.dataset.bannerWall, ownerName: btn.dataset.bannerName, editable: false });
    });
  });
}

function billCardHtml(r) {
  const st = r.status === 'pending'
    ? { cls: 'bst-sell', text: '待售', card: 'is-sell' }
    : (billSettled(r)
      ? { cls: 'bst-done', text: '已结清', card: 'is-done' }
      : { cls: 'bst-part', text: '未结清', card: 'is-part' });
  // 没有金额可结的账单不算结清，也别显示「已结 N / N 人」（Bug①）
  const paidShown = billHasNoAmount(r) ? 0 : (num(r.paid_members) || 0);
  // 卡片四段：日期（居中）｜ 中间两排（上排 类型·名称、下排 团长）｜ 右侧（左列两排字 + 跨两排高的「查看账单」）｜ 状态（竖排）
  // 底色跟着状态走（is-done / is-part / is-sell）
  // 类型和账单名称合在同一个胶囊里
  const typeName = '<span class="q-bill-tag">' +
    '<span class="q-tag-type">' + ESC(r.raid_type || '未填远征类型') + '</span>' +
    (r.bill_name
      ? '<span class="q-tag-sep" aria-hidden="true">·</span><span class="q-tag-name">' + ESC(r.bill_name) + '</span>'
      : '') +
    '</span>';
  return '<div class="q-bill ' + st.card + (r.owner_certified ? ' is-leader' : '') + '">' +
    '<div class="q-bill-date-cell">' + billDateMetaHtml(r.bill_date, r.updated_at) + '</div>' +
    '<div class="q-bill-main">' +
      '<div class="q-bill-top">' + typeName + '</div>' +
      '<span class="q-bill-leader">' +
        leaderBadgeHtml(r.owner_uid, r.owner_name, r.owner_certified, ST.leaderCards[r.owner_uid]) +
        bannerWallLink(r.owner_uid, r.owner_name, r.owner_certified) +
      '</span>' +
    '</div>' +
    '<div class="q-bill-right">' +
      '<div class="q-bill-figures">' +
        '<span class="q-bill-rate">' + billRateHtml(r) + '</span>' +
        '<div class="q-bill-actions">' +
          '<span>金币 <b>' + (num(r.total_gold) > 0 ? fmtG(r.total_gold) + ' 万' : '—') + '</b></span>' +
          (num(r.total_rmb) ? '<span>人民币 <b>¥' + num(r.total_rmb).toFixed(2) + '</b></span>' : '') +
          '<span>已结 ' + paidShown + ' / ' + (num(r.member_count) || 0) + ' 人</span>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="q-bill-open" data-open-bill="' + ESC(r.id) + '">查看账单</button>' +
    '</div>' +
    '<div class="q-bill-status-wrap">' +
      '<span class="bst-pill ' + st.cls + ' q-bill-status">' + st.text + '</span>' +
    '</div>' +
  '</div>';
}

function lineCardHtml(r) {
  const st = r.bill_status === 'pending'
    ? '<span class="bst-pill bst-sell">待售</span>'
    : '<span class="bst-pill bst-claim">可领</span>';
  const paid = (r.gold_paid || r.rmb_paid)
    ? '<span class="bst-pill bst-done">' + (r.gold_paid && r.rmb_paid ? '已结' : '部分已结') + '</span>'
    : '';
  // 一人付所有（direct）模式下没有队长，不显示「队长」标签（Bug①）
  const tags = (r.is_chief ? '<span class="bm-tag chief">团长</span>' : '') +
               ((r.pay_mode === 'team' && r.is_leader) ? '<span class="bm-tag leader">队长</span>' : '');
  return '<div class="q-line">' +
    '<div class="q-line-main">' +
      '<div class="q-line-top">' +
        '<span class="q-line-name">' + ESC(r.name || '（未填名字）') + '</span>' + tags +
        '<span class="q-line-sub">第 ' + (r.team_no || 1) + ' 队 · ' + ESC(r.job || '—') + '</span>' +
        paid + st +
      '</div>' +
      '<div class="q-line-sub">' +
        '<span>' + ESC(r.bill_date) + '</span>' +
        '<span>' + ESC(r.raid_type || '未填远征类型') + '</span>' +
        (r.bill_name ? '<span class="q-line-name-bill">' + ESC(r.bill_name) + '</span>' : '') +
        '<span>找 <b>' + ESC(r.payee || r.owner_name || '—') + '</b> 结</span>' +
      '</div>' +
    '</div>' +
    '<div class="q-line-amt">' +
      '<span class="g">' + (num(r.gold_final) ? num(r.gold_final).toFixed(2) + ' 万' : '—') + '</span>' +
      '<span class="r">' + (num(r.rmb_final) ? '¥' + num(r.rmb_final).toFixed(2) : '—') + '</span>' +
    '</div>' +
    '<button type="button" class="q-bill-open" data-open-bill="' + ESC(r.bill_id) + '">查看</button>' +
  '</div>';
}

/* ============================================================
 * 11. 登录 / 注册
 * ============================================================ *//* ============================================================
 * 11. 登录 / 注册
 * ============================================================ */
let authMode = 'login';
let signupFlow = null;

function pwCheck(pw) {
  pw = pw || '';
  const rules = {
    len: pw.length >= 10,
    upper: /[A-Z]/.test(pw),
    digit: /[0-9]/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw)
  };
  return { ok: rules.len && rules.upper && rules.digit && rules.symbol, rules: rules };
}

function updatePwHint() {
  const pass = $('auPass');
  const bars = $('auBars');
  const hint = $('auHint');
  if (!pass) return;
  if (authMode !== 'signup') {
    if (bars) bars.style.display = 'none';
    if (hint) hint.style.display = 'none';
    return;
  }
  if (bars) bars.style.display = '';
  if (hint) hint.style.display = '';
  const r = pwCheck(pass.value).rules;
  if (bars) {
    const arr = Array.from(bars.children);
    const states = [r.len, r.upper, r.digit, r.symbol];
    arr.forEach((el, i) => el.className = states[i] ? 'ok' : '');
  }
}

function accountUrl(suffix) {
  const local = location.protocol === 'file:' || /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  return (local ? 'https://xinshoubaohu.cn/' : '../') + 'account/index.html' + (suffix || '');
}

function finishAuthed(text) {
  renderAuthBar();
  closeAuth();
  loadCertState(true).then(() => renderCertBtn());
  toast(text || '登录成功');
}

function openAuth(mode) {
  authMode = mode === 'signup' ? 'signup' : 'login';
  const modal = $('authModal');
  if (!modal) return;
  $('authTitle').textContent = authMode === 'signup' ? '注册' : '登录';
  $$('.auth-mode', modal).forEach(b => b.classList.toggle('is-active', b.dataset.amode === authMode));
  $('auNick').hidden = authMode !== 'signup';
  $('auForgot').hidden = authMode !== 'login';
  $('auPass').setAttribute('autocomplete', authMode === 'signup' ? 'new-password' : 'current-password');
  $('auSubmit').textContent = authMode === 'signup' ? '注册' : '登录';
  $('auMsg').textContent = '';
  $('auMsg').className = 'auth-msg';
  updatePwHint();
  if (signupFlow) signupFlow.setSignup(authMode === 'signup');
  modal.classList.add('is-open');
  setTimeout(() => { try { $('auEmail').focus(); } catch (e) {} }, 60);
}

function closeAuth() {
  const modal = $('authModal');
  if (modal) modal.classList.remove('is-open');
}

function setAuthMode(m) {
  authMode = m === 'signup' ? 'signup' : 'login';
  openAuth(authMode);
}

function getPlayerId() {
  const K = 'xsbhxh_player_id_v1';
  let v = '';
  try { v = localStorage.getItem(K) || ''; } catch (e) {}
  if (/^[0-9a-f-]{36}$/i.test(v)) return v;
  const id = uuid();
  try { localStorage.setItem(K, id); } catch (e) {}
  return id;
}

async function submitAuth() {
  const email = ($('auEmail').value || '').trim();
  const pass = $('auPass').value || '';
  const msg = $('auMsg');
  const btn = $('auSubmit');
  const isSignup = authMode === 'signup';

  if (btn && btn.disabled) return;
  const fail = (m) => { msg.textContent = m; msg.className = 'auth-msg is-err'; };

  if (isSignup) {
    if (signupFlow) return signupFlow.submit();
    return fail('注册模块还没加载出来，刷新页面再试');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('邮箱格式不对');
  if (!pass) return fail('请输入密码');

  busy(btn, true, '处理中…');
  try {
    const data = (window.XSB_AUTH && typeof XSB_AUTH.signInWithPassword === 'function')
      ? await XSB_AUTH.signInWithPassword(email, pass)
      : await SB.auth('/auth/v1/token?grant_type=password', { email: email, password: pass });
    if (!data || !data.access_token) throw new Error('登录没拿到登录状态，请稍后重试');
    window.XSB_AUTH.save(data);
    finishAuthed('登录成功');
  } catch (e) {
    const kind = (window.XSB_AUTH && XSB_AUTH.errorKind) ? XSB_AUTH.errorKind(e) : '';
    const m = (window.XSB_AUTH && XSB_AUTH.errorText) ? XSB_AUTH.errorText(e) : (e.message || '操作失败');
    if (kind === 'email_not_confirmed' && window.XSB_EMAIL_VERIFY && typeof window.XSB_EMAIL_VERIFY.open === 'function') {
      fail(m);
      window.XSB_EMAIL_VERIFY.open({
        email: email,
        sent: false,
        submitText: '验证并登录',
        onVerified: function () { finishAuthed('验证成功，已登录'); }
      });
    } else {
      fail(m);
    }
  } finally {
    busy(btn, false);
  }
}

/* ============================================================
 * 12. 分享码入口 / URL 参数
 * ============================================================ */
/* ---------- 口令（仿淘宝）：从一整段话里抠出 8 位码 ---------- */
let clipChecked = false;

function parseShareCode(text) {
  const t = String(text || '');
  if (t.indexOf('账单码') < 0) return '';
  const m = t.match(/分享码\s*([2-9A-HJKMNP-Za-hjkmnp-z]{8})/);
  return m ? m[1].toUpperCase() : '';
}

function showCodeBanner(code) {
  if ($('codeBanner')) return;
  const el = document.createElement('div');
  el.className = 'code-banner';
  el.id = 'codeBanner';
  el.innerHTML = '<span>检测到分享码 <b>' + ESC(code) + '</b>，要打开这张账单吗？</span>' +
    '<button type="button" id="cbOpen">打开</button>' +
    '<button type="button" class="ghost" id="cbClose">忽略</button>';
  document.body.appendChild(el);
  $('cbOpen').addEventListener('click', () => { el.remove(); useCode(code); });
  $('cbClose').addEventListener('click', () => el.remove());
}

async function tryClipboardCode() {
  if (clipChecked) return;
  clipChecked = true;
  if (!navigator.clipboard || !navigator.clipboard.readText) return;
  try {
    const txt = await navigator.clipboard.readText();
    const code = parseShareCode(txt);
    if (code) showCodeBanner(code);
  } catch (e) { /* 用户没给剪贴板权限，正常 */ }
}

async function pasteFromClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    toast('这个浏览器不支持读剪贴板，手动把整段话粘到框里', 'err');
    return;
  }
  try {
    const txt = await navigator.clipboard.readText();
    let code = parseShareCode(txt);
    if (!code) {
      const m = String(txt || '').trim().match(/^[2-9A-HJKMNP-Za-hjkmnp-z]{8}$/);
      if (m) code = m[0].toUpperCase();
    }
    if (!code) { toast('剪贴板里没找到分享码', 'err'); return; }
    const inp = $('qCodeInput');
    if (inp) inp.value = code;
    useCode(code);
  } catch (e) {
    toast('读不了剪贴板（浏览器拦了），手动粘到框里吧', 'err');
  }
}

async function useCode(raw) {
  const code = String(raw || '').trim().toUpperCase();
  if (code.length !== 8) { toast('分享码是 8 位', 'err'); return; }
  const btn = $('qCodeBtn');
  busy(btn, true, '查找…');
  try {
    const res = await SB.rpc('bill_by_code', { p_code: code });
    if (!res || !res.ok) {
      if (res && res.reason === 'expired') toast('这个分享码超过一周了，团长重新发一个才能结账', 'err');
      else toast('这个分享码不对，或者已经被团长重新生成了', 'err');
      return;
    }
    switchPane('query');
    openBill(res.id, { code: code, team: res.team, codeAt: res.code_at });
    toast('已打开账单，你可以给第 ' + res.team + ' 队打勾了');
  } catch (e) {
    toast(e.message || '查不到这个码', 'err');
  } finally {
    busy(btn, false);
  }
}

/* ============================================================
 * 13. 页面切换
 * ============================================================ */
function switchPane(pane, opt) {
  $$('.page-tab').forEach(b => b.classList.toggle('is-active', b.dataset.pane === pane));
  const e = $('paneEdit'), q = $('paneQuery');
  if (e) e.style.display = pane === 'edit' ? '' : 'none';
  if (q) q.style.display = pane === 'query' ? '' : 'none';
  // 切页时收掉编辑页残留的下拉浮层，免得它飘在查询页上面
  $$('.combo-panel').forEach(el => el.classList.remove('show'));
  if (pane === 'query') {
    renderAuthBar();
    // opt.skipLoad：?bill= 分享链接直达详情时先不拉列表，关闭详情后再补
    if (!(opt && opt.skipLoad) && !$('qResult').dataset.loaded) {
      $('qResult').dataset.loaded = '1';
      loadCloud(1);
    }
  }
}

/* ============================================================
 * 14. 本地保存到文件夹（File System Access）
 * ============================================================ */
function safeName(s) {
  const t = String(s || '').replace(/[\\/:*?"<>|\r\n\t]/g, '_').replace(/\s+/g, ' ').trim();
  return t.slice(0, 40) || '账单';
}

function billFileName(bill, id) {
  const d = bill.bill_date || today();
  const raid = safeName(bill.raid_type);
  const nm = String(bill.bill_name || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 20);
  const uid8 = String(id || uuid()).replace(/[^0-9a-zA-Z]/g, '').slice(0, 8);
  return d + '_' + raid + (nm ? '_' + nm : '') + '_' + uid8 + '.json';
}

async function exportToFolder(forcePick) {
  const bill = collectBill();
  if (!bill) { toast('还没有可导出的内容，先填物品和人员', 'err'); return; }

  let h = null;
  if (!forcePick) h = await ensureFolder(true);
  if (!h) h = await pickLocalFolder();
  if (!h) return;

  if (!ST.localId) ST.localId = uuid();
  const name = billFileName(bill, ST.localId);
  const payload = {
    schema: 1,
    localId: ST.localId,
    cloudId: ST.cloudId || null,
    savedAt: Date.now(),
    bill: Object.assign({ public_id: ST.localId }, bill)
  };

  try {
    const fh = await h.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(payload, null, 2));
    await w.close();
    await Store.put({ localId: ST.localId, cloudId: ST.cloudId, updatedAt: Date.now(), bill: payload.bill });
    renderFolderName();
    toast('已存进「' + h.name + '」：' + name);
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    dirReady = false;
    toast('保存失败：' + (e.message || e.name || '未知错误'), 'err');
  }
}

let savedDirName = '';

function updateFolderBtn() {
  const btn = $('exportFolderBtn');
  if (!btn) return;
  const name = dirHandle ? dirHandle.name : savedDirName;
  const fullLabel = name ? '本地保存「' + ESC(name) + '」' : '选择保存文件夹';
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>' +
    '<span class="action-label-full">' + fullLabel + '</span>' +
    '<span class="action-label-short">另存</span>';
  btn.title = name ? ('当前保存位置：' + name + '（点一下就存一份进去）') : '第一次点会让你选一个文件夹';
}

async function switchFolder() {
  dirReady = false;
  dirHandle = null;
  renderFolderName();
  const h = await pickLocalFolder().catch(e => { toast('选文件夹失败：' + (e.message || e.name), 'err'); return null; });
  if (h) {
    toast('已切换到「' + h.name + '」');
    if (ST.query.src === 'local') loadLocal();
  }
}

function initFolderExport() {
  if (!window.showDirectoryPicker) return;

  const group = $('folderGroup');
  if (group) group.style.display = '';
  const btn = $('exportFolderBtn');
  if (btn) btn.addEventListener('click', () => exportToFolder(false));
  const sw = $('switchFolderBtn');
  if (sw) sw.addEventListener('click', switchFolder);
  updateFolderBtn();

  // 恢复上次文件夹的名字（权限要用户点一下才给，这里只显示名字）
  Store.metaGet('dirName').then(n => {
    if (!n) return;
    savedDirName = n;
    updateFolderBtn();
    const el = $('qFolderName');
    if (el && !dirHandle) el.textContent = n + '（需重新授权）';
  });
}

/* ============================================================
 * 16. 认证团长
 * ============================================================ */
let certState = null;
let certListRows = [];
let certModalMode = '';   // admin 看列表 / self 走自己的流程
let certModalIntent = ''; // redeem：从认证码链接进来，直接奔着兑换窗口
let pendingCertRedeem = false; // 从兑换链接进来但还没登录，登录成功后自动再弹一次
let certRevokeTick = null;     // 取消认证强确认：3 秒倒计时
let certRevokeHide = null;     // 取消认证强确认：解锁后 15 秒自动收起

async function loadCertState(force) {
  if (!Auth.isOn()) { certState = null; return null; }
  if (certState && !force) return certState;
  try {
    certState = await SB.rpc('leader_my_status', {});
  } catch (e) {
    console.warn('[leader_my_status]', e);
    certState = null;
  }
  return certState;
}

/* 设置团长信息里的「查看铭牌进度」：把当前自检数据交给进度弹窗 */
async function openMyNameplateProgress() {
  let st = certState;
  if (!st || !st.nameplate) st = await loadCertState(true);
  const np = st && st.nameplate;
  if (!np) { toast('还没读到铭牌进度，过会儿再试', 'err'); return; }
  const lv = leaderLevelForStats(np);
  const bills = Math.max(0, parseInt(np.settled_bills, 10) || 0);
  const people = Math.max(0, parseInt(np.settled_man_times, 10) || 0);
  const points = Math.max(0, parseInt(np.nameplate_points, 10) || 0);
  let avg = Number(np.recent_avg_members);
  if (!isFinite(avg) || avg <= 0) avg = bills > 0 ? people / bills : 0;
  openNameplateProgress({
    level: lv.key,
    label: lv.label,
    points: points,
    settled_bills: bills,
    settled_man_times: people,
    avg_members: avg
  });
}

function renderCertBtn() {
  const openBtn = $('certOpenBtn');
  if (!openBtn) return;
  openBtn.classList.remove('is-certified', 'has-dot');
  openBtn.removeAttribute('title');

  if (!Auth.isOn()) { openBtn.textContent = '申请认证团长'; return; }

  const st = certState || {};
  const pending = !!(st.is_admin && (st.pending_count || 0) > 0);
  openBtn.classList.toggle('has-dot', pending);
  if (pending) openBtn.title = '有 ' + st.pending_count + ' 条新申请待处理';
  if (st.is_certified) {
    openBtn.classList.add('is-certified');
    openBtn.textContent = '设置团长信息';
  } else if (st.apply && st.apply.has_code) {
    openBtn.textContent = '兑换认证码';
  } else if (st.apply && st.apply.status === 'pending') {
    openBtn.textContent = '审核中…';
  } else {
    openBtn.textContent = '申请认证团长';
  }
}

function renderCertIntro(title) {
  return '<div class="cert-card">' +
    '<h4>' + ESC(title || '成为认证团长有什么不一样') + '</h4>' +
    '<ul>' +
    '<li>上传账单 <b>不限量</b>（普通登录用户每天最多 10 张）</li>' +
    '<li>账单上会带 <b>认证团长</b> 徽章，队友一眼认得是谁的账</li>' +
    '<li>专属<b>团长铭牌</b>：每张已结清账单基础 ' + LEADER_BASE_POINTS + ' 分 + 每名成员 ' + LEADER_MEMBER_POINTS +
      ' 分；威望值达标自动升级，升级时会收到站内信息</li>' +
    '</ul></div>';
}

function openCertModal(mode, intent) {
  const modal = $('certModal');
  if (!modal) return;
  certModalMode = (mode === 'admin') ? 'admin' : 'self';
  certModalIntent = (intent === 'redeem') ? 'redeem' : '';
  modal.classList.add('is-open');
  $('certTitle').textContent = '认证团长';
  $('certBody').innerHTML = '<div class="cert-empty">加载中…</div>';
  renderCertBody();
}

function closeCertModal() {
  closeCertRevokeConfirm();
  const modal = $('certModal');
  if (modal) modal.classList.remove('is-open');
}

async function renderCertBody() {
  const body = $('certBody');
  if (!body) return;
  closeCertRevokeConfirm();
  setCertFooter(false);

  if (!Auth.isOn()) {
    const redeem = certModalIntent === 'redeem';
    $('certTitle').textContent = redeem ? '兑换认证码' : '申请认证团长';
    body.innerHTML = renderCertIntro(redeem ? '先登录，再兑换认证码' : '先登录，再申请') +
      '<p class="cert-tip">' + (redeem
        ? '你还没登录。登录后会自动回到兑换窗口，把收到的那一整段话粘进去就行。'
        : '你还没登录。游客只能把账单存在本地，不能上传，也就谈不上认证。') + '</p>' +
      '<div class="cert-actions"><button type="button" class="btn" id="certGoLogin">登录 / 注册</button></div>';
    const b = $('certGoLogin');
    if (b) b.addEventListener('click', () => { closeCertModal(); openAuth('login'); });
    return;
  }

  await loadCertState(true);
  renderCertBtn();
  renderAuthBar();

  const st = certState || {};

  // 管理员：看申请列表
  if (st.is_admin && certModalMode === 'admin') {
    $('certTitle').textContent = '管理认证团长';
    body.innerHTML = '<div class="cert-empty">正在读认证团长列表…</div>';
    setCertFooter('apply');
    loadCertList();
    return;
  }

  // 设置团长信息等自己的窗口：管理员也能从这里进「管理认证团长」；有申请时按钮带红点
  if (st.is_admin) setCertFooter('entry');

  // 已认证：设置团长信息
  if (st.is_certified) {
    $('certTitle').textContent = '设置团长信息';
    const ct = st.contact_type || 'qq';
    const cc = st.contact || '';
    body.innerHTML =
      '<div class="cert-badge-row">' + certTag(true) + '<b>' + ESC(st.nickname || '—') + '</b> 已通过认证</div>' +
      '<div class="cert-field">' +
        '<label>联系方式 <em>队友靠它找你结账，会显示在账单上</em></label>' +
        '<div class="cert-contact-row">' +
          '<select id="setContactType" class="cert-select">' +
            '<option value="qq"' + (ct === 'qq' ? ' selected' : '') + '>QQ 号</option>' +
            '<option value="kook"' + (ct === 'kook' ? ' selected' : '') + '>KOOK 用户名</option>' +
          '</select>' +
          '<input type="text" id="setContact" class="cert-textarea cert-input" maxlength="60" value="' + ESC(cc) + '" placeholder="例如 420488038 或 刀个刀#1234" autocomplete="off">' +
        '</div>' +
      '</div>' +
      '<div class="cert-actions"><button type="button" class="btn" id="certSaveContact">保存</button></div>' +
      '<button type="button" class="btn btn-secondary cert-checkin-btn" id="certNameplateBtn" title="查看团长铭牌进度">' +
        NPUP_STAR + '<span>查看铭牌进度</span></button>' +
      '<button type="button" class="btn btn-secondary cert-checkin-btn" id="certNoticeTplBtn" title="编辑账单公告模板">' +
        BM_NOTICE_ICO + '<span>编辑账单公告模板</span></button>' +
      '<button type="button" class="btn btn-secondary cert-checkin-btn" id="certCheckinBtn" title="设置下次结账时间段">' +
        BM_CHECKIN_ICO + '<span>设置下次结账时间段</span></button>' +
      '<div class="cert-card banner-wall-card">' +
        '<h4>我的锦旗墙</h4>' +
        '<div class="banner-wall" id="bannerWall"><div class="banner-wall-empty">正在读锦旗…</div></div>' +
        '<p class="banner-wall-tip">点右下角放大按钮全屏整理；锦旗可旋转、收纳</p>' +
      '</div>' +
      '<div class="cert-card" style="margin-top:14px;"><h4>想改昵称？</h4><p class="cert-tip" style="margin:0;">去「账号」页改，一个月能改一次。</p></div>';
    const b = $('certSaveContact');
    if (b) b.addEventListener('click', saveContact);
    const cb = $('certCheckinBtn');
    if (cb) cb.addEventListener('click', () => openCheckinModal(cb));
    const npb = $('certNameplateBtn');
    if (npb) npb.addEventListener('click', openMyNameplateProgress);
    const ntb = $('certNoticeTplBtn');
    if (ntb) ntb.addEventListener('click', () => openNoticeModal({ mode: 'templates', trigger: ntb }));
    loadBannerWall();
    return;
  }

  // 有码没兑换
  if (st.apply && st.apply.has_code) {
    $('certTitle').textContent = '兑换认证码';
    body.innerHTML =
      '<p class="cert-tip">管理员已经通过了你的申请。<br>把收到的那一整段话粘到下面，就能正式成为认证团长。</p>' +
      '<textarea id="certCodeArea" rows="4" class="cert-textarea" placeholder="【认证码】http://… 请打开链接，复制整段话粘贴进认证码框…"></textarea>' +
      '<div class="cert-actions"><button type="button" class="btn" id="certRedeemBtn">兑换</button></div>';
    const b = $('certRedeemBtn');
    if (b) b.addEventListener('click', redeemCertCode);
    return;
  }

  // 审核中
  if (st.apply && st.apply.status === 'pending') {
    $('certTitle').textContent = '审核中';
    body.innerHTML =
      '<div class="cert-card"><h4>申请已经提交</h4>' +
      '<p class="cert-tip" style="margin:0;">管理员审核后会把认证码发给你，到时候再回到这里兑换。</p></div>' +
      renderCertIntro('审核期间');
    return;
  }

  // 被拒过或没申请过：给申请表单
  $('certTitle').textContent = '申请认证团长';
  body.innerHTML = renderCertIntro() +
    (st.apply && st.apply.status === 'rejected'
      ? '<p class="cert-tip" style="color:#b91c1c;">上次的申请没通过，可以重新申请一次。</p>' : '') +
    '<div class="cert-field">' +
      '<label>联系方式 <em>必填，二选一</em></label>' +
      '<div class="cert-contact-row">' +
        '<select id="certContactType" class="cert-select">' +
          '<option value="qq">QQ 号</option>' +
          '<option value="kook">KOOK 用户名</option>' +
        '</select>' +
        '<input type="text" id="certContact" class="cert-textarea cert-input" maxlength="60" placeholder="例如 420488038 或 刀个刀#1234" autocomplete="off">' +
      '</div>' +
      '<p class="cert-tip" style="margin:6px 0 0;">账单上会显示这个联系方式，队友靠它找你结账。</p>' +
    '</div>' +
    '<textarea id="certNote" rows="3" class="cert-textarea" placeholder="备注（选填）：游戏 ID、常带的队、谁推荐的…"></textarea>' +
    '<div class="cert-actions"><button type="button" class="btn" id="certSubmitBtn">提交申请</button></div>';
  const b = $('certSubmitBtn');
  if (b) b.addEventListener('click', submitCertApply);
}

/* 设置下次结账时间段：设置团长信息 和 账单详情 共用这一个窗口 */
let checkinReturnFocus = null;
let checkinCancelArmed = false;
let checkinCancelTimer = null;

function setCheckinDuration(min) {
  const total = Math.max(0, Math.min(720, Number(min) || 60));
  const hs = $('checkinDurHour');
  const ms = $('checkinDurMinute');
  if (hs) hs.value = String(Math.floor(total / 60));
  if (ms) ms.value = String(total % 60);
}

function getCheckinDuration() {
  const h = Number(($('checkinDurHour') || {}).value) || 0;
  const m = Number(($('checkinDurMinute') || {}).value) || 0;
  return h * 60 + m;
}

function resetCheckinCancel() {
  checkinCancelArmed = false;
  if (checkinCancelTimer) { clearTimeout(checkinCancelTimer); checkinCancelTimer = null; }
  const btn = $('certCancelCheckin');
  if (btn) {
    btn.classList.remove('is-armed');
    btn.textContent = '取消原定安排';
  }
}

function showCheckinCancel(show) {
  const btn = $('certCancelCheckin');
  if (btn) btn.hidden = !show;
  if (!show) resetCheckinCancel();
}

function openCheckinModal(trigger) {
  const modal = $('checkinModal');
  if (!modal) return;
  hideAnchorTip();
  if (!Auth.isOn()) {
    if (trigger && trigger !== document.body) showAnchorTip(trigger, '请先登录', 'err');
    else toast('请先登录', 'err');
    return;
  }
  checkinReturnFocus = trigger || document.activeElement;
  const at = $('checkinAt');
  const place = $('checkinPlace');
  const msg = $('checkinMsg');
  if (at) at.value = '';
  if (place) place.value = '';
  if (msg) { msg.textContent = ''; msg.classList.remove('is-warn'); }
  setCheckinDuration(60);
  showCheckinCancel(false);
  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  const box = modal.querySelector('.cert-box');
  if (box) {
    try { box.focus({ preventScroll: true }); } catch (e) { try { box.focus(); } catch (e2) {} }
  }
  loadCheckinForm();
}

function closeCheckinModal() {
  const modal = $('checkinModal');
  if (!modal) return;
  resetCheckinCancel();
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  const target = checkinReturnFocus;
  checkinReturnFocus = null;
  if (target && target.isConnected) {
    try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) {} }
  }
}

async function loadCheckinForm() {
  const at = $('checkinAt');
  const place = $('checkinPlace');
  if (!at || !place) return;
  try {
    const d = await SB.rpc('leader_get_checkin', { p_uid: Auth.uid() });
    if (d && d.checkin_at) {
      const dt = new Date(d.checkin_at);
      if (!isNaN(dt)) {
        at.value = dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()) +
          'T' + pad2(dt.getHours()) + ':' + pad2(dt.getMinutes());
      }
      place.value = d.place || '';
      setCheckinDuration(d.duration_min || 60);
      showCheckinCancel(true);
    } else {
      showCheckinCancel(false);
    }
  } catch (e) { showCheckinCancel(false); }
}

async function clearCheckin(btn) {
  const msg = $('checkinMsg');
  if (msg) { msg.textContent = ''; msg.classList.remove('is-warn'); }
  busy(btn, true, '取消中…');
  try {
    const r = await SB.rpc('leader_clear_checkin', {});
    const n = (r && r.notified) || 0;
    const trigger = checkinReturnFocus;
    const tipMsg = n ? '已取消，通知了 ' + n + ' 位关注者' : '已取消';
    closeCheckinModal();
    if (trigger && trigger.isConnected && trigger !== document.body) {
      showAnchorTip(trigger, tipMsg);
    } else {
      toast(tipMsg);
    }
    if (ST.bill) loadDetailCheckin(ST.bill);
  } catch (e) {
    if (msg) { msg.classList.remove('is-warn'); msg.textContent = e.message || '取消失败'; }
  } finally {
    busy(btn, false);
  }
}

function onCheckinCancelClick(btn) {
  const msg = $('checkinMsg');
  if (!checkinCancelArmed) {
    checkinCancelArmed = true;
    btn.classList.add('is-armed');
    btn.textContent = '再点一次确认取消';
    if (msg) {
      msg.classList.add('is-warn');
      msg.textContent = '取消后会从所有账单的详情里移除，并通知关注你的人。';
    }
    if (checkinCancelTimer) clearTimeout(checkinCancelTimer);
    checkinCancelTimer = setTimeout(() => {
      resetCheckinCancel();
      const m = $('checkinMsg');
      if (m && /取消后会从所有账单/.test(m.textContent)) m.textContent = '';
    }, 5000);
    return;
  }
  resetCheckinCancel();
  clearCheckin(btn);
}

async function saveCheckin(btn) {
  const at = $('checkinAt');
  const place = $('checkinPlace');
  const msg = $('checkinMsg');
  if (!at || !at.value) {
    if (msg) { msg.classList.remove('is-warn'); msg.textContent = '先选一个开始时间'; }
    return;
  }
  const when = new Date(at.value);
  if (isNaN(when)) {
    if (msg) { msg.classList.remove('is-warn'); msg.textContent = '时间格式不对'; }
    return;
  }
  const duration = getCheckinDuration();
  if (duration < 5 || duration > 720) {
    if (msg) { msg.classList.remove('is-warn'); msg.textContent = '持续时间需要在 5 分钟到 12 小时之间'; }
    return;
  }
  if (msg) { msg.textContent = ''; msg.classList.remove('is-warn'); }
  busy(btn, true, '保存中…');
  try {
    const r = await SB.rpc('leader_set_checkin', {
      p_at: when.toISOString(),
      p_place: ((place && place.value) || '').trim(),
      p_duration_min: duration
    });
    const n = (r && r.notified) || 0;
    const trigger = checkinReturnFocus;
    const tipMsg = n ? '已发布，通知了 ' + n + ' 位关注者' : '已保存，还没有人关注你';
    closeCheckinModal();
    if (trigger && trigger.isConnected && trigger !== document.body) {
      showAnchorTip(trigger, tipMsg);
    } else {
      toast(tipMsg);
    }
    if (ST.bill) loadDetailCheckin(ST.bill);
  } catch (e) {
    if (msg) { msg.classList.remove('is-warn'); msg.textContent = e.message || '保存失败'; }
  } finally {
    busy(btn, false);
  }
}

function setCertFooter(kind) {
  const old = $('certFooter');
  if (old) old.remove();
  if (!kind) return;
  const box = $('certModal') ? $('certModal').querySelector('.cert-box') : null;
  if (!box) return;
  const foot = document.createElement('div');
  foot.className = 'cert-foot';
  foot.id = 'certFooter';
  box.appendChild(foot);

  // 设置团长信息窗口：管理员从这里进管理列表；有人申请时按钮带红点
  if (kind === 'entry') {
    const pending = !!(certState && certState.is_admin && (certState.pending_count || 0) > 0);
    foot.innerHTML = '<button type="button" class="cert-mini cert-admin-entry' + (pending ? ' has-dot' : '') +
      '" id="certAdminEntry"' + (pending ? ' title="有 ' + certState.pending_count + ' 条新申请待处理"' : '') +
      '>管理认证团长</button>';
    const b = $('certAdminEntry');
    if (b) b.addEventListener('click', () => { certModalMode = 'admin'; renderCertBody(); });
    return;
  }

  // 管理认证团长列表底部：进入申请列表
  foot.innerHTML = '<button type="button" class="cert-mini" id="certShowApply">管理认证申请</button>';
  $('certShowApply').addEventListener('click', () => {
    $('certTitle').textContent = '管理认证申请';
    $('certBody').innerHTML = '<div class="cert-empty">正在读申请列表…</div>';
    loadApplyList();
    const f = $('certFooter');
    if (f) {
      f.innerHTML = '<button type="button" class="cert-mini" id="certBackList">返回认证团长列表</button>';
      const bb = $('certBackList');
      if (bb) bb.addEventListener('click', () => {
        $('certTitle').textContent = '管理认证团长';
        $('certBody').innerHTML = '<div class="cert-empty">正在读认证团长列表…</div>';
        setCertFooter('apply');
        loadCertList();
      });
    }
  });
}

async function saveContact() {
  const btn = $('certSaveContact');
  const ctype = ($('setContactType') && $('setContactType').value) || '';
  const contact = (($('setContact') && $('setContact').value) || '').trim();
  if (!contact) { toast(ctype === 'qq' ? '请填 QQ 号' : '请填 KOOK 用户名', 'err'); return; }
  busy(btn, true, '保存中…');
  try {
    await SB.rpc('leader_set_contact', { p_type: ctype, p_contact: contact });
    toast('联系方式已保存，账单上立刻生效');
    await loadCertState(true);
    renderCertBtn();
    renderCertBody();
  } catch (e) {
    toast(e.message || '保存失败', 'err');
    busy(btn, false);
  }
}

async function loadCertList() {
  const body = $('certBody');
  if (!body) return;
  closeCertRevokeConfirm();
  try {
    const res = await SB.rpc('leader_cert_list', {});
    const rows = (res && res.rows) || [];
    if (!rows.length) {
      body.innerHTML = '<div class="cert-empty">还没有认证团长。</div>';
      return;
    }
    body.innerHTML = '<div class="cert-list">' + rows.map(r => {
      const ct = r.contact_type === 'kook' ? 'KOOK' : (r.contact_type === 'qq' ? 'QQ' : '');
      return '<div class="cert-item">' +
        '<div class="who"><b>' + ESC(r.nickname) + '</b><span class="vtag">认证团长</span>' +
          '<span>' + ESC(r.email) + '</span>' +
          '<div class="note">' + (ct ? ct + '：<b>' + ESC(r.contact || '') + '</b>' : '还没填联系方式') +
            ' · 账单 ' + (r.bill_count || 0) + ' 张</div>' +
        '</div>' +
        '<div class="ops">' +
          '<button type="button" class="cert-danger-btn" data-revoke="' + r.user_id + '" data-nick="' + ESC(r.nickname) + '">取消认证</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';

    $$('[data-revoke]', body).forEach(b => {
      b.addEventListener('click', () => showCertRevokeConfirm(b.dataset.revoke, b.dataset.nick));
    });
  } catch (e) {
    body.innerHTML = '<div class="cert-empty">' + ESC(e.message || '读不到列表') + '</div>';
  }
}

/* 取消认证：和删除账单同一套强确认
 *   1) 点「取消认证」只弹红色警示条，不立刻取消
 *   2) 确认按钮先灰 3 秒倒计时
 *   3) 解锁后 15 秒不点自动收起；中途点「先不取消」或再点一次「取消认证」撤销 */
function closeCertRevokeConfirm() {
  if (certRevokeTick) { clearInterval(certRevokeTick); certRevokeTick = null; }
  if (certRevokeHide) { clearTimeout(certRevokeHide); certRevokeHide = null; }
  const bar = $('certRevokeBar');
  if (bar) bar.remove();
}

function showCertRevokeConfirm(userId, nick) {
  const old = $('certRevokeBar');
  if (old && String(old.dataset.userId || '') === String(userId)) {
    closeCertRevokeConfirm();
    return;
  }
  closeCertRevokeConfirm();
  const box = $('certModal') ? $('certModal').querySelector('.cert-box') : null;
  const head = box && box.querySelector('.cert-head');
  if (!head) return;
  head.insertAdjacentHTML('afterend',
    '<div class="bm-danger cert-danger" id="certRevokeBar" data-user-id="' + ESC(userId) + '">' +
      '<span class="bm-danger-ico">⚠</span>' +
      '<span class="bm-danger-text">取消后 <b>' + ESC(nick || '该团长') + '</b> 不再是认证团长，账单上的认证徽章和铭牌不再显示；' +
        '不会删除对方的账单，对方可以重新申请认证。</span>' +
      '<span class="bm-danger-btns">' +
        '<button type="button" class="auth-mini" id="certRevokeCancel">先不取消</button>' +
        '<button type="button" class="auth-mini danger" id="certRevokeOk" disabled>请稍候 3</button>' +
      '</span>' +
    '</div>');
  const okBtn = $('certRevokeOk');
  const cancelBtn = $('certRevokeCancel');
  if (!okBtn || !cancelBtn) return;

  let left = 3;
  certRevokeTick = setInterval(() => {
    left--;
    if (!okBtn.isConnected) { closeCertRevokeConfirm(); return; }
    if (left > 0) { okBtn.textContent = '请稍候 ' + left; return; }
    clearInterval(certRevokeTick); certRevokeTick = null;
    okBtn.disabled = false;
    okBtn.textContent = '确认取消认证';
    try { okBtn.focus(); } catch (e) {}
    certRevokeHide = setTimeout(() => {
      const b = $('certRevokeOk');
      if (b && b.isConnected && !b.disabled) closeCertRevokeConfirm();
    }, 15000);
  }, 1000);

  cancelBtn.addEventListener('click', () => {
    closeCertRevokeConfirm();
    toast('已取消，认证状态没变');
  });

  okBtn.addEventListener('click', async () => {
    if (okBtn.disabled) return;
    if (certRevokeHide) { clearTimeout(certRevokeHide); certRevokeHide = null; }
    busy(okBtn, true, '处理中…');
    try {
      await SB.rpc('leader_cert_revoke', { p_user_id: userId });
      closeCertRevokeConfirm();
      toast('已取消 ' + (nick || '该团长') + ' 的认证团长');
      await loadCertList();
    } catch (e) {
      toast(e.message || '取消失败，稍后再试', 'err');
      busy(okBtn, false);
      if (okBtn.isConnected) {
        certRevokeHide = setTimeout(() => {
          const b = $('certRevokeOk');
          if (b && b.isConnected && !b.disabled) closeCertRevokeConfirm();
        }, 15000);
      }
    }
  });
}

async function submitCertApply() {
  const btn = $('certSubmitBtn');
  const note = ($('certNote') && $('certNote').value) || '';
  const ctype = ($('certContactType') && $('certContactType').value) || '';
  const contact = (($('certContact') && $('certContact').value) || '').trim();

  if (!contact) {
    toast(ctype === 'qq' ? '请填 QQ 号' : '请填 KOOK 用户名', 'err');
    if ($('certContact')) $('certContact').focus();
    return;
  }
  if (ctype === 'qq' && !/^\d{5,12}$/.test(contact)) {
    toast('QQ 号应该是 5~12 位数字', 'err');
    if ($('certContact')) $('certContact').focus();
    return;
  }

  busy(btn, true, '提交中…');
  try {
    await SB.rpc('leader_apply_submit', { p_note: note, p_contact_type: ctype, p_contact: contact });
    toast('申请已提交，等管理员审核');
    closeCertModal();
    await loadCertState(true);
    renderCertBtn();
  } catch (e) {
    toast(e.message || '提交失败', 'err');
    busy(btn, false);
  }
}

async function loadApplyList() {
  const body = $('certBody');
  if (!body) return;
  closeCertRevokeConfirm();
  try {
    const res = await SB.rpc('leader_apply_list', {});
    certListRows = (res && res.rows) || [];
    if (!certListRows.length) {
      body.innerHTML = '<div class="cert-empty">还没有人申请认证团长。</div>';
      return;
    }
    body.innerHTML = '<div class="cert-list">' + certListRows.map(r => {
      const badge = r.is_certified
        ? '<span class="vtag">已认证</span>'
        : (r.status === 'pending'
            ? '<span class="bst-pill bst-part">待审核</span>'
            : (r.status === 'approved'
                ? '<span class="bst-pill bst-done">已通过</span>'
                : '<span class="bst-pill bst-done" style="background:#fee2e2;color:#b91c1c;">已拒绝</span>'));
      return '<div class="cert-item">' +
        '<div class="who"><b>' + ESC(r.nickname) + '</b>' + badge +
          '<span>' + ESC(r.email) + '</span>' +
          (r.contact ? '<div class="note">' + (r.contact_type === 'kook' ? 'KOOK' : 'QQ') + '：<b>' + ESC(r.contact) + '</b></div>' : '') +
          (r.note ? '<div class="note">' + ESC(r.note) + '</div>' : '') +
        '</div>' +
        '<div class="ops">' +
          '<button type="button" class="cert-mini primary" data-cert-issue="' + r.user_id + '">通过并复制认证码</button>' +
          (r.status === 'pending'
            ? '<button type="button" class="cert-mini danger" data-cert-reject="' + r.user_id + '">拒绝</button>' : '') +
          '<button type="button" class="cert-mini" data-apply-del="' + r.apply_id + '" title="从列表里删掉这条旧记录">删除</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';

    $$('[data-cert-issue]', body).forEach(b => {
      b.addEventListener('click', () => issueCertCode(b.dataset.certIssue, b));
    });
    $$('[data-apply-del]', body).forEach(b => {
      b.addEventListener('click', async () => {
        if (!confirm('从列表里删掉这条申请记录？\n（不影响对方账号和认证状态，只是不再显示）')) return;
        try {
          await SB.rpc('leader_apply_delete', { p_id: parseInt(b.dataset.applyDel, 10) });
          toast('已删除这条记录');
          await loadApplyList();
          await loadCertState(true);
          renderCertBtn();
        } catch (e) {
          toast(e.message || '删除失败', 'err');
        }
      });
    });

    $$('[data-cert-reject]', body).forEach(b => {
      b.addEventListener('click', () => rejectCert(b.dataset.certReject, b));
    });
  } catch (e) {
    body.innerHTML = '<div class="cert-empty">' + ESC(e.message || '读不到申请列表') + '</div>';
  }
}

async function issueCertCode(userId, btn) {
  const row = certListRows.find(r => r.user_id === userId) || {};
  try {
    busy(btn, true, '生成中…');
    const res = await SB.rpc('leader_cert_issue', { p_user_id: userId });
    // 认证码那段话属于「导出名」：服务端刚回传实时昵称，优先用它，
    // 别用申请列表停留期间看到的旧快照（G2）
    const name = res.nickname || row.nickname || '—';
    const text = certCodeText(name, res.code);
    try {
      await copyText(text);
      toast('已复制给 ' + name + ' 的认证码');
    } catch (e) {
      prompt('复制这段话发给 ' + name + '：', text);
    }
    await loadApplyList();
  } catch (e) {
    toast(e.message || '生成失败', 'err');
    busy(btn, false);
  }
}

async function rejectCert(userId, btn) {
  if (!confirm('确定拒绝这个申请吗？对方可以重新申请。')) return;
  try {
    busy(btn, true, '处理中…');
    await SB.rpc('leader_apply_reject', { p_user_id: userId });
    toast('已拒绝');
    await loadApplyList();
  } catch (e) {
    toast(e.message || '操作失败', 'err');
    busy(btn, false);
  }
}

/* 从一大段话里挑出 8 位码（分享码 / 认证码都能认） */
function pickCode(text) {
  const t = String(text || '');
  let m = t.match(/(?:队伍分享码|分享码|认证码)[:：\s]*([2-9A-HJKMNP-Za-hjkmnp-z]{8})/);
  if (m) return m[1].toUpperCase();
  m = t.trim().match(/^[2-9A-HJKMNP-Za-hjkmnp-z]{8}$/);
  if (m) return m[0].toUpperCase();
  return '';
}

async function redeemCertCode() {
  const btn = $('certRedeemBtn');
  const raw = ($('certCodeArea') && $('certCodeArea').value) || '';
  const code = pickCode(raw);
  if (!code) { toast('没认出认证码，把整段话粘进来试试', 'err'); return; }
  busy(btn, true, '兑换中…');
  try {
    await SB.rpc('leader_cert_redeem', { p_code: code });
    toast('恭喜，你现在是认证团长');
    closeCertModal();
    await loadCertState(true);
    renderCertBtn();
    renderAuthBar();
  } catch (e) {
    toast(e.message || '兑换失败', 'err');
    busy(btn, false);
  }
}

/* ---------- 粘贴分享码窗口 ---------- */
/* 「查看我的队伍」：粘过的分享码，点一下就打开，不用再翻聊天记录 */
function openMyTeams() {
  const o = loadMyTeams();
  const all = Object.keys(o).map(k => o[k]).filter(t => t && t.at);
  const byTime = (a, b) => String(b.at).localeCompare(String(a.at));
  // 没过期的排前面，过期的灰着排在后面（不删，用户还能看到自己用过的队）
  const rows = all.filter(t => !myTeamExpired(t)).sort(byTime)
    .concat(all.filter(t => myTeamExpired(t)).sort(byTime));

  const body = rows.length
    ? '<div class="myteam-list">' + rows.map(t => {
        const exp = myTeamExpired(t);
        return '<div class="myteam-row' + (exp ? ' is-expired' : '') + '">' +
          '<div class="myteam-main" title="记住于 ' + ESC(shortTime(t.at)) + '">' +
            '<b>' + ESC(t.raid || '未填远征类型') + (t.name ? ' · ' + ESC(t.name) : '') + '</b>' +
            '<span>' + ESC(t.date || '—') + ' · 团长 <b>' + ESC(t.owner || '—') + '</b>' +
              ' · 第 ' + t.team + ' 队</span>' +
          '</div>' +
          (exp ? '<span class="myteam-badge">已过期</span>' : '') +
          '<span class="myteam-code">' + ESC(t.code) + '</span>' +
          '<button type="button" class="bm-mini" data-myteam="' + ESC(t.id) +
            '" data-team="' + t.team + '" data-code="' + ESC(t.code) +
            '" data-codeat="' + ESC(t.codeAt || '') +
            '" data-expired="' + (exp ? '1' : '0') + '">' + (exp ? '普通打开' : '队长打开') + '</button>' +
        '</div>';
      }).join('') + '</div>'
    : '<div class="q-empty">还没有粘贴过分享码。收到团长发来的那一整段话，点上面的「粘贴队长分享码」粘进来，就会自动记在这里。</div>';

  openUiModal({
    title: '我的队伍',
    body: body,
    buttons: [{ label: '关闭' }],
    onMount: function () {
      $$('[data-myteam]', $('uiModalBody')).forEach(b => {
        // 过期的码：鼠标移上去解释一下「普通打开」是什么意思
        if (b.dataset.expired === '1') {
          b.addEventListener('mouseenter', () => {
            showAnchorTip(b, '这个分享码超过一周了，只能像普通游客一样看账单，不能给自己队打勾', '');
          });
          b.addEventListener('mouseleave', hideAnchorTip);
        }
        b.addEventListener('click', () => {
          const exp = b.dataset.expired === '1';
          closeUiModal();
          // 过期就走普通打开：不带分享码，也就没有这一队的打勾权限
          if (exp) openBill(b.dataset.myteam, {});
          else openBill(b.dataset.myteam, {
            code: b.dataset.code, team: Number(b.dataset.team), codeAt: b.dataset.codeat
          });
        });
      });
    }
  });
}

function openPasteModal() {  const m = $('pasteModal');
  if (!m) return;
  if ($('pasteArea')) $('pasteArea').value = '';
  m.classList.add('is-open');
  setTimeout(() => { try { $('pasteArea').focus(); } catch (e) {} }, 60);
}

function closePasteModal() {
  const m = $('pasteModal');
  if (m) m.classList.remove('is-open');
}

function confirmPaste() {
  const raw = ($('pasteArea') && $('pasteArea').value) || '';
  const code = pickCode(raw);
  if (!code) { toast('没认出分享码，把整段话粘进来试试', 'err'); return; }
  closePasteModal();
  useCode(code);
}

/* ============================================================
 * 15. 事件绑定 & 启动
 * ============================================================ */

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

function bindEvents() {
  initDatePickers();
  initBanner();
  initWall();

  // 标签页
  $$('.page-tab').forEach(b => b.addEventListener('click', () => switchPane(b.dataset.pane)));

  // 登录
  const openBtn = $('authOpenBtn');
  if (openBtn) openBtn.addEventListener('click', () => openAuth('login'));

  // Bug 反馈
  const bugBtn = $('bugReportBtn');
  if (bugBtn) bugBtn.addEventListener('click', openBugReport);
  // 更新日志
  const logBtn = $('changelogBtn');
  if (logBtn) logBtn.addEventListener('click', openChangelog);
  const outBtn = $('authOutBtn');
  if (outBtn) outBtn.addEventListener('click', () => {
    if (!confirm('退出登录？已经上传的账单不受影响。')) return;
    if (window.XSB_AUTH) XSB_AUTH.clear();
    renderAuthBar();
    toast('已退出登录');
  });
  $$('.auth-mode').forEach(b => b.addEventListener('click', () => setAuthMode(b.dataset.amode)));
  const auSubmit = $('auSubmit');
  if (auSubmit) auSubmit.addEventListener('click', submitAuth);
  const auCancel = $('auCancel');
  if (auCancel) auCancel.addEventListener('click', closeAuth);
  const auForgot = $('auForgot');
  if (auForgot) auForgot.addEventListener('click', function () {
    closeAuth();
    location.href = accountUrl('?forgot=1');
  });
  const auPass = $('auPass');
  if (auPass) auPass.addEventListener('input', updatePwHint);
  signupFlow = (window.XSB_SIGNUP && typeof window.XSB_SIGNUP.create === 'function') ? window.XSB_SIGNUP.create({
    emailEl: $('auEmail'), passwordEl: $('auPass'), nicknameEl: $('auNick'),
    codeRowEl: $('auCodeRow'), codeEl: $('auCode'), sendBtnEl: $('auSendCode'), submitBtnEl: $('auSubmit'),
    notify: function (text, kind) {
      const m = $('auMsg');
      if (!m) return;
      m.textContent = text || '';
      m.className = 'auth-msg' + (kind === 'ok' ? ' is-ok' : kind === 'err' ? ' is-err' : '');
    },
    submitLabel: function () { return authMode === 'signup' ? '注册' : '登录'; },
    onDone: function () { finishAuthed('注册成功，可以上传账单了'); }
  }) : null;
  ['auEmail', 'auPass', 'auNick'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); submitAuth(); } });
  });

  // 保存并上传
  const saveBtn = $('saveAndUploadBtn');
  if (saveBtn) saveBtn.addEventListener('click', saveAndUpload);

  // 编辑页任何输入都标记「有改动」，顺手自动存本地
  const paneEdit = $('paneEdit');
  if (paneEdit) {
    const isNoise = (t) => {
      if (!t) return true;
      if (t.closest('#actionButtons')) return true;   // 截图 / 保存 / 目录
      if (t.closest('#billState')) return true;       // 在查询页打开 / 新建空白账单
      if (t.closest('.tax-info-wrap')) return true;   // 税费说明浮窗
      return false;
    };
    paneEdit.addEventListener('input', (ev) => {
      if (isNoise(ev.target)) return;
      markDirty();
    });
    paneEdit.addEventListener('change', (ev) => {
      if (isNoise(ev.target)) return;
      markDirty();
      // 打勾后立刻重算编辑页的「可领 / 已领」标签（不用等下次改金额）
      if (ev.target && ev.target.closest && ev.target.closest('.paid-check') &&
          typeof calculateGeneral === 'function') {
        calculateGeneral();
      }
    });
    // 滑块（可领/待售、均分/奶补、交易税）和下拉、增删行都只有 click，没有 input/change
    paneEdit.addEventListener('click', (ev) => {
      if (isNoise(ev.target)) return;
      const hit = ev.target.closest(
        '.status-switch, .milk-switch, .taxmode-switch, .del-switch, ' +
        '.pay-opt, .mode-btn, .view-switch, .remove-g-person, .remove-f-person, ' +
        '.add-person-btn, #addItemBtn, #addGeneralPersonBtn, #addFixedPersonBtn, ' +
        '#clearGeneralPeopleBtn, #clearFixedPeopleBtn');
      if (hit) markDirty();
    });
  }

  // 编辑页公告框手改时，清掉模板高亮（模板只是填入内容，不锁死）
  const billNoticeTa = $('billNotice');
  if (billNoticeTa) billNoticeTa.addEventListener('input', () => {
    selectedNoticeTplId = null;
    renderBillNoticeTemplates();
  });

  // 编辑页团长公告：展开 / 收起模板选择，点外面收起
  const billNoticeTplBtn = $('billNoticeTplBtn');
  if (billNoticeTplBtn) billNoticeTplBtn.addEventListener('click', () => {
    if (!Auth.isOn()) return;
    noticeTplMenuOpen = !noticeTplMenuOpen;
    renderBillNoticeTemplates();
    if (noticeTplMenuOpen && noticeTemplates == null) {
      loadNoticeTemplates(true).then(() => renderBillNoticeTemplates());
    }
  });
  document.addEventListener('click', (ev) => {
    if (!noticeTplMenuOpen) return;
    const t = ev.target;
    if (t && t.closest && (t.closest('#billNoticeTpls') || t.closest('#billNoticeTplBtn'))) return;
    noticeTplMenuOpen = false;
    renderBillNoticeTemplates();
  });

  // 队伍窗口 / 团长窗口确认后也算改动（它们改的是 dataset，不冒泡）
  ['confirmTeamBtn', 'confirmChiefBtn'].forEach(id => {
    const b = $(id);
    if (b) b.addEventListener('click', () => setTimeout(markDirty, 120));
  });

  // 查询：来源切换 / 过滤 / 刷新 / 文件夹
  $$('.q-src-btn').forEach(b => b.addEventListener('click', () => switchQSource(b.dataset.src)));
  const qfBtn = $('qFilterBtn');
  if (qfBtn) qfBtn.addEventListener('click', () => toggleFilters());
  const qpBtn = $('qPasteBtn');
  if (qpBtn) qpBtn.addEventListener('click', openPasteModal);
  const qmtBtn = $('qMyTeamsBtn');
  if (qmtBtn) qmtBtn.addEventListener('click', openMyTeams);
  const pasteOk = $('pasteOk');
  if (pasteOk) pasteOk.addEventListener('click', confirmPaste);
  const pasteCancel = $('pasteCancel');
  if (pasteCancel) pasteCancel.addEventListener('click', closePasteModal);
  const pasteClose = $('pasteClose');
  if (pasteClose) pasteClose.addEventListener('click', closePasteModal);
  const certOpen = $('certOpenBtn');
  if (certOpen) certOpen.addEventListener('click', () => openCertModal('self'));
  const certClose = $('certClose');
  if (certClose) certClose.addEventListener('click', closeCertModal);
  const pasteModalEl = $('pasteModal');
  if (pasteModalEl) pasteModalEl.addEventListener('click', ev => { if (ev.target === pasteModalEl) closePasteModal(); });
  const certModalEl = $('certModal');
  if (certModalEl) certModalEl.addEventListener('click', ev => { if (ev.target === certModalEl) closeCertModal(); });
  const checkinClose = $('checkinClose');
  if (checkinClose) checkinClose.addEventListener('click', closeCheckinModal);
  const checkinModalEl = $('checkinModal');
  if (checkinModalEl) checkinModalEl.addEventListener('click', ev => { if (ev.target === checkinModalEl) closeCheckinModal(); });
  const noticeClose = $('noticeClose');
  if (noticeClose) noticeClose.addEventListener('click', closeNoticeModal);
  const noticeModalEl = $('noticeModal');
  if (noticeModalEl) noticeModalEl.addEventListener('click', ev => { if (ev.target === noticeModalEl) closeNoticeModal(); });
  const noticeSaveBtn = $('noticeSave');
  if (noticeSaveBtn) noticeSaveBtn.addEventListener('click', () => saveBillNotice(noticeSaveBtn));
  const noticeTplNewBtn = $('noticeTplNew');
  if (noticeTplNewBtn) noticeTplNewBtn.addEventListener('click', newNoticeTemplate);
  const noticeTplCancelBtn = $('noticeTplCancel');
  if (noticeTplCancelBtn) noticeTplCancelBtn.addEventListener('click', resetNoticeTplEditor);
  const noticeTplSaveBtn = $('noticeTplSave');
  if (noticeTplSaveBtn) noticeTplSaveBtn.addEventListener('click', () => saveNoticeTemplate(noticeTplSaveBtn));
  const checkinSaveBtn = $('certSaveCheckin');
  if (checkinSaveBtn) checkinSaveBtn.addEventListener('click', () => saveCheckin(checkinSaveBtn));
  const checkinCancelBtn = $('certCancelCheckin');
  if (checkinCancelBtn) checkinCancelBtn.addEventListener('click', () => onCheckinCancelClick(checkinCancelBtn));
  ['checkinDurHour', 'checkinDurMinute'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('change', () => {
      const m = $('checkinMsg');
      if (m) { m.textContent = ''; m.classList.remove('is-warn'); }
      resetCheckinCancel();
    });
  });
  ['checkinAt', 'checkinPlace'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('input', () => {
      const m = $('checkinMsg');
      if (m) { m.textContent = ''; m.classList.remove('is-warn'); }
      resetCheckinCancel();
    });
  });
  // 详情页顶部的时间段状态（未开始 / 正在结账 / 已结束）每 15 秒刷新一次
  setInterval(() => {
    if (ST.bill) updateDetailCheckinStatus();
  }, 15000);
  const qrBtn = $('qRefreshBtn');
  if (qrBtn) qrBtn.addEventListener('click', refreshQuery);
  const pickBtn = $('qPickFolderBtn');
  if (pickBtn) pickBtn.addEventListener('click', async () => {
    try { const h = await pickLocalFolder(); if (h) loadLocal(); }
    catch (e) { toast('选文件夹失败：' + (e.message || e.name), 'err'); }
  });
  const lrBtn = $('qLocalRefreshBtn');
  if (lrBtn) lrBtn.addEventListener('click', () => loadLocal());

  const applyFilterNow = () => {
    if (ST.query.src === 'local' && (ST.local.list || []).length) renderLocalRows();
    else if (ST.query.src === 'local') loadLocal();
    else loadCloud(1);
  };
  const sBtn = $('qSearchBtn');
  if (sBtn) sBtn.addEventListener('click', () => { loadCloud(1); });
  // 查找框右侧清空键：框里有内容才出现，点一下清空并立即恢复全部账单
  function syncQnClear() {
    const box = $('qNameClear');
    const inp = $('qName');
    if (box) box.hidden = !(inp && (inp.value || '').trim());
  }
  syncQnClear();
  const qnClearBtn = $('qNameClear');
  if (qnClearBtn) qnClearBtn.addEventListener('click', () => {
    const inp = $('qName');
    if (inp) { inp.value = ''; inp.focus(); }
    syncQnClear();
    clearTimeout(window.__qnT);
    applyFilterNow();
  });
  const rBtn = $('qResetBtn');
  if (rBtn) rBtn.addEventListener('click', () => {
    ['qName', 'qItem', 'qFrom', 'qTo', 'qRaid', 'qOwner'].forEach(id => { const el = $(id); if (el) el.value = ''; });
    if ($('qCertified')) $('qCertified').checked = false;
    $('qOnlyClaim').checked = false;
    $('qHideSettled').checked = false;
    $('qUnpaidOnly').checked = false;
    if ($('qMine')) $('qMine').checked = false;
    if ($('qFollowed')) $('qFollowed').checked = false;
    syncQnClear();
    syncFilterChips();
    applyFilterNow();
  });
  ['qName', 'qRaid', 'qItem', 'qOwner'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); applyFilterNow(); } });
  });
  ['qFrom', 'qTo', 'qOnlyClaim', 'qHideSettled', 'qUnpaidOnly', 'qCertified', 'qMine', 'qFollowed'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('change', () => { syncFilterChips(); applyFilterNow(); });
  });
  syncFilterChips();
  bindLeaderTips();
  // 填了「角色名」自动切到按人看明细，清空就回到按账单
  const qn = $('qName');
  if (qn) qn.addEventListener('input', () => {
    syncQnClear();
    clearTimeout(window.__qnT);
    window.__qnT = setTimeout(() => {
      const hasName = !!(qn.value || '').trim();
      if (hasName !== (ST.query.view === 'line')) loadCloud(1);
    }, 500);
  });

  // 分享码


  // 详情弹层关闭
  const closeBtn = $('bmClose');
  if (closeBtn) closeBtn.addEventListener('click', closeBill);
  // 手机：往下滚时收起红色关闭按钮，往上滚才出现（桌面按钮在抬头里，不受影响）
  const bmScrollBox = document.querySelector('#billModal .bill-modal-box');
  if (bmScrollBox) {
    bmScrollBox.addEventListener('scroll', () => {
      if (!closeBtn) return;
      // 竖屏和手机横屏都算「面板整体滚」；桌面窗口不参与
      const touchViewport = window.matchMedia &&
        window.matchMedia('(max-width: 620px), (max-width: 960px) and (max-height: 520px)').matches;
      if (!touchViewport) return;
      const t = bmScrollBox.scrollTop;
      if (Math.abs(t - bmLastScrollTop) < 6) return;
      if (t <= 2) closeBtn.classList.remove('is-hidden');          // 回到顶部：一定显示
      else if (t > bmLastScrollTop) closeBtn.classList.add('is-hidden');   // 往下滚：收起
      else closeBtn.classList.remove('is-hidden');                 // 往上滚：出现
      bmLastScrollTop = t;
    }, { passive: true });
  }
  const modal = $('billModal');
  if (modal) modal.addEventListener('click', ev => { if (ev.target === modal) closeBill(); });
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    // 通用确认弹窗在最上层时，让它自己的 Esc 监听去关，别顺手把下面的详情也关了
    const um = $('uiModal');
    if (um && um.classList.contains('is-on')) return;
    const nm = $('noticeModal');
    if (nm && nm.classList.contains('is-open')) { closeNoticeModal(); return; }
    const ck = $('checkinModal');
    if (ck && ck.classList.contains('is-open')) { closeCheckinModal(); return; }
    const am = $('authModal');
    if (am && am.classList.contains('is-open')) { closeAuth(); return; }
    const bm = $('billModal');
    if (bm && bm.classList.contains('is-open')) closeBill();
    if (noticeTplMenuOpen) {
      noticeTplMenuOpen = false;
      renderBillNoticeTemplates();
      const tb = $('billNoticeTplBtn');
      if (tb) { try { tb.focus({ preventScroll: true }); } catch (e) { try { tb.focus(); } catch (e2) {} } }
    }
  });

  // 登录状态变化
  if (window.XSB_AUTH) XSB_AUTH.onChange(() => {
    renderAuthBar();
    if (!Auth.isOn()) {
      if ($('qMine')) $('qMine').checked = false;
      if ($('qFollowed')) $('qFollowed').checked = false;
    }
    syncFilterChips();
    if (Auth.isOn()) {
      loadCertState(true).then(() => {
        renderCertBtn(); renderAuthBar();
        // 从认证码链接进来、刚才被要求先登录：登录成功后自动把兑换窗口弹回来
        if (pendingCertRedeem) { pendingCertRedeem = false; openCertModal('self', 'redeem'); }
      });
      noticeTemplates = null;
      loadNoticeTemplates(true).then(() => {
        markNoticeTemplateForText();
        applyDefaultNoticeTemplate();
      });
    } else {
      certState = null; renderCertBtn();
      noticeTemplates = null;
      selectedNoticeTplId = null;
      renderBillNoticeTemplates();
      const nm = $('noticeModal');
      if (nm && nm.classList.contains('is-open')) closeNoticeModal();
    }
  });
}

async function boot() {
  // 脚本已经下载完，立刻抢占式预加载铭牌底图（不会再跟首屏脚本抢带宽）
  preloadNameplateArt();
  // 令牌过期时先静默续期一次，再开始拉数据 —— 否则首屏 RPC 会带着过期 token 报 JWT expired。
  // site-nav 也会调 refresh，XSB_AUTH.refresh 内部是单例，不会重复请求。
  if (window.XSB_AUTH && XSB_AUTH.state() === 'expired') {
    try { await Auth.refresh(); } catch (e) { /* 续不上就按游客走 */ }
  }
  renderAuthBar();
  // URL 参数提前解析：?bill= 分享链接直达详情，先不拉查询列表（省下带宽/请求给详情）
  const sp = new URLSearchParams(location.search);
  const urlCode = sp.get('code');
  const urlBill = sp.get('bill');
  const urlNotice = sp.get('notice');
  const urlCert = sp.get('cert');
  const urlPaste = sp.get('paste');
  switchPane('query', { skipLoad: !!(urlBill && !urlCode) });
  bindEvents();
  initFolderExport();
  if (Auth.isOn()) {
    loadMyNick().then(() => renderAuthBar());
    loadCertState(true).then(() => { renderCertBtn(); renderAuthBar(); });
    loadNoticeTemplates(true).then(() => {
      markNoticeTemplateForText();
      applyDefaultNoticeTemplate();
    });
  } else {
    renderCertBtn();
    renderBillNoticeTemplates();
  }

  // URL 参数优先处理：分享链接 / 分享码要能直接打开
  if (urlCode) {
    setTimeout(() => useCode(urlCode), 300);
  } else if (urlBill) {
    openBill(urlBill);
  } else if (urlCert) {
    // 认证码链接：直接开兑换窗口。没登录就先引导登录，登录成功后自动再弹一次。
    pendingCertRedeem = !Auth.isOn();
    setTimeout(() => openCertModal('self', 'redeem'), 300);
  } else if (urlPaste) {
    // 队长分享码链接：直接开粘贴窗口，整段话粘进来就能给本队结账
    setTimeout(() => openPasteModal(), 300);
  } else if (sp.get('pane') === 'query') {
    switchPane('query');
  }
  if (urlNotice && Auth.isOn()) {
    setTimeout(() => openNoticeById(urlNotice), 500);
  }

  // 再提示上有上次没清空的本地草稿
  await offerRestoreDraft();

}

async function verifyDraftAgainstCloud(rec) {
  if (!rec.cloudId) return;
  try {
    const v = await SB.rpc('bill_versions', { p_ids: [rec.cloudId] });
    const iso = v && v[rec.cloudId];
    if (!iso) return;
    const cloudTs = new Date(iso).getTime();
    const localTs = rec.updatedAt || 0;
    if (cloudTs + 1000 >= localTs) {
      // 云端反而更新，说明本地这份其实不新
      if (ST.cloudDirty) {
        ST.cloudDirty = false;
        ST.uploadedAt = iso;
        renderSaveBtn();
        renderBillState();
      }
    }
  } catch (e) { /* 网络问题就算了 */ }
}

async function offerRestoreDraft() {
  try {
    const lastId = await Store.metaGet('lastBillId');
    if (!lastId) return;
    const rec = await Store.get(lastId);
    if (!rec || !rec.bill) return;
    const b = rec.bill;
    if (!b.members || !b.members.length) return;

    // 注意：这里绝对不能提前设 ST.localId / ST.cloudId
    // 否则用户不点「继续编辑上次的账单」，直接改内容上传，就会覆盖上次那条
    const p = $('billState');
    if (!p) return;
    p.style.display = '';
    p.innerHTML = '<span class="chip">有上次没清空的本地草稿</span>' +
      '<button type="button" class="auth-mini" id="bsRestoreBtn" style="padding:4px 11px;">继续编辑上次的账单</button>' +
      '<button type="button" class="auth-mini" id="bsDiscardBtn" style="padding:4px 11px;">丢弃它</button>';
    const rb = $('bsRestoreBtn');
    if (rb) rb.addEventListener('click', () => {
      // 草稿保存时间晚于上次上传时间 → 云端还是旧版，需要重新上传
      const upTs = rec.uploadedAt ? new Date(rec.uploadedAt).getTime() : 0;
      const needUpload = !!rec.cloudId && (!upTs || (rec.updatedAt || 0) > upTs + 1000);
      applyBill(Object.assign({ public_id: rec.cloudId || rec.localId, updated_at: rec.uploadedAt }, b),
        { cloudDirty: needUpload });
      toast(needUpload ? '已恢复草稿 · 这份改动还没传上去' : '已恢复上次的草稿');
      if (needUpload && rec.cloudId) verifyDraftAgainstCloud(rec);
    });
    const db = $('bsDiscardBtn');
    if (db) db.addEventListener('click', async () => {
      await Store.del(rec.localId);
      ST.localId = null; ST.cloudId = null;
      renderBillState(); renderSaveBtn();
      toast('已丢弃');
    });
  } catch (e) { /* 恢复失败不影响使用 */ }
}

// 从别的标签页切回来时重新读一次昵称：账号页可能刚改过名（G2 不拿旧缓存一直用）
document.addEventListener('visibilitychange', function () {
  if (!document.hidden && Auth.isOn()) {
    loadMyNick(true).then(function () { renderAuthBar(); }, function () {});
  }
});

window.addEventListener('beforeunload', (ev) => {
  if (location.search.indexOf('noblock') >= 0) return;
  if (isWorkSafe()) return;
  ev.preventDefault();
  ev.returnValue = '';
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

// 供 index.html 内部或控制台调试用
window.BillApp = {
  collectBill, applyBill, saveAndUpload, loadCloud, loadLocal, openBill, switchPane,
  importLocal, exportToFolder, switchFolder, billFileName, shareCodeText, certCodeText, pickCode,
  isWorkSafe, loadCertState, openCertModal, openPasteModal, shareTeamToClipboard,
  loadCertList, saveContact, flashMemberRow,
  openCheckinModal, closeCheckinModal,
  openNoticeModal, closeNoticeModal, loadNoticeTemplates,
  openNotice, openNoticeById, openNameplateUp, openNameplateProgress, closeNameplateUp, openBugReport, openBanner,
  openAllReviews,
  openWall, loadBannerWall, refreshWall,
  state: ST, Store,
  // 测试钩子：headless 里没法弹系统选文件夹对话框，直接注入数据测渲染
  _setLocalForTest(list, versions) {
    ST.local.list = list || [];
    ST.local.versions = versions || {};
    switchQSource('local');
    renderLocalRows();
  },
  // 测试钩子：验证列表日期块的「周几 + 几天前」
  _dateMetaForTest(v, ts) { return { week: weekTextOf(v), ago: agoTextOf(v, ts) }; },
  _billCardForTest(r) { return billCardHtml(r); },
  // 测试钩子：铭牌等级 / 气泡渲染
  _leaderBadgeForTest(uid, name, certified, stats) { return leaderBadgeHtml(uid, name, certified, stats); },
  _leaderLevelForTest(points) { return leaderLevel(points).key; }
};

})();
