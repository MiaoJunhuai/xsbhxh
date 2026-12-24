/* ============================================================
 * 团长结账工具 · 云账单前端模块｜登录 / 注册与入口切换
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：⑪ 登录 / 注册弹窗（含验证码提示）、⑫ 分享码 / 口令入口与 URL 参数解析、
 *       ⑬ 编辑页 / 查询页切换（switchPane）。
 * 全局登录态判断与续期仍在全站唯一的 assets/auth-state.js；这里只是结账工具侧的弹窗与入口。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

/* ============================================================
 * 11. 登录 / 注册
 * ============================================================ *//* ============================================================
 * 11. 登录 / 注册
 * ============================================================ */
let authMode = 'login';
let signupFlow = null;

function pwCheck(pw) {
  pw = pw || '';
  const rules = {
    len: pw.length >= 10,
    upper: /[A-Z]/.test(pw),
    digit: /[0-9]/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw)
  };
  return { ok: rules.len && rules.upper && rules.digit && rules.symbol, rules: rules };
}

function updatePwHint() {
  const pass = $('auPass');
  const bars = $('auBars');
  const hint = $('auHint');
  if (!pass) return;
  if (authMode !== 'signup') {
    if (bars) bars.style.display = 'none';
    if (hint) hint.style.display = 'none';
    return;
  }
  if (bars) bars.style.display = '';
  if (hint) hint.style.display = '';
  const r = pwCheck(pass.value).rules;
  if (bars) {
    const arr = Array.from(bars.children);
    const states = [r.len, r.upper, r.digit, r.symbol];
    arr.forEach((el, i) => el.className = states[i] ? 'ok' : '');
  }
}

function accountUrl(suffix) {
  const local = location.protocol === 'file:' || /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  return (local ? 'https://xinshoubaohu.cn/' : '../') + 'account/index.html' + (suffix || '');
}

function finishAuthed(text) {
  renderAuthBar();
  closeAuth();
  loadCertState(true).then(() => renderCertBtn());
  toast(text || '登录成功');
}

function openAuth(mode) {
  authMode = mode === 'signup' ? 'signup' : 'login';
  const modal = $('authModal');
  if (!modal) return;
  $('authTitle').textContent = authMode === 'signup' ? '注册' : '登录';
  $$('.auth-mode', modal).forEach(b => b.classList.toggle('is-active', b.dataset.amode === authMode));
  $('auNick').hidden = authMode !== 'signup';
  $('auForgot').hidden = authMode !== 'login';
  $('auPass').setAttribute('autocomplete', authMode === 'signup' ? 'new-password' : 'current-password');
  $('auSubmit').textContent = authMode === 'signup' ? '注册' : '登录';
  $('auMsg').textContent = '';
  $('auMsg').className = 'auth-msg';
  updatePwHint();
  if (signupFlow) signupFlow.setSignup(authMode === 'signup');
  modal.classList.add('is-open');
  setTimeout(() => { try { $('auEmail').focus(); } catch (e) {} }, 60);
}

function closeAuth() {
  const modal = $('authModal');
  if (modal) modal.classList.remove('is-open');
}

function setAuthMode(m) {
  authMode = m === 'signup' ? 'signup' : 'login';
  openAuth(authMode);
}

function getPlayerId() {
  const K = 'xsbhxh_player_id_v1';
  let v = '';
  try { v = localStorage.getItem(K) || ''; } catch (e) {}
  if (/^[0-9a-f-]{36}$/i.test(v)) return v;
  const id = uuid();
  try { localStorage.setItem(K, id); } catch (e) {}
  return id;
}

async function submitAuth() {
  const email = ($('auEmail').value || '').trim();
  const pass = $('auPass').value || '';
  const msg = $('auMsg');
  const btn = $('auSubmit');
  const isSignup = authMode === 'signup';

  if (btn && btn.disabled) return;
  const fail = (m) => { msg.textContent = m; msg.className = 'auth-msg is-err'; };

  if (isSignup) {
    if (signupFlow) return signupFlow.submit();
    return fail('注册模块还没加载出来，刷新页面再试');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('邮箱格式不对');
  if (!pass) return fail('请输入密码');

  busy(btn, true, '处理中…');
  try {
    const data = (window.XSB_AUTH && typeof XSB_AUTH.signInWithPassword === 'function')
      ? await XSB_AUTH.signInWithPassword(email, pass)
      : await SB.auth('/auth/v1/token?grant_type=password', { email: email, password: pass });
    if (!data || !data.access_token) throw new Error('登录没拿到登录状态，请稍后重试');
    window.XSB_AUTH.save(data);
    finishAuthed('登录成功');
  } catch (e) {
    const kind = (window.XSB_AUTH && XSB_AUTH.errorKind) ? XSB_AUTH.errorKind(e) : '';
    const m = (window.XSB_AUTH && XSB_AUTH.errorText) ? XSB_AUTH.errorText(e) : (e.message || '操作失败');
    if (kind === 'email_not_confirmed' && window.XSB_EMAIL_VERIFY && typeof window.XSB_EMAIL_VERIFY.open === 'function') {
      fail(m);
      window.XSB_EMAIL_VERIFY.open({
        email: email,
        sent: false,
        submitText: '验证并登录',
        onVerified: function () { finishAuthed('验证成功，已登录'); }
      });
    } else {
      fail(m);
    }
  } finally {
    busy(btn, false);
  }
}

/* ============================================================
 * 12. 分享码入口 / URL 参数
 * ============================================================ */
/* ---------- 口令（仿淘宝）：从一整段话里抠出 8 位码 ---------- */
let clipChecked = false;

function parseShareCode(text) {
  const t = String(text || '');
  if (t.indexOf('账单码') < 0) return '';
  const m = t.match(/分享码\s*([2-9A-HJKMNP-Za-hjkmnp-z]{8})/);
  return m ? m[1].toUpperCase() : '';
}

function showCodeBanner(code) {
  if ($('codeBanner')) return;
  const el = document.createElement('div');
  el.className = 'code-banner';
  el.id = 'codeBanner';
  el.innerHTML = '<span>检测到分享码 <b>' + ESC(code) + '</b>，要打开这张账单吗？</span>' +
    '<button type="button" id="cbOpen">打开</button>' +
    '<button type="button" class="ghost" id="cbClose">忽略</button>';
  document.body.appendChild(el);
  $('cbOpen').addEventListener('click', () => { el.remove(); useCode(code); });
  $('cbClose').addEventListener('click', () => el.remove());
}

async function tryClipboardCode() {
  if (clipChecked) return;
  clipChecked = true;
  if (!navigator.clipboard || !navigator.clipboard.readText) return;
  try {
    const txt = await navigator.clipboard.readText();
    const code = parseShareCode(txt);
    if (code) showCodeBanner(code);
  } catch (e) { /* 用户没给剪贴板权限，正常 */ }
}

async function pasteFromClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    toast('这个浏览器不支持读剪贴板，手动把整段话粘到框里', 'err');
    return;
  }
  try {
    const txt = await navigator.clipboard.readText();
    let code = parseShareCode(txt);
    if (!code) {
      const m = String(txt || '').trim().match(/^[2-9A-HJKMNP-Za-hjkmnp-z]{8}$/);
      if (m) code = m[0].toUpperCase();
    }
    if (!code) { toast('剪贴板里没找到分享码', 'err'); return; }
    const inp = $('qCodeInput');
    if (inp) inp.value = code;
    useCode(code);
  } catch (e) {
    toast('读不了剪贴板（浏览器拦了），手动粘到框里吧', 'err');
  }
}

async function useCode(raw) {
  const code = String(raw || '').trim().toUpperCase();
  if (code.length !== 8) { toast('分享码是 8 位', 'err'); return; }
  const btn = $('qCodeBtn');
  busy(btn, true, '查找…');
  try {
    const res = await SB.rpc('bill_by_code', { p_code: code });
    if (!res || !res.ok) {
      if (res && res.reason === 'expired') toast('这个分享码超过一周了，团长重新发一个才能结账', 'err');
      else toast('这个分享码不对，或者已经被团长重新生成了', 'err');
      return;
    }
    switchPane('query');
    openBill(res.id, { code: code, team: res.team, codeAt: res.code_at });
    toast('已打开账单，你可以给第 ' + res.team + ' 队打勾了');
  } catch (e) {
    toast(e.message || '查不到这个码', 'err');
  } finally {
    busy(btn, false);
  }
}

/* ============================================================
 * 13. 页面切换
 * ============================================================ */
function switchPane(pane, opt) {
  $$('.page-tab').forEach(b => b.classList.toggle('is-active', b.dataset.pane === pane));
  const e = $('paneEdit'), q = $('paneQuery');
  if (e) e.style.display = pane === 'edit' ? '' : 'none';
  if (q) q.style.display = pane === 'query' ? '' : 'none';
  // 切页时收掉编辑页残留的下拉浮层，免得它飘在查询页上面
  $$('.combo-panel').forEach(el => el.classList.remove('show'));
  if (pane === 'query') {
    renderAuthBar();
    // opt.skipLoad：?bill= 分享链接直达详情时先不拉列表，关闭详情后再补
    if (!(opt && opt.skipLoad) && !$('qResult').dataset.loaded) {
      $('qResult').dataset.loaded = '1';
      loadCloud(1);
    }
  }
}
