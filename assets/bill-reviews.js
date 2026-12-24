/* ============================================================
 * 团长结账工具 · 云账单前端模块｜账单评价
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：⑧ 评价统计行、好评 / 差评投票、写文字评价、名单成员项、
 *       全部评价弹窗与评价加载（refreshReviews / loadBillReviews 等）。
 * 可搜索下拉 mountSearchSelect 已抽到 bill-ui.js。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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
