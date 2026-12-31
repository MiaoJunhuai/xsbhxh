/* ============================================================
 * 团长结账工具 · 云账单前端模块｜查询页与账单卡片
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：⑩ 查询页（云端 / 本地文件夹两个来源）、筛选、分页、骨架屏、
 *       本地文件导入；以及账单卡片 / 明细行卡片与锦旗墙入口（billCardHtml /
 *       lineCardHtml / bannerWallLink / bindWallLinks，原在评价区末尾）。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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

/* 列表区出错时给用户看的文案：脚本没加载完整这类代码错误，不再把英文异常原文
 * （如 "leaderBadgeHtml is not defined"）直接甩到页面上；正常的业务 / 网络提示照旧显示。 */
function listErrorText(e, fallback) {
  if (e && (e.name === 'ReferenceError' || e.name === 'TypeError' || e.name === 'SyntaxError')) {
    return '页面组件没有加载完整，请刷新页面重试';
  }
  return (e && e.message) || fallback || '加载失败';
}

/**
 * @param {number} page
 * @returns {Promise<void>}
 */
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
    if (box) box.innerHTML = '<div class="q-empty">' + ESC(listErrorText(e, '加载失败')) + '</div>';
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
    if (box) box.innerHTML = '<div class="q-empty">' + ESC(listErrorText(e, '读取失败')) + '</div>';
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

/**
 * @param {XSB.BillListItem} r
 * @returns {string}
 */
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

/**
 * @param {XSB.BillLineRow} r
 * @returns {string}
 */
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
