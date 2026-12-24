/* ============================================================
 * 团长结账工具 · 云账单前端模块｜下次结账时间段 / 团长打卡
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：详情页打卡条（时间、地点、状态、剩余时间）与设置弹窗（时长、取消、保存）。
 * 原来散在「9. 详情页」和「16. 认证团长」两处，现在集中在这里。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

const BM_CHECKIN_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M12 14v3l2 1"/></svg>';

let detailCheckinState = null;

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
