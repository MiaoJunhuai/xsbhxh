/* ============================================================
 * 团长结账工具 · 云账单前端模块｜锦旗墙
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：锦旗墙卡片展示、全屏整理、收纳柜 / 收藏 / 删除（openWall、renderWallStore 等）。
 * 画布渲染、旗面材质等制作能力在 bill-banner-editor.js；本文件只负责墙上的管理与展示。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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
