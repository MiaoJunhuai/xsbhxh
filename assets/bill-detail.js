/* ============================================================
 * 团长结账工具 · 云账单前端模块｜账单详情 · 打开、渲染与事件绑定
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：详情权限判断（canEditTeam / sessCodeOf）、打开与关闭（openBill / closeBill）、
 *       历史版本、复制链接、导出截图、关注、状态标签、renderBillDetail 主渲染、
 *       删除确认、bindDetailEvents 事件绑定。
 * 结算 / 表格渲染在 bill-detail-pay.js；公告在 bill-notices.js；打卡条在 bill-checkin.js。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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

/**
 * @param {string} id 账单 id
 * @param {{ code?: string, team?: number | string, codeAt?: string, highlight?: string }} [opt]
 * @returns {Promise<void>}
 */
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
/**
 * @param {XSB.BillDetail | XSB.BillListItem | null | undefined} b
 * @returns {boolean}
 */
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

/**
 * @param {XSB.BillDetail | XSB.BillListItem | null | undefined} b
 * @returns {boolean}
 */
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

/**
 * @param {XSB.BillDetail} d
 * @returns {void}
 */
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
