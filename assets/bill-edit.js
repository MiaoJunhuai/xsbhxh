/* ============================================================
 * 团长结账工具 · 云账单前端模块｜编辑、保存、上传与本地文件夹
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：⑤ 表单收集成账单、⑥ 账单回填表单、⑦ 编辑页状态条、⑧ 保存 / 上传、
 *       ④ 上传前核对、① 本地 / 云端打勾差异合并、本地保存到文件夹、
 *       「我的队伍」与粘贴分享码人员（openMyTeams / openPasteModal 等）。
 * 注意：原文件里的 paidKey 与 index.html 内联脚本的全局 paidKey 重名，
 *       拆分后在本文件内改叫 paidDiffKey（只影响本文件，逻辑不变）。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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
function paidDiffKey(m) {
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
  const map = new Map((d.members || []).map(m => [paidDiffKey(m), m]));
  const rows = [];
  (bill.members || []).forEach(m => {
    const c = map.get(paidDiffKey(m));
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
  const map = new Map((d.members || []).map(m => [paidDiffKey(m), m]));
  (bill.members || []).forEach(m => {
    const c = map.get(paidDiffKey(m));
    if (!c) return;
    m.gold_paid = !!m.gold_paid || !!c.gold_paid;
    m.rmb_paid = !!m.rmb_paid || !!c.rmb_paid;
  });
  return bill;
}

function useCloudPaid(bill, d) {
  const map = new Map((d.members || []).map(m => [paidDiffKey(m), m]));
  (bill.members || []).forEach(m => {
    const c = map.get(paidDiffKey(m));
    if (!c) return;
    m.gold_paid = !!c.gold_paid;
    m.rmb_paid = !!c.rmb_paid;
  });
  return bill;
}

/* 以本地为准：把云端多勾的取消掉（只对差异项，几个请求）
 * 必须在 bill_save 之前调，member_id 还是云端的旧 id */
async function cancelCloudExtras(bill, d) {
  const map = new Map((bill.members || []).map(m => [paidDiffKey(m), m]));
  let n = 0;
  for (const c of (d.members || [])) {
    const m = map.get(paidDiffKey(c));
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

/**
 * 把当前编辑表单收集成一份账单（上传前的草稿形状）。
 * @returns {XSB.BillDraft | null} 没有任何物品 / 人员时返回 null
 */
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
