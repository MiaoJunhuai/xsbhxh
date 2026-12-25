// @ts-check
/* ============================================================
 * 团长结账工具 · 云账单前端模块｜共享展示小组件
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：⑧ 团长铭牌 / 星级（威望值等级、徽章、评分 HTML）、mountSearchSelect
 *       （可输入搜索的下拉，从原评价区抽出，锦旗制作与评价共用）。
 * 改铭牌等级门槛 → 先看 sql/27-nameplate-points.sql 与这里；改下拉交互 → 这里。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

/* ============================================================
 * ⑧ 团长铭牌 / 星级
 * 等级按威望值：每张已结清账单基础 5 分 + 账单里每名成员 1 分。
 * 门槛必须和 sql/27-nameplate-points.sql 的 leader_nameplate_level() 一致。
 * ============================================================ */
const LEADER_BASE_POINTS = 5;
const LEADER_MEMBER_POINTS = 1;
/** @type {XSB.LeaderLevel[]} */
const LEADER_LEVELS = [
  { key: 'diamond', label: '钻石', min: 720 },
  { key: 'tungsten', label: '钨钢', min: 300 },
  { key: 'gold', label: '黄金', min: 120 },
  { key: 'silver', label: '白银', min: 36 },
  { key: 'bronze', label: '青铜', min: 0 }
];

/**
 * @param {number | string | null | undefined} points
 * @returns {XSB.LeaderLevel}
 */
function leaderLevel(points) {
  points = Math.max(0, parseInt(/** @type {string} */ (points), 10) || 0);
  for (const l of LEADER_LEVELS) if (points >= l.min) return l;
  return LEADER_LEVELS[LEADER_LEVELS.length - 1];
}

/**
 * @param {number | string | null | undefined} idx
 * @returns {XSB.LeaderLevel | null}
 */
function leaderLevelByIndex(idx) {
  idx = parseInt(/** @type {string} */ (idx), 10);
  if (!isFinite(idx)) return null;
  idx = Math.max(0, Math.min(LEADER_LEVELS.length - 1, idx));
  return LEADER_LEVELS[LEADER_LEVELS.length - 1 - idx];
}

/**
 * @param {XSB.LeaderLevel} lv
 * @returns {number}
 */
function leaderLevelIndex(lv) {
  const i = LEADER_LEVELS.indexOf(lv);
  return i < 0 ? -1 : LEADER_LEVELS.length - 1 - i;
}

/* 等级只升不降：取「服务端记录的等级」和「按当前威望值算出的等级」中较高者。
 * 服务端记录的等级可能来自改规则之前，因而比按威望值算出的等级高；不能让它掉。 */
/**
 * @param {XSB.LeaderStats | null | undefined} stats
 * @returns {XSB.LeaderLevel}
 */
function leaderLevelForStats(stats) {
  const stored = (stats && stats.nameplate_level !== undefined)
    ? leaderLevelByIndex(stats.nameplate_level) : null;
  const byPoints = leaderLevel(stats && stats.nameplate_points);
  if (!stored) return byPoints;
  return leaderLevelIndex(byPoints) > leaderLevelIndex(stored) ? byPoints : stored;
}

/**
 * @param {number | string | null | undefined} rate
 * @returns {number}
 */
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

/**
 * @param {XSB.LeaderStats | null | undefined} stats
 * @returns {string}
 */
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

/**
 * @param {string | null | undefined} uid
 * @param {string | null | undefined} name
 * @param {boolean | undefined} certified
 * @param {XSB.LeaderStats | null | undefined} stats
 * @returns {string}
 */
function leaderBadgeHtml(uid, name, certified, stats) {
  const label = name || '—';
  if (!certified || !uid) return '<span class="leader-name-plain">' + ESC(label) + '</span>';
  const n = Math.max(0, parseInt(/** @type {string} */ (stats && stats.settled_bills), 10) || 0);
  const people = Math.max(0, parseInt(/** @type {string} */ (stats && stats.settled_man_times), 10) || 0);
  const points = Math.max(0, parseInt(/** @type {string} */ (stats && stats.nameplate_points), 10) || 0);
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

/**
 * @param {XSB.LeaderStats | null | undefined} stats
 * @returns {string}
 */
function leaderRateHtml(stats) {
  if (!stats || (stats.review_total || 0) < 5) return '';
  const pct = Math.round((Number(stats.rate) || 0) * 100);
  return '<span class="leader-rate-pill" title="好评率 ' + pct + '% · ' + stats.review_total + ' 张有效账单">好评率 ' + pct + '%</span>';
}

/* 查询卡片 / 详情弹窗里的“这张账单的好评率”：只看这一张账单，不是团长累计。
 * 至少 5 个人评价过才显示好评率；不足 5 人时详情页只显示评价人数。 */
/**
 * @param {{ review_total?: number, review_rate?: number } | null | undefined} r
 * @param {string} [label]
 * @returns {string}
 */
function billRateHtml(r, label) {
  const total = Number(r && r.review_total) || 0;
  if (total < 5) return '';
  const pct = Math.round((Number(r.review_rate) || 0) * 100);
  return '<span class="leader-rate-pill is-bill" title="这张账单好评率 ' + pct + '% · ' + total + ' 人评价">' +
    (label || '本单好评') + ' ' + pct + '%</span>';
}

/**
 * @param {Array<string | null | undefined>} uids
 * @returns {Promise<Record<string, XSB.LeaderStats>>}
 */
async function loadLeaderCards(uids) {
  const list = Array.from(new Set((uids || []).filter(x => /^[0-9a-f-]{36}$/i.test(x || ''))));
  if (!list.length) return ST.leaderCards;
  try {
    const map = await SB.rpc('leader_cards', { p_uids: list });
    Object.assign(ST.leaderCards, map || {});
  } catch (e) { /* 拿不到就按普通名字显示 */ }
  return ST.leaderCards;
}

/* ---------- 可输入搜索的下拉（和账单编辑页物品栏同一套交互） ----------
 * items: [{ value, label, meta }]
 * 选中后 input.value = label，input.dataset.id = value（没选中就没有 dataset.id）
 */
/**
 * @param {XSB.SearchSelectOptions} [opts]
 * @returns {XSB.SearchSelectHandle | null}
 */
function mountSearchSelect(opts) {
  opts = opts || /** @type {XSB.SearchSelectOptions} */ ({});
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
    const el = /** @type {HTMLElement | null} */ (list.querySelector('.combo-item.active'));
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
    const it = /** @type {HTMLElement | null} */ (/** @type {Element} */ (ev.target).closest('.combo-item'));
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
