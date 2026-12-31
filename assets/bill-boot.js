/* ============================================================
 * 团长结账工具 · 云账单前端模块｜事件绑定与启动入口
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：bindEvents 全站事件绑定、boot 启动、草稿与云端核对 / 恢复提示，
 *       以及 window.BillApp（index.html 与控制台调试、测试钩子）。
 * 必须排在所有 bill-*.js 最后加载：文件末尾会立刻注册并调用 boot()。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

function bindEvents() {
  initDatePickers();
  initBanner();
  initWall();

  // 标签页
  $$('.page-tab').forEach(b => b.addEventListener('click', () => switchPane(b.dataset.pane)));

  // 登录
  const openBtn = $('authOpenBtn');
  if (openBtn) openBtn.addEventListener('click', () => openAuth('login'));

  // Bug 反馈
  const bugBtn = $('bugReportBtn');
  if (bugBtn) bugBtn.addEventListener('click', openBugReport);
  // 更新日志
  const logBtn = $('changelogBtn');
  if (logBtn) logBtn.addEventListener('click', openChangelog);
  const outBtn = $('authOutBtn');
  if (outBtn) outBtn.addEventListener('click', () => {
    if (!confirm('退出登录？已经上传的账单不受影响。')) return;
    if (window.XSB_AUTH) XSB_AUTH.clear();
    renderAuthBar();
    toast('已退出登录');
  });
  $$('.auth-mode').forEach(b => b.addEventListener('click', () => setAuthMode(b.dataset.amode)));
  const auSubmit = $('auSubmit');
  if (auSubmit) auSubmit.addEventListener('click', submitAuth);
  const auCancel = $('auCancel');
  if (auCancel) auCancel.addEventListener('click', closeAuth);
  const auForgot = $('auForgot');
  if (auForgot) auForgot.addEventListener('click', function () {
    closeAuth();
    location.href = accountUrl('?forgot=1');
  });
  const auPass = $('auPass');
  if (auPass) auPass.addEventListener('input', updatePwHint);
  signupFlow = (window.XSB_SIGNUP && typeof window.XSB_SIGNUP.create === 'function') ? window.XSB_SIGNUP.create({
    emailEl: $('auEmail'), passwordEl: $('auPass'), nicknameEl: $('auNick'),
    codeRowEl: $('auCodeRow'), codeEl: $('auCode'), sendBtnEl: $('auSendCode'), submitBtnEl: $('auSubmit'),
    notify: function (text, kind) {
      const m = $('auMsg');
      if (!m) return;
      m.textContent = text || '';
      m.className = 'auth-msg' + (kind === 'ok' ? ' is-ok' : kind === 'err' ? ' is-err' : '');
    },
    submitLabel: function () { return authMode === 'signup' ? '注册' : '登录'; },
    onDone: function () { finishAuthed('注册成功，可以上传账单了'); }
  }) : null;
  ['auEmail', 'auPass', 'auNick'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); submitAuth(); } });
  });

  // 保存并上传
  const saveBtn = $('saveAndUploadBtn');
  if (saveBtn) saveBtn.addEventListener('click', saveAndUpload);

  // 编辑页任何输入都标记「有改动」，顺手自动存本地
  const paneEdit = $('paneEdit');
  if (paneEdit) {
    const isNoise = (t) => {
      if (!t) return true;
      if (t.closest('#actionButtons')) return true;   // 截图 / 保存 / 目录
      if (t.closest('#billState')) return true;       // 在查询页打开 / 新建空白账单
      if (t.closest('.tax-info-wrap')) return true;   // 税费说明浮窗
      return false;
    };
    paneEdit.addEventListener('input', (ev) => {
      if (isNoise(ev.target)) return;
      markDirty();
    });
    paneEdit.addEventListener('change', (ev) => {
      if (isNoise(ev.target)) return;
      markDirty();
      // 打勾后立刻重算编辑页的「可领 / 已领」标签（不用等下次改金额）
      if (ev.target && ev.target.closest && ev.target.closest('.paid-check') &&
          typeof calculateGeneral === 'function') {
        calculateGeneral();
      }
    });
    // 滑块（可领/待售、均分/奶补、交易税）和下拉、增删行都只有 click，没有 input/change
    paneEdit.addEventListener('click', (ev) => {
      if (isNoise(ev.target)) return;
      const hit = ev.target.closest(
        '.status-switch, .milk-switch, .taxmode-switch, .del-switch, ' +
        '.pay-opt, .mode-btn, .view-switch, .remove-g-person, .remove-f-person, ' +
        '.add-person-btn, #addItemBtn, #addGeneralPersonBtn, #addFixedPersonBtn, ' +
        '#clearGeneralPeopleBtn, #clearFixedPeopleBtn');
      if (hit) markDirty();
    });
  }

  // 编辑页公告框手改时，清掉模板高亮（模板只是填入内容，不锁死）
  const billNoticeTa = $('billNotice');
  if (billNoticeTa) billNoticeTa.addEventListener('input', () => {
    selectedNoticeTplId = null;
    renderBillNoticeTemplates();
  });

  // 编辑页团长公告：展开 / 收起模板选择，点外面收起
  const billNoticeTplBtn = $('billNoticeTplBtn');
  if (billNoticeTplBtn) billNoticeTplBtn.addEventListener('click', () => {
    if (!Auth.isOn()) return;
    noticeTplMenuOpen = !noticeTplMenuOpen;
    renderBillNoticeTemplates();
    if (noticeTplMenuOpen && noticeTemplates == null) {
      loadNoticeTemplates(true).then(() => renderBillNoticeTemplates());
    }
  });
  document.addEventListener('click', (ev) => {
    if (!noticeTplMenuOpen) return;
    const t = ev.target;
    if (t && t.closest && (t.closest('#billNoticeTpls') || t.closest('#billNoticeTplBtn'))) return;
    noticeTplMenuOpen = false;
    renderBillNoticeTemplates();
  });

  // 队伍窗口 / 团长窗口确认后也算改动（它们改的是 dataset，不冒泡）
  ['confirmTeamBtn', 'confirmChiefBtn'].forEach(id => {
    const b = $(id);
    if (b) b.addEventListener('click', () => setTimeout(markDirty, 120));
  });

  // 查询：来源切换 / 过滤 / 刷新 / 文件夹
  $$('.q-src-btn').forEach(b => b.addEventListener('click', () => switchQSource(b.dataset.src)));
  const qfBtn = $('qFilterBtn');
  if (qfBtn) qfBtn.addEventListener('click', () => toggleFilters());
  const qpBtn = $('qPasteBtn');
  if (qpBtn) qpBtn.addEventListener('click', openPasteModal);
  const qmtBtn = $('qMyTeamsBtn');
  if (qmtBtn) qmtBtn.addEventListener('click', openMyTeams);
  const pasteOk = $('pasteOk');
  if (pasteOk) pasteOk.addEventListener('click', confirmPaste);
  const pasteCancel = $('pasteCancel');
  if (pasteCancel) pasteCancel.addEventListener('click', closePasteModal);
  const pasteClose = $('pasteClose');
  if (pasteClose) pasteClose.addEventListener('click', closePasteModal);
  const certOpen = $('certOpenBtn');
  if (certOpen) certOpen.addEventListener('click', () => openCertModal('self'));
  const certClose = $('certClose');
  if (certClose) certClose.addEventListener('click', closeCertModal);
  const pasteModalEl = $('pasteModal');
  if (pasteModalEl) pasteModalEl.addEventListener('click', ev => { if (ev.target === pasteModalEl) closePasteModal(); });
  const certModalEl = $('certModal');
  if (certModalEl) certModalEl.addEventListener('click', ev => { if (ev.target === certModalEl) closeCertModal(); });
  const checkinClose = $('checkinClose');
  if (checkinClose) checkinClose.addEventListener('click', closeCheckinModal);
  const checkinModalEl = $('checkinModal');
  if (checkinModalEl) checkinModalEl.addEventListener('click', ev => { if (ev.target === checkinModalEl) closeCheckinModal(); });
  const noticeClose = $('noticeClose');
  if (noticeClose) noticeClose.addEventListener('click', closeNoticeModal);
  const noticeModalEl = $('noticeModal');
  if (noticeModalEl) noticeModalEl.addEventListener('click', ev => { if (ev.target === noticeModalEl) closeNoticeModal(); });
  const noticeSaveBtn = $('noticeSave');
  if (noticeSaveBtn) noticeSaveBtn.addEventListener('click', () => saveBillNotice(noticeSaveBtn));
  const noticeTplNewBtn = $('noticeTplNew');
  if (noticeTplNewBtn) noticeTplNewBtn.addEventListener('click', newNoticeTemplate);
  const noticeTplCancelBtn = $('noticeTplCancel');
  if (noticeTplCancelBtn) noticeTplCancelBtn.addEventListener('click', resetNoticeTplEditor);
  const noticeTplSaveBtn = $('noticeTplSave');
  if (noticeTplSaveBtn) noticeTplSaveBtn.addEventListener('click', () => saveNoticeTemplate(noticeTplSaveBtn));
  const checkinSaveBtn = $('certSaveCheckin');
  if (checkinSaveBtn) checkinSaveBtn.addEventListener('click', () => saveCheckin(checkinSaveBtn));
  const checkinCancelBtn = $('certCancelCheckin');
  if (checkinCancelBtn) checkinCancelBtn.addEventListener('click', () => onCheckinCancelClick(checkinCancelBtn));
  ['checkinDurHour', 'checkinDurMinute'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('change', () => {
      const m = $('checkinMsg');
      if (m) { m.textContent = ''; m.classList.remove('is-warn'); }
      resetCheckinCancel();
    });
  });
  ['checkinAt', 'checkinPlace'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('input', () => {
      const m = $('checkinMsg');
      if (m) { m.textContent = ''; m.classList.remove('is-warn'); }
      resetCheckinCancel();
    });
  });
  // 详情页顶部的时间段状态（未开始 / 正在结账 / 已结束）每 15 秒刷新一次
  setInterval(() => {
    if (ST.bill) updateDetailCheckinStatus();
  }, 15000);
  const qrBtn = $('qRefreshBtn');
  if (qrBtn) qrBtn.addEventListener('click', refreshQuery);
  const pickBtn = $('qPickFolderBtn');
  if (pickBtn) pickBtn.addEventListener('click', async () => {
    try { const h = await pickLocalFolder(); if (h) loadLocal(); }
    catch (e) { toast('选文件夹失败：' + (e.message || e.name), 'err'); }
  });
  const lrBtn = $('qLocalRefreshBtn');
  if (lrBtn) lrBtn.addEventListener('click', () => loadLocal());

  const applyFilterNow = () => {
    if (ST.query.src === 'local' && (ST.local.list || []).length) renderLocalRows();
    else if (ST.query.src === 'local') loadLocal();
    else loadCloud(1);
  };
  const sBtn = $('qSearchBtn');
  if (sBtn) sBtn.addEventListener('click', () => { loadCloud(1); });
  // 查找框右侧清空键：框里有内容才出现，点一下清空并立即恢复全部账单
  function syncQnClear() {
    const box = $('qNameClear');
    const inp = $('qName');
    if (box) box.hidden = !(inp && (inp.value || '').trim());
  }
  syncQnClear();
  const qnClearBtn = $('qNameClear');
  if (qnClearBtn) qnClearBtn.addEventListener('click', () => {
    const inp = $('qName');
    if (inp) { inp.value = ''; inp.focus(); }
    syncQnClear();
    clearTimeout(window.__qnT);
    applyFilterNow();
  });
  const rBtn = $('qResetBtn');
  if (rBtn) rBtn.addEventListener('click', () => {
    ['qName', 'qItem', 'qFrom', 'qTo', 'qRaid', 'qOwner'].forEach(id => { const el = $(id); if (el) el.value = ''; });
    if ($('qCertified')) $('qCertified').checked = false;
    $('qOnlyClaim').checked = false;
    $('qHideSettled').checked = false;
    $('qUnpaidOnly').checked = false;
    if ($('qMine')) $('qMine').checked = false;
    if ($('qFollowed')) $('qFollowed').checked = false;
    syncQnClear();
    syncFilterChips();
    applyFilterNow();
  });
  ['qName', 'qRaid', 'qItem', 'qOwner'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); applyFilterNow(); } });
  });
  ['qFrom', 'qTo', 'qOnlyClaim', 'qHideSettled', 'qUnpaidOnly', 'qCertified', 'qMine', 'qFollowed'].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener('change', () => { syncFilterChips(); applyFilterNow(); });
  });
  syncFilterChips();
  bindLeaderTips();
  // 填了「角色名」自动切到按人看明细，清空就回到按账单
  const qn = $('qName');
  if (qn) qn.addEventListener('input', () => {
    syncQnClear();
    clearTimeout(window.__qnT);
    window.__qnT = setTimeout(() => {
      const hasName = !!(qn.value || '').trim();
      if (hasName !== (ST.query.view === 'line')) loadCloud(1);
    }, 500);
  });

  // 分享码


  // 详情弹层关闭
  const closeBtn = $('bmClose');
  if (closeBtn) closeBtn.addEventListener('click', closeBill);
  // 手机：往下滚时收起红色关闭按钮，往上滚才出现（桌面按钮在抬头里，不受影响）
  const bmScrollBox = document.querySelector('#billModal .bill-modal-box');
  if (bmScrollBox) {
    bmScrollBox.addEventListener('scroll', () => {
      if (!closeBtn) return;
      // 竖屏和手机横屏都算「面板整体滚」；桌面窗口不参与
      const touchViewport = window.matchMedia &&
        window.matchMedia('(max-width: 620px), (max-width: 960px) and (max-height: 520px)').matches;
      if (!touchViewport) return;
      const t = bmScrollBox.scrollTop;
      if (Math.abs(t - bmLastScrollTop) < 6) return;
      if (t <= 2) closeBtn.classList.remove('is-hidden');          // 回到顶部：一定显示
      else if (t > bmLastScrollTop) closeBtn.classList.add('is-hidden');   // 往下滚：收起
      else closeBtn.classList.remove('is-hidden');                 // 往上滚：出现
      bmLastScrollTop = t;
    }, { passive: true });
  }
  const modal = $('billModal');
  if (modal) modal.addEventListener('click', ev => { if (ev.target === modal) closeBill(); });
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    // 通用确认弹窗在最上层时，让它自己的 Esc 监听去关，别顺手把下面的详情也关了
    const um = $('uiModal');
    if (um && um.classList.contains('is-on')) return;
    const nm = $('noticeModal');
    if (nm && nm.classList.contains('is-open')) { closeNoticeModal(); return; }
    const ck = $('checkinModal');
    if (ck && ck.classList.contains('is-open')) { closeCheckinModal(); return; }
    const am = $('authModal');
    if (am && am.classList.contains('is-open')) { closeAuth(); return; }
    const bm = $('billModal');
    if (bm && bm.classList.contains('is-open')) closeBill();
    if (noticeTplMenuOpen) {
      noticeTplMenuOpen = false;
      renderBillNoticeTemplates();
      const tb = $('billNoticeTplBtn');
      if (tb) { try { tb.focus({ preventScroll: true }); } catch (e) { try { tb.focus(); } catch (e2) {} } }
    }
  });

  // 登录状态变化
  if (window.XSB_AUTH) XSB_AUTH.onChange(() => {
    renderAuthBar();
    if (!Auth.isOn()) {
      if ($('qMine')) $('qMine').checked = false;
      if ($('qFollowed')) $('qFollowed').checked = false;
    }
    syncFilterChips();
    if (Auth.isOn()) {
      loadCertState(true).then(() => {
        renderCertBtn(); renderAuthBar();
        // 从认证码链接进来、刚才被要求先登录：登录成功后自动把兑换窗口弹回来
        if (pendingCertRedeem) { pendingCertRedeem = false; openCertModal('self', 'redeem'); }
      });
      noticeTemplates = null;
      loadNoticeTemplates(true).then(() => {
        markNoticeTemplateForText();
        applyDefaultNoticeTemplate();
      });
    } else {
      certState = null; renderCertBtn();
      noticeTemplates = null;
      selectedNoticeTplId = null;
      renderBillNoticeTemplates();
      const nm = $('noticeModal');
      if (nm && nm.classList.contains('is-open')) closeNoticeModal();
    }
  });
}

async function boot() {
  // 脚本已经下载完，立刻抢占式预加载铭牌底图（不会再跟首屏脚本抢带宽）
  preloadNameplateArt();
  // 令牌过期时先静默续期一次，再开始拉数据 —— 否则首屏 RPC 会带着过期 token 报 JWT expired。
  // site-nav 也会调 refresh，XSB_AUTH.refresh 内部是单例，不会重复请求。
  if (window.XSB_AUTH && XSB_AUTH.state() === 'expired') {
    try { await Auth.refresh(); } catch (e) { /* 续不上就按游客走 */ }
  }
  renderAuthBar();
  // URL 参数提前解析：?bill= 分享链接直达详情，先不拉查询列表（省下带宽/请求给详情）
  const sp = new URLSearchParams(location.search);
  const urlCode = sp.get('code');
  const urlBill = sp.get('bill');
  const urlNotice = sp.get('notice');
  const urlCert = sp.get('cert');
  const urlPaste = sp.get('paste');
  switchPane('query', { skipLoad: !!(urlBill && !urlCode) });
  bindEvents();
  initFolderExport();
  if (Auth.isOn()) {
    loadMyNick().then(() => renderAuthBar());
    loadCertState(true).then(() => { renderCertBtn(); renderAuthBar(); });
    loadNoticeTemplates(true).then(() => {
      markNoticeTemplateForText();
      applyDefaultNoticeTemplate();
    });
  } else {
    renderCertBtn();
    renderBillNoticeTemplates();
  }

  // URL 参数优先处理：分享链接 / 分享码要能直接打开
  if (urlCode) {
    setTimeout(() => useCode(urlCode), 300);
  } else if (urlBill) {
    openBill(urlBill);
  } else if (urlCert) {
    // 认证码链接：直接开兑换窗口。没登录就先引导登录，登录成功后自动再弹一次。
    pendingCertRedeem = !Auth.isOn();
    setTimeout(() => openCertModal('self', 'redeem'), 300);
  } else if (urlPaste) {
    // 队长分享码链接：直接开粘贴窗口，整段话粘进来就能给本队结账
    setTimeout(() => openPasteModal(), 300);
  } else if (sp.get('pane') === 'query') {
    switchPane('query');
  }
  if (urlNotice && Auth.isOn()) {
    setTimeout(() => openNoticeById(urlNotice), 500);
  }

  // 再提示上有上次没清空的本地草稿
  await offerRestoreDraft();

}

async function verifyDraftAgainstCloud(rec) {
  if (!rec.cloudId) return;
  try {
    const v = await SB.rpc('bill_versions', { p_ids: [rec.cloudId] });
    const iso = v && v[rec.cloudId];
    if (!iso) return;
    const cloudTs = new Date(iso).getTime();
    const localTs = rec.updatedAt || 0;
    if (cloudTs + 1000 >= localTs) {
      // 云端反而更新，说明本地这份其实不新
      if (ST.cloudDirty) {
        ST.cloudDirty = false;
        ST.uploadedAt = iso;
        renderSaveBtn();
        renderBillState();
      }
    }
  } catch (e) { /* 网络问题就算了 */ }
}

async function offerRestoreDraft() {
  try {
    const lastId = await Store.metaGet('lastBillId');
    if (!lastId) return;
    const rec = await Store.get(lastId);
    if (!rec || !rec.bill) return;
    const b = rec.bill;
    if (!b.members || !b.members.length) return;

    // 注意：这里绝对不能提前设 ST.localId / ST.cloudId
    // 否则用户不点「继续编辑上次的账单」，直接改内容上传，就会覆盖上次那条
    const p = $('billState');
    if (!p) return;
    p.style.display = '';
    p.innerHTML = '<span class="chip">有上次没清空的本地草稿</span>' +
      '<button type="button" class="auth-mini" id="bsRestoreBtn" style="padding:4px 11px;">继续编辑上次的账单</button>' +
      '<button type="button" class="auth-mini" id="bsDiscardBtn" style="padding:4px 11px;">丢弃它</button>';
    const rb = $('bsRestoreBtn');
    if (rb) rb.addEventListener('click', () => {
      // 草稿保存时间晚于上次上传时间 → 云端还是旧版，需要重新上传
      const upTs = rec.uploadedAt ? new Date(rec.uploadedAt).getTime() : 0;
      const needUpload = !!rec.cloudId && (!upTs || (rec.updatedAt || 0) > upTs + 1000);
      applyBill(Object.assign({ public_id: rec.cloudId || rec.localId, updated_at: rec.uploadedAt }, b),
        { cloudDirty: needUpload });
      toast(needUpload ? '已恢复草稿 · 这份改动还没传上去' : '已恢复上次的草稿');
      if (needUpload && rec.cloudId) verifyDraftAgainstCloud(rec);
    });
    const db = $('bsDiscardBtn');
    if (db) db.addEventListener('click', async () => {
      await Store.del(rec.localId);
      ST.localId = null; ST.cloudId = null;
      renderBillState(); renderSaveBtn();
      toast('已丢弃');
    });
  } catch (e) { /* 恢复失败不影响使用 */ }
}

// 从别的标签页切回来时重新读一次昵称：账号页可能刚改过名（G2 不拿旧缓存一直用）
document.addEventListener('visibilitychange', function () {
  if (!document.hidden && Auth.isOn()) {
    loadMyNick(true).then(function () { renderAuthBar(); }, function () {});
  }
});

window.addEventListener('beforeunload', (ev) => {
  if (location.search.indexOf('noblock') >= 0) return;
  if (isWorkSafe()) return;
  ev.preventDefault();
  ev.returnValue = '';
});

// 供 index.html 内部或控制台调试用
function exposeBillApp() {
  window.BillApp = {
    collectBill, applyBill, saveAndUpload, loadCloud, loadLocal, openBill, switchPane,
    importLocal, exportToFolder, switchFolder, billFileName, shareCodeText, certCodeText, pickCode,
    isWorkSafe, loadCertState, openCertModal, openPasteModal, shareTeamToClipboard,
    loadCertList, saveContact, flashMemberRow,
    openCheckinModal, closeCheckinModal,
    openNoticeModal, closeNoticeModal, loadNoticeTemplates,
    openNotice, openNoticeById, openNameplateUp, openNameplateProgress, closeNameplateUp, openBugReport, openBanner,
    openAllReviews,
    openWall, loadBannerWall, refreshWall,
    state: ST, Store,
    // 测试钩子：headless 里没法弹系统选文件夹对话框，直接注入数据测渲染
    _setLocalForTest(list, versions) {
      ST.local.list = list || [];
      ST.local.versions = versions || {};
      switchQSource('local');
      renderLocalRows();
    },
    // 测试钩子：验证列表日期块的「周几 + 几天前」
    _dateMetaForTest(v, ts) { return { week: weekTextOf(v), ago: agoTextOf(v, ts) }; },
    _billCardForTest(r) { return billCardHtml(r); },
    // 测试钩子：铭牌等级 / 气泡渲染
    _leaderBadgeForTest(uid, name, certified, stats) { return leaderBadgeHtml(uid, name, certified, stats); },
    _leaderLevelForTest(points) { return leaderLevel(points).key; }
  };
}

function startBillApp() {
  exposeBillApp();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}

// 有脚本加载守卫时（index.html 里的内联脚本）：等缺失的脚本补载回来后再启动，避免带着缺模块运行；
// 没有守卫（旧页面 / 测试片段）时保持原来的立即启动行为。
if (window.__XSB_BILL_GUARD__ && typeof window.__XSB_BILL_GUARD__.whenReady === 'function') {
  window.__XSB_BILL_GUARD__.whenReady(startBillApp);
} else {
  startBillApp();
}
