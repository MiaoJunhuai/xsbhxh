/* ===== 找回密码弹窗（两种入口） =====
 *
 * 1. 刀哥手工发的：account/index.html?reset=16位码
 *    → 调 RPC password_reset_apply（表里校验/作废，后端直接改密码并清会话）
 * 2. 邮箱自助发的：Supabase 重置邮件点开后会带着 #access_token=...&type=recovery
 *    → 调 PUT /auth/v1/user 设新密码，再调 RPC password_reset_finish 清掉旧会话和手工找回码
 *
 * 两种入口打开后都自动弹「重设密码」窗口。校验规则：≥10 位，同时含大写字母、数字、符号。
 * 邮件恢复令牌只留在内存里用，不写 localStorage；关窗或改完都会把地址里的令牌/口令清掉。
 */
(function () {
  'use strict';
  if (window.__XSB_RESET_LOADED__) return;
  window.__XSB_RESET_LOADED__ = true;

  var SB = 'https://xjyovpninpfztldqoddj.supabase.co';
  var KEY = 'sb_publishable_uDRHXpUMaX9Wa2WJrqefrA_cK27Qqxl';

  var code = '';
  try { code = (new URLSearchParams(location.search).get('reset') || '').trim().toUpperCase(); } catch (e) {}

  var hashParams = null;
  try {
    var hashText = location.hash ? location.hash.replace(/^#/, '') : '';
    hashParams = hashText ? new URLSearchParams(hashText) : null;
  } catch (e) {}
  var emailToken = hashParams ? (hashParams.get('access_token') || '') : '';
  var hashType = hashParams ? (hashParams.get('type') || '') : '';
  var hashError = hashParams ? (hashParams.get('error_description') || hashParams.get('error') || '') : '';

  var queryParams = null;
  try { queryParams = new URLSearchParams(location.search); } catch (e) {}
  if (!hashError && queryParams) {
    hashError = queryParams.get('error_description') || queryParams.get('error') || '';
  }

  var mode = '';
  if (code) mode = 'code';
  else if (hashType === 'recovery' && emailToken) mode = 'email';
  else if (hashError) mode = 'error';
  if (!mode) return;

  var css = [
    '.xsb-reset-mask{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(50,38,20,.45);}',
    '.xsb-reset-card{position:relative;width:100%;max-width:400px;max-height:calc(100vh - 32px);overflow-y:auto;padding:26px 22px 22px;background:#fffaf0;border:1px solid rgba(139,110,60,.28);border-radius:18px;box-shadow:0 18px 50px rgba(60,45,20,.28);color:#4e3e2b;font-family:"PingFang SC","Microsoft YaHei","Segoe UI",system-ui,sans-serif;box-sizing:border-box;}',
    '.xsb-reset-card *{box-sizing:border-box;}',
    '.xsb-reset-title{margin:0 0 16px;padding-right:30px;font-size:20px;font-weight:700;color:#3f3122;letter-spacing:.04em;}',
    '.xsb-reset-label{display:block;margin:0 0 6px;font-size:13px;color:#7b6a50;}',
    '.xsb-reset-input{display:block;width:100%;margin:0 0 12px;padding:11px 13px;font-size:14px;font-family:inherit;color:#4e3b21;background:#fff;border:1px solid rgba(139,110,60,.35);border-radius:10px;outline:none;}',
    '.xsb-reset-input:focus{border-color:#b8860b;box-shadow:0 0 0 3px rgba(184,134,30,.16);}',
    '.xsb-reset-msg{min-height:1.2em;margin:0 0 10px;font-size:12.5px;line-height:1.5;color:#7b6a50;}',
    '.xsb-reset-msg.is-err{color:#b0361e;}',
    '.xsb-reset-btn{display:block;width:100%;padding:12px;font-size:14px;font-family:inherit;font-weight:700;color:#fff8e6;background:linear-gradient(145deg,#b8860b,#96690a);border:none;border-radius:10px;cursor:pointer;}',
    '.xsb-reset-btn:disabled{opacity:.55;cursor:default;}',
    '.xsb-reset-x{position:absolute;top:10px;right:10px;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;color:#8b7a5e;background:transparent;border:none;border-radius:50%;cursor:pointer;}',
    '.xsb-reset-x:hover{background:rgba(139,110,60,.12);color:#3f3122;}',
    '.xsb-reset-done{margin:0 0 16px;font-size:14px;line-height:1.7;color:#4e3e2b;}'
  ].join('');

  var mask = null, card = null, input1 = null, input2 = null, msgEl = null, submitEl = null, doneBtn = null;
  var formEl = null, doneEl = null, errEl = null, errTextEl = null, errBtn = null;
  var success = false, busy = false, prevOverflow = '';

  function clearUrlSecrets() {
    try {
      var sp = new URLSearchParams(location.search);
      sp.delete('reset');
      var qs = sp.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    } catch (e) {}
  }

  function pwOk(p) {
    return String(p || '').length >= 10 && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
  }

  function setMsg(text, cls) {
    if (!msgEl) return;
    msgEl.textContent = text || '';
    msgEl.className = 'xsb-reset-msg' + (cls ? ' ' + cls : '');
  }

  function focusables() {
    if (!card) return [];
    return Array.prototype.slice.call(card.querySelectorAll('button:not([disabled]), input:not([disabled])'))
      .filter(function (el) { return el.offsetParent !== null; });
  }

  function finish() {
    if (mask && mask.parentNode) mask.parentNode.removeChild(mask);
    document.body.style.overflow = prevOverflow;
    mask = null;
    clearUrlSecrets();
  }

  function close() {
    if (!mask) return;
    if (success) {
      // 密码已经改好：关掉窗口顺手刷新账号页，别让「已登录」的旧界面留在屏幕上
      finish();
      location.replace(location.pathname);
    } else {
      finish();
    }
  }

  function showDone() {
    success = true;
    if (formEl) formEl.hidden = true;
    if (doneEl) doneEl.hidden = false;
    if (doneBtn) doneBtn.focus();
  }

  function showLinkError() {
    if (formEl) formEl.hidden = true;
    if (doneEl) doneEl.hidden = true;
    if (errEl) errEl.hidden = false;
    if (errTextEl) errTextEl.textContent = '这个重置密码链接已经失效了。回到账号页点「忘记密码」重新发一封邮件就好。';
    if (errBtn) errBtn.focus();
  }

  function submit() {
    if (busy) return;
    var p1 = input1 ? input1.value : '';
    var p2 = input2 ? input2.value : '';
    setMsg('');
    if (!pwOk(p1)) { setMsg('密码要至少 10 位，并且同时包含大写字母、数字和符号', 'is-err'); if (input1) input1.focus(); return; }
    if (p1.length > 72) { setMsg('密码太长了，最多 72 位', 'is-err'); if (input1) input1.focus(); return; }
    if (p1 !== p2) { setMsg('两次输入的密码不一致', 'is-err'); if (input2) input2.focus(); return; }

    busy = true;
    if (submitEl) { submitEl.disabled = true; submitEl.textContent = '保存中…'; }

    var A = window.XSB_AUTH || null;
    var req;
    if (mode === 'email') {
      if (!A || typeof A.emailUpdatePassword !== 'function') {
        setMsg('登录模块没加载完整，刷新页面再试', 'is-err');
        busy = false;
        if (submitEl) { submitEl.disabled = false; submitEl.textContent = '保存新密码'; }
        return;
      }
      req = A.emailUpdatePassword(emailToken, p1).then(function (user) {
        // 改密时 GoTrue 已吊销其他会话；再清掉当前恢复会话和还没用的手工找回码
        var cleanup = (typeof A.rpcAs === 'function')
          ? A.rpcAs('password_reset_finish', {}, emailToken).catch(function () { return null; })
          : Promise.resolve(null);
        return cleanup.then(function () { return user; });
      });
    } else {
      req = fetch(SB + '/rest/v1/rpc/password_reset_apply', {
        method: 'POST',
        headers: { 'apikey': KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_code: code, p_password: p1 })
      }).then(function (res) {
        return res.text().then(function (t) {
          var data = null;
          try { data = t ? JSON.parse(t) : null; } catch (e) {}
          if (!res.ok) {
            throw new Error((data && (data.message || data.error_description || data.hint)) || '保存失败，稍后再试');
          }
          return data;
        });
      });
    }

    req.then(function (data) {
      // 改密接口已经把旧会话全部吊销；这台设备如果登的正好是同一个账号，本地登录态也清掉
      var localUid = '';
      try { localUid = (window.XSB_AUTH && window.XSB_AUTH.uid) ? window.XSB_AUTH.uid() : ''; } catch (e) {}
      var changedUid = mode === 'email'
        ? ((data && data.id) || (data && data.user && data.user.id) || '')
        : (data && data.user_id) || '';
      if (localUid && changedUid && localUid === changedUid && window.XSB_AUTH && window.XSB_AUTH.clear) {
        try { window.XSB_AUTH.clear(); } catch (e) {}
      }
      if (input1) input1.value = '';
      if (input2) input2.value = '';
      showDone();
    }).catch(function (e) {
      var msg = '';
      if (mode === 'email' && window.XSB_AUTH && typeof window.XSB_AUTH.errorKind === 'function') {
        var kind = window.XSB_AUTH.errorKind(e);
        if (kind === 'session_not_found' || kind === 'invalid_otp' || kind === 'otp_expired') {
          msg = '这个重置密码链接已经失效了，回到账号页重新发送一封邮件就好';
        }
      }
      if (!msg) {
        msg = (window.XSB_AUTH && typeof window.XSB_AUTH.errorText === 'function' && mode === 'email')
          ? window.XSB_AUTH.errorText(e)
          : ((e && e.message) || '保存失败，稍后再试');
      }
      setMsg(msg, 'is-err');
    }).then(function () {
      busy = false;
      if (submitEl && !success) { submitEl.disabled = false; submitEl.textContent = '保存新密码'; }
    });
  }

  function build() {
    var style = document.createElement('style');
    style.id = 'xsbResetStyle';
    style.textContent = css;
    document.head.appendChild(style);

    mask = document.createElement('div');
    mask.className = 'xsb-reset-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-labelledby', 'xsbResetTitle');
    mask.innerHTML =
      '<div class="xsb-reset-card">' +
        '<button type="button" class="xsb-reset-x" id="xsbResetClose" aria-label="关闭" title="关闭">' +
          '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
        '</button>' +
        '<h2 class="xsb-reset-title" id="xsbResetTitle">重设密码</h2>' +
        '<div id="xsbResetForm">' +
          '<label class="xsb-reset-label" for="xsbResetPw1">新密码</label>' +
          '<input class="xsb-reset-input" type="password" id="xsbResetPw1" placeholder="至少 10 位，含大写字母、数字和符号" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="72">' +
          '<label class="xsb-reset-label" for="xsbResetPw2">再输一次新密码</label>' +
          '<input class="xsb-reset-input" type="password" id="xsbResetPw2" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="72">' +
          '<p class="xsb-reset-msg" id="xsbResetMsg" role="alert" aria-live="polite"></p>' +
          '<button type="button" class="xsb-reset-btn" id="xsbResetSubmit">保存新密码</button>' +
        '</div>' +
        '<div id="xsbResetDone" hidden>' +
          '<p class="xsb-reset-done">密码已改好，可以用新密码登录了。</p>' +
          '<button type="button" class="xsb-reset-btn" id="xsbResetGo">完成</button>' +
        '</div>' +
        '<div id="xsbResetErr" hidden>' +
          '<p class="xsb-reset-done" id="xsbResetErrText"></p>' +
          '<button type="button" class="xsb-reset-btn" id="xsbResetErrBtn">知道了</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    card = mask.querySelector('.xsb-reset-card');
    formEl = document.getElementById('xsbResetForm');
    doneEl = document.getElementById('xsbResetDone');
    errEl = document.getElementById('xsbResetErr');
    input1 = document.getElementById('xsbResetPw1');
    input2 = document.getElementById('xsbResetPw2');
    msgEl = document.getElementById('xsbResetMsg');
    submitEl = document.getElementById('xsbResetSubmit');
    doneBtn = document.getElementById('xsbResetGo');
    errTextEl = document.getElementById('xsbResetErrText');
    errBtn = document.getElementById('xsbResetErrBtn');

    document.getElementById('xsbResetClose').addEventListener('click', close);
    mask.addEventListener('click', function (ev) { if (ev.target === mask) close(); });
    submitEl.addEventListener('click', submit);
    doneBtn.addEventListener('click', close);
    errBtn.addEventListener('click', close);
    input2.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } });
    document.addEventListener('keydown', function (ev) {
      if (!mask) return;
      if (ev.key === 'Escape') { ev.preventDefault(); close(); return; }
      if (ev.key === 'Tab') {
        var list = focusables();
        if (!list.length) return;
        var first = list[0], last = list[list.length - 1];
        if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
        else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
      }
    });

    prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (mode === 'error') showLinkError();
    else if (input1) setTimeout(function () { if (input1) input1.focus(); }, 0);
  }

  function init() {
    if (document.getElementById('xsbResetMask')) return;
    build();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
