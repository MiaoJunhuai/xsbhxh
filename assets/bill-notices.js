/* ============================================================
 * 团长结账工具 · 云账单前端模块｜站内信息与团长公告
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：站内信息详情弹窗（⑥）、团长铭牌升级庆贺（kind=nameplate）、
 *       团长公告与公告模板（详情展示 / 写本账单公告 / 模板增删改设默认）。
 * 原「团长公告」banner 只有前约 380 行是公告，后面其实是账单详情，已拆去
 * bill-detail.js / bill-detail-pay.js；公告状态变量（noticeTemplates 等）也声明在这里。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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

const BM_NOTICE_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>';

let noticeTemplates = null;       // null = 还没读；[] = 没有模板
let selectedNoticeTplId = null;   // 编辑页当前选中的模板（只用于高亮）
let noticeTplMenuOpen = false;    // 编辑页公告模板选择面板是否展开
let noticeModalMode = 'bill';     // bill = 写本账单公告；templates = 只管模板
let noticeModalBillId = '';
let noticeReturnFocus = null;
let noticeTplEditId = null;       // 正在编辑的模板 id；null = 新增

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
