/* ============================================================
 * 团长结账工具 · 云账单前端模块｜账单详情 · 金额与结算
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：物品税与支付提示、固定工资表、成员分配表渲染、支付确认弹层
 *       （团长全队 / 队长凭码本队）、结清打勾、固定工资结清、队长分享码文案（codeOf 等）。
 * 详情的打开 / 关闭 / 历史版本 / 导出 / 事件绑定在 bill-detail.js。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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
