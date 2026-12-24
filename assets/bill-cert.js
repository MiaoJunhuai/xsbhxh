/* ============================================================
 * 团长结账工具 · 云账单前端模块｜认证团长
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：⑯ 认证团长——认证状态、认证码兑换、申请与审核、认证列表、撤销、
 *       团长联系信息、我的铭牌进度入口、设置团长信息弹窗（renderCertBody 等）。
 * 打卡设置与粘贴分享码人员不在这里：分别在 bill-checkin.js、bill-edit.js。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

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
