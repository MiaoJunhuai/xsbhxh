/* ===== 全站导航（G1）：唯一一份结构和行为 =====
 *
 * 页面里只留挂载点 + 引入本文件和 site-nav.css，不许再复制导航的 HTML/CSS/JS：
 *   <div id="site-nav" data-page="tools"></div>
 *   <script src="../assets/site-nav.js"></script>
 *
 * data-page：home / apply / tools / rules / account（决定哪一项高亮；首页按滚动自动高亮）
 * data-theme：可选，目前只有贡品页用 tribute（只换配色，见 site-nav.css）
 *
 * 本文件负责：导航结构、导航项、当前页高亮、右上角登录态、手机端滚动隐藏（仅子页）、选中胶囊滑动。
 * 登录态判断仍然只在 assets/auth-state.js（XSB_AUTH），这里只负责画。
 */
(function () {
  'use strict';

  var mount = document.getElementById('site-nav');
  if (!mount) return;

  var page = mount.getAttribute('data-page') || '';
  var theme = mount.getAttribute('data-theme') || '';
  var home = page === 'home';

  // 站点根：从本脚本自己的地址推出来（.../assets/site-nav.js -> .../）
  var script = document.currentScript;
  var root = '';
  try {
    if (script && script.src) {
      root = script.src.replace(/assets\/site-nav\.js(?:[?#].*)?$/, '');
    }
  } catch (e) {}

  // 本地测试区（127.0.0.1 / localhost / file://）只有结账工具这一页，
  // 导航链接沿用原来的做法指到线上站，免得点一下 404；图片仍从本地 assets/ 取。
  var local = location.protocol === 'file:' ||
    /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  var assetBase = root || './';
  // 线上主域名（2026-12-13 绑定）。本地打开时导航指向它，别再用旧的 github.io。
  var linkBase = local ? 'https://xinshoubaohu.cn/' : (root || './');

  var ICONS = {
    apply: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>',
    tools: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
    rules: '<path d="M9 3 3 5v16l6-2 6 2 6-2V3l-6 2-6-2Z"/><path d="M9 3v16"/><path d="M15 5v16"/>',
    about: '<circle cx="12" cy="12" r="9"/><path d="M12 16.5v-4.5"/><path d="M12 8h.01"/>',
    account: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    code: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    // 夜间模式切换按钮：浅色时显示月亮（点它进夜间），夜间时显示太阳（点它回浅色）
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="M4.93 4.93l1.41 1.41"/><path d="M17.66 17.66l1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="M6.34 17.66l-1.41 1.41"/><path d="M19.07 4.93l-1.41 1.41"/>'
  };

  // 主题脚本在每页 <head> 里同步加载（theme.js）；这里只按当前主题画按钮
  var themeApi = window.XSB_THEME || null;
  var initialTheme = themeApi ? themeApi.resolved()
    : (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  var themeLabel = initialTheme === 'dark' ? '切换到浅色模式' : '切换到夜间模式';

  // 加 / 删 / 改导航项只改这里，所有页面一起生效
  var ITEMS = [
    { key: 'apply', hash: '#apply', label: '申请入会', icon: ICONS.apply },
    { key: 'tools', hash: '#tools', label: '工具', icon: ICONS.tools },
    { key: 'rules', hash: '#rules', label: '远征规则', icon: ICONS.rules },
    { key: 'about', hash: '#about', label: '关于我们', icon: ICONS.about }
  ];

  function svg(paths) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  }

  function itemHtml(it) {
    var active = !home && it.key === page;
    return '<a href="' + (home ? it.hash : linkBase + 'index.html' + it.hash) + '"' +
      (active ? ' class="is-active"' : '') + '>' +
      '<span class="xsb-ico" aria-hidden="true">' + svg(it.icon) + '</span>' +
      '<span class="xsb-txt">' + it.label + '</span></a>';
  }

  var navHtml =
    '<header class="xsb-nav' + (theme ? ' nav-theme-' + theme : '') + '" id="xsbNav">' +
      '<div class="xsb-nav-inner">' +
        '<a class="xsb-brand" href="' + (home ? '#top' : linkBase + 'index.html') + '" aria-label="返回官网首页">' +
          '<span class="xsb-badge" aria-hidden="true"><img src="' + assetBase + 'assets/family-icon.png" alt="" width="60" height="60" /></span>' +
          '<span class="xsb-word">新手保护联盟</span>' +
        '</a>' +
        '<nav class="xsb-links" aria-label="官网导航">' +
          '<span class="nav-pill" aria-hidden="true"></span>' +
          ITEMS.map(itemHtml).join('') +
        '</nav>' +
        '<div class="xsb-auth-wrap">' +
          '<button type="button" class="xsb-theme" id="xsbThemeBtn" aria-label="' + themeLabel + '" title="' + themeLabel + '" aria-pressed="' + (initialTheme === 'dark' ? 'true' : 'false') + '">' +
            svg(initialTheme === 'dark' ? ICONS.sun : ICONS.moon) +
          '</button>' +
          '<button type="button" class="xsb-auth" id="xsbAuthBtn" aria-label="账号" aria-expanded="false">' +
            '<span class="xsb-auth-ico" aria-hidden="true">' + svg(ICONS.account) + '</span>' +
            '<span class="xsb-auth-txt">登录</span>' +
            '<span class="xsb-auth-dot" id="xsbAuthDot" hidden></span>' +
          '</button>' +
          '<div class="xsb-auth-pop" id="xsbAuthPop" hidden>' +
            '<div class="xsb-pop-brand">' +
              '<span class="xsb-pop-logo"><img src="' + assetBase + 'assets/family-icon.png" alt="" width="34" height="34"></span>' +
              '<div class="xsb-pop-titles"><b>新手保护联盟</b><span>登录后可使用更多功能</span></div>' +
              '<button type="button" class="xsb-pop-x" data-x="auth" aria-label="关闭">✕</button>' +
            '</div>' +
            '<div class="xsb-auth-form" id="xsbNavForm">' +
              '<div class="xsb-auth-tabs">' +
                '<button type="button" data-amode="login" class="is-on">登录</button>' +
                '<button type="button" data-amode="signup">注册</button>' +
              '</div>' +
              '<label class="xsb-field">' +
                '<span class="xsb-field-ico">' + svg(ICONS.mail) + '</span>' +
                '<input id="xsbNavEmail" class="xsb-input" type="text" name="xsb-nav-account" placeholder="邮箱" autocomplete="new-password" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-form-type="other">' +
              '</label>' +
              '<div class="xsb-code-row" id="xsbCodeRow" hidden>' +
                '<label class="xsb-field">' +
                  '<span class="xsb-field-ico">' + svg(ICONS.code) + '</span>' +
                  '<input id="xsbNavCode" class="xsb-input" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="邮箱验证码" aria-label="邮箱验证码" autocapitalize="off" autocorrect="off" spellcheck="false">' +
                '</label>' +
                '<button type="button" class="xsb-code-btn" id="xsbNavSendCode">发送验证码</button>' +
              '</div>' +
              '<label class="xsb-field" id="xsbNickField" hidden>' +
                '<span class="xsb-field-ico">' + svg(ICONS.account) + '</span>' +
                '<input id="xsbNavNick" class="xsb-input" type="text" placeholder="昵称（全站通用，1~12 个字）" maxlength="12" autocomplete="off" spellcheck="false">' +
              '</label>' +
              '<label class="xsb-field">' +
                '<span class="xsb-field-ico">' + svg(ICONS.lock) + '</span>' +
                '<input id="xsbNavPass" class="xsb-input" type="password" name="xsb-nav-secret" placeholder="密码" autocomplete="new-password" data-lpignore="true" data-form-type="other">' +
                '<button type="button" class="xsb-eye" id="xsbEye" aria-label="显示密码" title="显示密码">' + svg(ICONS.eye) + '</button>' +
              '</label>' +
              '<p class="xsb-auth-hint" id="xsbPwHint" hidden>密码至少 10 位，含大写字母、数字和符号</p>' +
              '<div class="xsb-auth-msg" id="xsbNavMsg"></div>' +
              '<button type="button" class="xsb-auth-submit" id="xsbNavSubmit">登录</button>' +
              '<p class="xsb-auth-foot">' +
                '<span id="xsbNavSignupFoot" hidden>注册会往邮箱发验证码</span>' +
                '<a class="xsb-foot-link" id="xsbNavForgot" href="' + linkBase + 'account/index.html?forgot=1">忘记密码？</a>' +
              '</p>' +
            '</div>' +
            '<div class="xsb-user-view" id="xsbNavUser" hidden>' +
              '<div class="xsb-user-card">' +
                '<span class="xsb-avatar" id="xsbAvatar">—</span>' +
                '<div class="xsb-user-info"><b id="xsbNavName">—</b><span id="xsbNavMail"></span></div>' +
              '</div>' +
              '<button type="button" class="xsb-notice-entry" id="xsbNoticeEntry">' +
                '<span class="xsb-notice-ico" aria-hidden="true">' + svg(ICONS.mail) + '</span>' +
                '<span>信息</span>' +
                '<i class="xsb-dot" id="xsbNoticeDot" hidden></i>' +
              '</button>' +
              '<a class="xsb-pop-link" href="' + linkBase + 'account/index.html">账号设置</a>' +
              '<button type="button" class="xsb-pop-link danger" id="xsbSignOut">退出登录</button>' +
            '</div>' +
          '</div>' +
          '<div class="xsb-notice-pop" id="xsbNoticePop" hidden>' +
            '<div class="xsb-pop-head"><b>信息</b>' +
              '<button type="button" class="xsb-pop-x" data-x="notice" aria-label="关闭">✕</button></div>' +
            '<div class="xsb-notice-list" id="xsbNoticeList"><div class="xsb-empty">加载中…</div></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</header>';

  // 用挂载点自己的 outerHTML 换掉：脚本在挂载点后面同步执行，后面解析的内容不会受影响
  mount.outerHTML = navHtml;
  document.documentElement.classList.add('has-site-nav');

  var navEl = document.getElementById('xsbNav');
  var linksEl = navEl.querySelector('.xsb-links');
  var navLinks = Array.prototype.slice.call(linksEl.querySelectorAll('a'));

  /* ===== 夜间模式切换按钮（登录图标左侧；一直显示，手机也一样） ===== */
  (function initThemeToggle() {
    var btn = navEl.querySelector('#xsbThemeBtn');
    if (!btn) return;
    var T = window.XSB_THEME;
    if (!T) { btn.hidden = true; return; }
    function paintThemeToggle() {
      var dark = T.resolved() === 'dark';
      btn.innerHTML = svg(dark ? ICONS.sun : ICONS.moon);
      var label = dark ? '切换到浅色模式' : '切换到夜间模式';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    }
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      T.toggle();
    });
    if (typeof T.onChange === 'function') T.onChange(paintThemeToggle);
    paintThemeToggle();
  })();

  /* ===== 右上角：登录浮窗 + 站内信息（全站唯一一份） ===== */
  var authBound = false;

  function initAuth() {
    var A = window.XSB_AUTH;
    if (!A || authBound) return !!A;
    authBound = true;

    var btn = navEl.querySelector('#xsbAuthBtn');
    var txt = navEl.querySelector('.xsb-auth-txt');
    var pop = navEl.querySelector('#xsbAuthPop');
    var noticePop = navEl.querySelector('#xsbNoticePop');
    var authDot = navEl.querySelector('#xsbAuthDot');
    var noticeDot = navEl.querySelector('#xsbNoticeDot');
    var form = navEl.querySelector('#xsbNavForm');
    var userView = navEl.querySelector('#xsbNavUser');
    var nameEl = navEl.querySelector('#xsbNavName');
    var mailEl = navEl.querySelector('#xsbNavMail');
    var msgEl = navEl.querySelector('#xsbNavMsg');
    var nickEl = navEl.querySelector('#xsbNavNick');
    var emailEl = navEl.querySelector('#xsbNavEmail');
    var codeRowEl = navEl.querySelector('#xsbCodeRow');
    var codeEl = navEl.querySelector('#xsbNavCode');
    var sendCodeEl = navEl.querySelector('#xsbNavSendCode');
    var passEl = navEl.querySelector('#xsbNavPass');
    var submitEl = navEl.querySelector('#xsbNavSubmit');
    var pwHintEl = navEl.querySelector('#xsbPwHint');
    var forgotLink = navEl.querySelector('#xsbNavForgot');
    var signupFoot = navEl.querySelector('#xsbNavSignupFoot');
    var noticeList = navEl.querySelector('#xsbNoticeList');
    var noticeRows = [];
    var unread = 0;
    var mode = 'login';
    var lastUnreadAt = 0;
    var authBusy = false;

    var signupFlow = (window.XSB_SIGNUP && typeof window.XSB_SIGNUP.create === 'function') ? window.XSB_SIGNUP.create({
      emailEl: emailEl, passwordEl: passEl, nicknameEl: nickEl,
      codeRowEl: codeRowEl, codeEl: codeEl, sendBtnEl: sendCodeEl, submitBtnEl: submitEl,
      notify: function (text, kind) {
        if (!msgEl) return;
        msgEl.textContent = text || '';
        msgEl.className = 'xsb-auth-msg' + (kind === 'ok' ? ' is-ok' : kind === 'err' ? ' is-err' : '');
      },
      submitLabel: function () { return mode === 'signup' ? '注册' : '登录'; },
      onDone: function () {
        closePops();
        loadUnread(true);
        loadNickname();
      }
    }) : null;

    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }

    function fmtTime(iso) {
      var d = new Date(iso);
      if (isNaN(d)) return '';
      function p(n) { return (n < 10 ? '0' : '') + n; }
      return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    }

    function setDots(n) {
      unread = Math.max(0, parseInt(n, 10) || 0);
      [authDot, noticeDot].forEach(function (d) {
        if (!d) return;
        d.hidden = unread <= 0;
        d.textContent = unread > 9 ? '9+' : String(unread);
      });
    }

    function closePops() {
      if (pop) pop.hidden = true;
      if (noticePop) noticePop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    function togglePop(el) {
      var show = !!(el && el.hidden);
      closePops();
      if (show) {
        el.hidden = false;
        if (btn) btn.setAttribute('aria-expanded', 'true');
      }
    }

    function api(path, body) {
      return fetch(A.LB_URL + path, {
        method: 'POST',
        headers: { 'apikey': A.LB_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      }).then(function (res) {
        return res.json().catch(function () { return null; }).then(function (d) {
          if (!res.ok) {
            var m = (d && (d.error_description || d.msg || d.message)) || ('请求失败（' + res.status + '）');
            throw new Error(m);
          }
          return d;
        });
      });
    }

    function rpc(name, body) {
      return fetch(A.LB_URL + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: {
          'apikey': A.LB_KEY,
          'Authorization': 'Bearer ' + A.token(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body || {})
      }).then(function (res) {
        return res.json().catch(function () { return null; }).then(function (d) {
          if (!res.ok) throw new Error((d && d.message) || ('请求失败（' + res.status + '）'));
          return d;
        });
      });
    }

    function playerId() {
      var K = 'xsbhxh_player_id_v1';
      var v = '';
      try { v = localStorage.getItem(K) || ''; } catch (e) {}
      if (/^[0-9a-f-]{36}$/i.test(v)) return v;
      var id = '';
      try {
        if (window.crypto && crypto.randomUUID) id = crypto.randomUUID();
      } catch (e) {}
      if (!id) {
        id = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
          var r = Math.random() * 16 | 0;
          return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        });
      }
      try { localStorage.setItem(K, id); } catch (e) {}
      return id;
    }

    function pwOk(p) {
      return String(p || '').length >= 10 && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
    }

    function setMode(m) {
      mode = m === 'signup' ? 'signup' : 'login';
      Array.prototype.forEach.call(navEl.querySelectorAll('.xsb-auth-tabs [data-amode]'), function (b) {
        b.classList.toggle('is-on', b.getAttribute('data-amode') === mode);
      });
      if (nickEl) {
        var nickField = navEl.querySelector('#xsbNickField');
        if (nickField) nickField.hidden = mode !== 'signup';
      }
      if (pwHintEl) pwHintEl.hidden = mode !== 'signup';
      if (forgotLink) forgotLink.hidden = mode !== 'login';
      if (signupFoot) signupFoot.hidden = mode !== 'signup';
      if (submitEl) submitEl.textContent = mode === 'signup' ? '注册' : '登录';
      if (msgEl) { msgEl.textContent = ''; msgEl.className = 'xsb-auth-msg'; }
      if (signupFlow) signupFlow.setSignup(mode === 'signup');
    }

    function showMsg(m) {
      if (!msgEl) return;
      msgEl.textContent = m;
      msgEl.className = 'xsb-auth-msg is-err';
    }

    function paintAvatar(name) {
      var av = navEl.querySelector('#xsbAvatar');
      if (!av) return;
      var s = String(name || '').trim();
      av.textContent = s ? s.slice(0, 1).toUpperCase() : '—';
    }

    function loadNickname() {
      rpc('my_profile', {}).then(function (rows) {
        var r = Array.isArray(rows) ? rows[0] : rows;
        if (r && r.nickname) {
          if (nameEl) nameEl.textContent = r.nickname;
          paintAvatar(r.nickname);
        }
      }).catch(function () {});
    }

    function loadUnread(force) {
      if (A.state() !== 'on') { setDots(0); return Promise.resolve(0); }
      var now = Date.now();
      if (!force && now - lastUnreadAt < 60000) return Promise.resolve(unread);
      lastUnreadAt = now;
      return rpc('notify_unread_count', {}).then(function (d) {
        var n = (d && d.unread) || 0;
        setDots(n);
        return n;
      }).catch(function () { return unread; });
    }

    function paint() {
      var on = A.state() === 'on';
      if (txt) txt.textContent = on ? '已登录' : '登录';
      if (btn) btn.classList.toggle('is-on', on);
      if (form) form.hidden = on;
      if (userView) userView.hidden = !on;
      if (on) {
        if (mailEl) mailEl.textContent = A.email();
        if (nameEl) nameEl.textContent = '—';
        paintAvatar(A.email());
        loadNickname();
        loadUnread(true);
      } else {
        setDots(0);
      }
    }

    async function finishLogin(data, isSignup, nick) {
      A.save(data);
      if (isSignup) {
        try { await rpc('create_profile', { p_nick: nick, p_player: playerId() }); } catch (e) {}
      }
      paint();
      closePops();
      loadUnread(true);
      loadNickname();
    }

    async function submit() {
      if (!submitEl || authBusy) return;
      if (mode === 'signup') {
        if (signupFlow) return signupFlow.submit();
        return showMsg('注册模块还没加载出来，刷新页面再试');
      }
      var email = (emailEl.value || '').trim();
      var pass = passEl.value || '';

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showMsg('邮箱格式不对');
      if (!pass) return showMsg('请输入密码');

      authBusy = true;
      submitEl.disabled = true;
      submitEl.textContent = '处理中…';
      try {
        var data = await A.signInWithPassword(email, pass);
        if (!data || !data.access_token) throw new Error('登录没拿到登录状态，请稍后重试');
        await finishLogin(data, false, '');
      } catch (e) {
        var kind = A.errorKind ? A.errorKind(e) : '';
        var m = A.errorText ? A.errorText(e) : (e.message || '操作失败');
        if (kind === 'email_not_confirmed' && window.XSB_EMAIL_VERIFY && typeof window.XSB_EMAIL_VERIFY.open === 'function') {
          showMsg(m);
          window.XSB_EMAIL_VERIFY.open({
            email: email,
            sent: false,
            submitText: '验证并登录',
            onVerified: function () {
              closePops();
              loadUnread(true);
              loadNickname();
            }
          });
        } else {
          showMsg(m);
        }
      } finally {
        authBusy = false;
        submitEl.disabled = false;
        submitEl.textContent = '登录';
      }
    }

    function openNotice(row) {
      if (!row) return;
      closePops();
      if (window.BillApp && typeof window.BillApp.openNotice === 'function') {
        window.BillApp.openNotice(row);
      } else {
        var base = linkBase + 'tools/leader-dividend.html';
        location.href = base + '?notice=' + encodeURIComponent(row.id);
      }
    }

    function loadNotices() {
      if (A.state() !== 'on') return;
      if (noticeList) noticeList.innerHTML = '<div class="xsb-empty">加载中…</div>';
      rpc('notify_list', {}).then(function (d) {
        noticeRows = (d && d.rows) || [];
        setDots((d && d.unread) || 0);
        if (!noticeList) return;
        if (!noticeRows.length) {
          noticeList.innerHTML = '<div class="xsb-empty">还没有信息</div>';
          return;
        }
        noticeList.innerHTML = noticeRows.map(function (r) {
          return '<button type="button" class="xsb-notice-row' + (r.read_at ? '' : ' is-unread') +
            '" data-nid="' + esc(r.id) + '">' +
            '<span class="xsb-notice-title">' + esc(r.title || '信息') + '</span>' +
            '<span class="xsb-notice-time">' + esc(fmtTime(r.created_at)) + '</span>' +
            '<span class="xsb-notice-body">' + esc(r.body || '') + '</span>' +
            '</button>';
        }).join('');
        Array.prototype.forEach.call(noticeList.querySelectorAll('[data-nid]'), function (b) {
          b.addEventListener('click', function () {
            var id = b.getAttribute('data-nid');
            var row = null;
            noticeRows.forEach(function (r) { if (String(r.id) === String(id)) row = r; });
            if (!row) return;
            rpc('notify_mark_read', { p_ids: [row.id] }).then(function () {
              loadUnread(true);
            }, function () {
              loadUnread(true);
            });
            row.read_at = row.read_at || new Date().toISOString();
            openNotice(row);
          });
        });
      }).catch(function () {
        if (noticeList) noticeList.innerHTML = '<div class="xsb-empty">读不到信息，稍后再试</div>';
      });
    }

    // 绑定
    if (btn) btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      togglePop(pop);
    });
    Array.prototype.forEach.call(navEl.querySelectorAll('.xsb-pop-x'), function (x) {
      x.addEventListener('click', function (ev) { ev.stopPropagation(); closePops(); });
    });
    Array.prototype.forEach.call(navEl.querySelectorAll('.xsb-auth-tabs [data-amode]'), function (b) {
      b.addEventListener('click', function () { setMode(b.getAttribute('data-amode')); });
    });
    if (submitEl) submitEl.addEventListener('click', submit);
    var eyeBtn = navEl.querySelector('#xsbEye');
    if (eyeBtn) eyeBtn.addEventListener('click', function () {
      var show = passEl.type === 'password';
      passEl.type = show ? 'text' : 'password';
      eyeBtn.classList.toggle('is-on', show);
      eyeBtn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
    });
    [emailEl, passEl, nickEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
      });
    });
    var noticeEntry = navEl.querySelector('#xsbNoticeEntry');
    if (noticeEntry) noticeEntry.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (pop) pop.hidden = true;
      if (noticePop) noticePop.hidden = false;
      loadNotices();
    });
    var signOut = navEl.querySelector('#xsbSignOut');
    if (signOut) signOut.addEventListener('click', function () {
      A.clear();
      paint();
      closePops();
    });

    document.addEventListener('click', function (ev) {
      if ((!pop || pop.hidden) && (!noticePop || noticePop.hidden)) return;
      var wrap = navEl.querySelector('.xsb-auth-wrap');
      if (wrap && wrap.contains(ev.target)) return;
      closePops();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closePops();
    });

    // 每 60 秒刷新一次未读（只在登录且页面可见时）
    setInterval(function () {
      if (!document.hidden && A.state() === 'on') loadUnread(true);
    }, 60000);

    paint();
    A.onChange(function () { paint(); });

    // 令牌过期时先试一次静默续期，成功了 onChange 会自动点亮
    if (A.state() === 'expired') {
      A.refresh().then(function () {}, function () {});
    }
    return true;
  }

  /* ===== 注册表单里的邮箱验证码（全站共用） =====
   * 注册不再弹「验证码窗口」：验证码填在邮箱下面，先点「发送验证码」。
   * Supabase 的 signup 必须带密码，所以发送时先用 auth-state 里的临时随机密码
   * 建未验证账号并发码；最后点「注册」时验证码通过，再设用户密码、建昵称资料。
   * 只有「发送验证码 / 重新发送」会过人机验证；最终注册不会再发信。 */
  window.XSB_SIGNUP = (function () {
    var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function create(opts) {
      opts = opts || {};
      var A = window.XSB_AUTH || null;
      var emailEl = opts.emailEl || null;
      var passwordEl = opts.passwordEl || null;
      var nicknameEl = opts.nicknameEl || null;
      var codeRowEl = opts.codeRowEl || null;
      var codeEl = opts.codeEl || null;
      var sendBtnEl = opts.sendBtnEl || null;
      var submitBtnEl = opts.submitBtnEl || null;
      var notify = (typeof opts.notify === 'function') ? opts.notify : function () {};
      var onDone = (typeof opts.onDone === 'function') ? opts.onDone : function () {};
      var submitLabel = (typeof opts.submitLabel === 'function') ? opts.submitLabel : function () { return '注册'; };

      var active = false;
      var seq = 0;
      var timer = null;
      var cooldown = 0;
      var state = fresh();

      function fresh() {
        return {
          email: '',
          requested: false,
          codeSent: false,
          noCode: false,
          session: null,
          verified: false,
          finish: null,
          busy: false,
          sendBusy: false
        };
      }
      function read(kind) {
        if (kind === 'email') return emailEl ? String(emailEl.value || '').trim() : '';
        if (kind === 'password') return passwordEl ? String(passwordEl.value || '') : '';
        if (kind === 'nick') return nicknameEl ? String(nicknameEl.value || '').trim() : '';
        if (kind === 'code') return codeEl ? String(codeEl.value || '').replace(/\s+/g, '') : '';
        return '';
      }
      function focus(el) {
        if (!el || typeof el.focus !== 'function') return;
        try { el.focus(); } catch (e) {}
      }
      function errorText(e) {
        if (A && typeof A.errorText === 'function') {
          var t = A.errorText(e);
          if (t) return t;
        }
        return (e && e.message) || '操作失败';
      }
      function stopTimer() {
        if (timer) { clearInterval(timer); timer = null; }
      }
      function paintSend() {
        if (!sendBtnEl) return;
        if (state.sendBusy) {
          sendBtnEl.disabled = true;
          sendBtnEl.textContent = '发送中…';
          return;
        }
        if (state.session) {
          sendBtnEl.disabled = true;
          sendBtnEl.textContent = state.noCode ? '无需验证码' : '已验证';
          return;
        }
        if (cooldown > 0) {
          sendBtnEl.disabled = true;
          sendBtnEl.textContent = '重新发送（' + cooldown + 's）';
          return;
        }
        sendBtnEl.disabled = false;
        sendBtnEl.textContent = state.requested ? '重新发送验证码' : '发送验证码';
      }
      function startCountdown(sec, token) {
        stopTimer();
        cooldown = sec;
        paintSend();
        timer = setInterval(function () {
          if (seq !== token) return;
          cooldown--;
          if (cooldown <= 0) {
            cooldown = 0;
            stopTimer();
            paintSend();
          } else {
            paintSend();
          }
        }, 1000);
      }
      function reset() {
        seq++;
        stopTimer();
        cooldown = 0;
        state = fresh();
        if (codeRowEl) codeRowEl.hidden = !active;
        if (codeEl) {
          codeEl.value = '';
          codeEl.disabled = false;
        }
        if (submitBtnEl) {
          submitBtnEl.disabled = false;
          submitBtnEl.textContent = submitLabel();
        }
        paintSend();
        notify('', '');
      }
      function setSignup(on) {
        on = !!on;
        if (codeRowEl) codeRowEl.hidden = !on;
        if (on === active) return;
        active = on;
        reset();
      }
      function finishSuccess(session) {
        stopTimer();
        cooldown = 0;
        seq++;
        state = fresh();
        if (codeEl) { codeEl.value = ''; codeEl.disabled = false; }
        if (submitBtnEl) {
          submitBtnEl.disabled = false;
          submitBtnEl.textContent = submitLabel();
        }
        paintSend();
        notify('', '');
        try { onDone(session); } catch (e) {
          try { console.warn('[注册] 完成后的页面刷新出错', e); } catch (x) {}
        }
      }

      async function send() {
        if (!active || !A || state.busy) return;
        var email = read('email');
        if (!EMAIL_RE.test(email)) {
          notify('邮箱格式不对', 'err');
          focus(emailEl);
          return;
        }
        if (state.email && state.email !== email) reset();
        var tokenSeq = seq;
        var first = !(state.email === email && state.requested);
        state.busy = true;
        state.sendBusy = true;
        if (submitBtnEl) submitBtnEl.disabled = true;
        notify('', '');
        paintSend();
        try {
          var data = first ? await A.signupStart(email) : await A.emailResend(email);
          if (seq !== tokenSeq) return;
          state.email = email;
          state.requested = true;
          if (first && data && data.access_token) {
            // Confirm email 被关掉时 signup 会直接给登录态；这种情况不用验证码。
            state.session = data;
            state.noCode = true;
            state.codeSent = false;
            if (codeEl) { codeEl.disabled = true; codeEl.value = ''; }
            state.busy = false;
            state.sendBusy = false;
            if (submitBtnEl) submitBtnEl.disabled = false;
            paintSend();
            notify('当前无需验证码，直接注册即可', 'ok');
            return;
          }
          state.codeSent = true;
          if (codeEl) codeEl.disabled = false;
          state.busy = false;
          state.sendBusy = false;
          if (submitBtnEl) submitBtnEl.disabled = false;
          startCountdown(60, tokenSeq);
          notify(first ? '验证码已发送，请查收邮箱' : '验证码已重新发送', 'ok');
          focus(codeEl);
        } catch (e) {
          if (seq !== tokenSeq) return;
          state.busy = false;
          state.sendBusy = false;
          if (submitBtnEl) submitBtnEl.disabled = false;
          paintSend();
          notify(errorText(e), 'err');
        } finally {
          if (seq === tokenSeq && state.busy) {
            state.busy = false;
            state.sendBusy = false;
            if (submitBtnEl) submitBtnEl.disabled = false;
            paintSend();
          }
        }
      }

      async function submit() {
        if (!active || !A || state.busy) return;
        var email = read('email');
        var password = read('password');
        var nickname = read('nick');

        if (!EMAIL_RE.test(email)) {
          notify('邮箱格式不对', 'err');
          focus(emailEl);
          return;
        }
        if (!nickname) {
          notify('请填一个昵称，全站都会显示这个名字', 'err');
          focus(nicknameEl);
          return;
        }
        if (Array.from(nickname).length > 12) {
          notify('昵称最多 12 个字', 'err');
          focus(nicknameEl);
          return;
        }
        if (!A.passwordOk(password)) {
          notify('密码要至少 10 位，并且同时包含大写字母、数字和符号', 'err');
          focus(passwordEl);
          return;
        }
        if (state.email && state.email !== email) reset();
        if (!state.session) {
          if (!state.requested || !state.codeSent || state.email !== email) {
            notify('请先点「发送验证码」获取邮箱验证码', 'err');
            focus(sendBtnEl || emailEl);
            return;
          }
          var code = read('code');
          if (!/^\d{4,10}$/.test(code)) {
            notify('请输入邮件里的数字验证码', 'err');
            focus(codeEl);
            return;
          }
        }

        notify('', '');
        var tokenSeq = seq;
        state.busy = true;
        if (submitBtnEl) {
          submitBtnEl.disabled = true;
          submitBtnEl.textContent = '处理中…';
        }
        if (sendBtnEl) sendBtnEl.disabled = true;
        try {
          if (!state.session) {
            var data = await A.emailVerify(email, code);
            if (seq !== tokenSeq) return;
            if (!data || !data.access_token) throw new Error('验证成功但没拿到登录状态，请刷新后再试');
            state.session = data;
            state.verified = true;
            if (codeEl) codeEl.disabled = true;
            paintSend();
          }
          if (!state.finish) state.finish = {};
          var session = await A.signupFinish(state.session, password, nickname, state.finish);
          if (seq !== tokenSeq) return;
          finishSuccess(session);
        } catch (e) {
          if (seq !== tokenSeq) return;
          state.busy = false;
          if (submitBtnEl) {
            submitBtnEl.disabled = false;
            submitBtnEl.textContent = submitLabel();
          }
          paintSend();
          notify(errorText(e), 'err');
          if (e && e.signupStep === 'profile') focus(nicknameEl);
          else if (e && e.signupStep === 'password') focus(passwordEl);
          else if (A.errorKind && /^(invalid_otp|otp_expired)$/.test(A.errorKind(e) || '')) focus(codeEl);
        }
      }

      if (sendBtnEl) {
        sendBtnEl.addEventListener('click', function (ev) {
          ev.preventDefault();
          send();
        });
      }
      if (codeEl) {
        codeEl.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            submit();
          }
        });
      }
      if (emailEl) {
        emailEl.addEventListener('input', function () {
          if (state.email && read('email') !== state.email) reset();
        });
      }
      if (codeRowEl) codeRowEl.hidden = true;
      paintSend();

      return {
        setSignup: setSignup,
        reset: reset,
        sendCode: send,
        submit: submit
      };
    }

    return { create: create };
  })();

  if (!initAuth()) {
    // 页面把 auth-state.js 放在底部时，等它加载完再补画一次
    window.addEventListener('load', function () { initAuth(); });
  }

  /* ===== 邮箱验证码窗口（全站共用） =====
   * 2026-12-15 起注册表单已经内嵌验证码和倒计时，这里只处理登录时遇到「邮箱还没验证」的情况：
   * 登录返回 email_not_confirmed 时打开，sent:false，让用户点「重新发送验证码」，验证通过后改名并登录。
   * 验证通过 → 用临时令牌 create_profile → A.save(session) → 关窗 → 页面回调 onVerified。
   */
  (function () {
    var mask = null, card = null, codeWrap = null, codeEl = null, nickWrap = null,
        nickEl = null, subEl = null, msgEl = null, submitEl = null, resendEl = null,
        cancelEl = null, hintEl = null, xEl = null;
    var opened = false, busy = false, verified = null, email = '', opts = null,
        timer = null, cooldown = 0, prevOverflow = '', prevFocus = null;

    function A() { return window.XSB_AUTH || null; }

    function setMsg(text, cls) {
      if (!msgEl) return;
      msgEl.textContent = text || '';
      msgEl.className = 'xsb-verify-msg' + (cls ? ' ' + cls : '');
    }

    function stopCooldown() {
      if (timer) { clearInterval(timer); timer = null; }
      cooldown = 0;
    }

    function paintResend() {
      if (!resendEl) return;
      if (cooldown > 0) {
        resendEl.disabled = true;
        resendEl.textContent = '重新发送（' + cooldown + 's）';
      } else {
        resendEl.disabled = false;
        resendEl.textContent = '重新发送验证码';
      }
    }

    function startCooldown(sec) {
      stopCooldown();
      cooldown = sec;
      paintResend();
      timer = setInterval(function () {
        cooldown--;
        if (cooldown <= 0) { stopCooldown(); paintResend(); }
        else paintResend();
      }, 1000);
    }

    function close() {
      if (!opened) return;
      opened = false;
      stopCooldown();
      if (mask) mask.hidden = true;
      document.body.style.overflow = prevOverflow;
      verified = null;
      opts = null;
      email = '';
      if (codeEl) { codeEl.value = ''; codeEl.disabled = false; }
      if (nickEl) { nickEl.value = ''; nickEl.disabled = false; }
      if (msgEl) { msgEl.textContent = ''; msgEl.className = 'xsb-verify-msg'; }
      if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.offsetParent !== null) {
        try { prevFocus.focus(); } catch (e) {}
      }
      prevFocus = null;
    }

    function showNickStep(nick) {
      if (codeWrap) codeWrap.hidden = true;
      if (nickWrap) nickWrap.hidden = false;
      if (resendEl) resendEl.hidden = true;
      if (hintEl) hintEl.hidden = true;
      if (codeEl) codeEl.disabled = true;
      if (nickEl) { nickEl.disabled = false; nickEl.value = nick || ''; }
      if (submitEl) { submitEl.disabled = false; submitEl.textContent = '保存昵称并完成'; }
      if (subEl) subEl.textContent = '邮箱已验证，最后填一下昵称';
      setTimeout(function () { if (nickEl) nickEl.focus(); }, 0);
    }

    function build() {
      mask = document.createElement('div');
      mask.className = 'xsb-verify-mask';
      mask.hidden = true;
      mask.innerHTML =
        '<div class="xsb-verify-card" role="dialog" aria-modal="true" aria-labelledby="xsbVerifyTitle">' +
          '<button type="button" class="xsb-verify-x" id="xsbVerifyClose" aria-label="关闭" title="关闭">' +
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
          '</button>' +
          '<h2 class="xsb-verify-title" id="xsbVerifyTitle">验证邮箱</h2>' +
          '<p class="xsb-verify-sub" id="xsbVerifySub"></p>' +
          '<div id="xsbVerifyCodeWrap">' +
            '<label class="xsb-verify-label" for="xsbVerifyCode">邮箱验证码</label>' +
            '<input class="xsb-verify-input" id="xsbVerifyCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="输入邮件里的数字验证码" autocapitalize="off" autocorrect="off" spellcheck="false">' +
          '</div>' +
          '<div id="xsbVerifyNickWrap" hidden>' +
            '<label class="xsb-verify-label" for="xsbVerifyNick">昵称</label>' +
            '<input class="xsb-verify-input" id="xsbVerifyNick" type="text" maxlength="12" placeholder="昵称（1~12 个字）" autocomplete="nickname" spellcheck="false">' +
          '</div>' +
          '<p class="xsb-verify-msg" id="xsbVerifyMsg" role="alert" aria-live="polite"></p>' +
          '<button type="button" class="xsb-verify-btn" id="xsbVerifySubmit">完成注册</button>' +
          '<div class="xsb-verify-links">' +
            '<button type="button" class="xsb-verify-link" id="xsbVerifyResend">重新发送验证码</button>' +
            '<button type="button" class="xsb-verify-link" id="xsbVerifyCancel">取消</button>' +
          '</div>' +
          '<p class="xsb-verify-hint" id="xsbVerifyHint">没收到？点「重新发送验证码」；如果这个邮箱已经注册过，直接去登录。</p>' +
        '</div>';
      document.body.appendChild(mask);
      card = mask.querySelector('.xsb-verify-card');
      codeWrap = mask.querySelector('#xsbVerifyCodeWrap');
      codeEl = mask.querySelector('#xsbVerifyCode');
      nickWrap = mask.querySelector('#xsbVerifyNickWrap');
      nickEl = mask.querySelector('#xsbVerifyNick');
      subEl = mask.querySelector('#xsbVerifySub');
      msgEl = mask.querySelector('#xsbVerifyMsg');
      submitEl = mask.querySelector('#xsbVerifySubmit');
      resendEl = mask.querySelector('#xsbVerifyResend');
      cancelEl = mask.querySelector('#xsbVerifyCancel');
      hintEl = mask.querySelector('#xsbVerifyHint');
      xEl = mask.querySelector('#xsbVerifyClose');

      xEl.addEventListener('click', close);
      cancelEl.addEventListener('click', close);
      submitEl.addEventListener('click', submit);
      resendEl.addEventListener('click', resend);
      codeEl.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
      });
      nickEl.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
      });
      mask.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (ev.target === mask) close();
      });
      // capture 阶段处理，别让后面的登录框、提示窗跟着一起响应 Esc / Tab
      document.addEventListener('keydown', function (ev) {
        if (!mask || mask.hidden) return;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          close();
          return;
        }
        if (ev.key === 'Tab') {
          var list = Array.prototype.slice.call(card.querySelectorAll('button:not([disabled]), input:not([disabled])'))
            .filter(function (el) { return el.offsetParent !== null; });
          if (!list.length) return;
          var first = list[0], last = list[list.length - 1];
          if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
          else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
        }
      }, true);
    }

    function openVerify(options) {
      options = options || {};
      var auth = A();
      if (!auth || typeof auth.emailVerify !== 'function') {
        try { console.warn('[邮箱验证] 认证模块还没准备好'); } catch (e) {}
        return;
      }
      if (!mask) build();
      if (opened) close();
      email = String(options.email || '').trim();
      if (!email) return;
      opts = options;
      verified = null;
      busy = false;
      opened = true;
      prevFocus = document.activeElement;
      if (codeWrap) codeWrap.hidden = false;
      if (nickWrap) nickWrap.hidden = true;
      if (codeEl) { codeEl.disabled = false; codeEl.value = ''; }
      if (nickEl) { nickEl.disabled = false; nickEl.value = ''; }
      if (resendEl) resendEl.hidden = false;
      if (hintEl) hintEl.hidden = false;
      if (submitEl) { submitEl.disabled = false; submitEl.textContent = options.submitText || '完成注册'; }
      setMsg('');
      if (subEl) {
        subEl.textContent = '';
        subEl.appendChild(document.createTextNode(options.sent === false ? '验证码要发到 ' : '验证码已发到 '));
        var b = document.createElement('b');
        b.textContent = email;
        subEl.appendChild(b);
        if (options.sent === false) subEl.appendChild(document.createTextNode('，点下面重新发送'));
      }
      stopCooldown();
      if (options.sent !== false) startCooldown(60);
      else paintResend();
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      mask.hidden = false;
      setTimeout(function () { if (codeEl) codeEl.focus(); }, 0);
    }

    async function resend() {
      if (busy || cooldown > 0 || !email) return;
      var auth = A();
      if (!auth || typeof auth.emailResend !== 'function') return;
      busy = true;
      if (resendEl) { resendEl.disabled = true; resendEl.textContent = '发送中…'; }
      if (submitEl) submitEl.disabled = true;
      setMsg('');
      try {
        await auth.emailResend(email);
        setMsg('验证码已重新发送', 'is-ok');
        startCooldown(60);
      } catch (e) {
        setMsg(auth.errorText ? auth.errorText(e) : (e.message || '发送失败'), 'is-err');
        if (resendEl) resendEl.disabled = false;
      } finally {
        busy = false;
        if (submitEl) submitEl.disabled = false;
        if (resendEl && cooldown <= 0) {
          resendEl.disabled = false;
          resendEl.textContent = '重新发送验证码';
        }
      }
    }

    async function submit() {
      if (busy) return;
      var auth = A();
      if (!auth) { setMsg('页面脚本没加载完整，刷新再试', 'is-err'); return; }

      if (!verified) {
        var code = String(codeEl && codeEl.value || '').replace(/\s+/g, '');
        if (!/^\d{4,10}$/.test(code)) {
          setMsg('请输入邮件里的数字验证码', 'is-err');
          if (codeEl) codeEl.focus();
          return;
        }
        busy = true;
        if (submitEl) { submitEl.disabled = true; submitEl.textContent = '验证中…'; }
        try {
          var data = await auth.emailVerify(email, code);
          if (!data || !data.access_token) throw new Error('验证成功但没拿到登录状态，请刷新后再试');
          if (!data.user || !data.user.id || !data.user.email) {
            try { data.user = await auth.fetchUser(data.access_token); } catch (e) {}
          }
          if (!data.user || !data.user.id || !data.user.email) throw new Error('验证成功但没拿到账号资料，请刷新后再试');
          verified = data;
        } catch (e) {
          setMsg(auth.errorText ? auth.errorText(e) : (e.message || '验证失败'), 'is-err');
          busy = false;
          if (submitEl) { submitEl.disabled = false; submitEl.textContent = (opts && opts.submitText) || '完成注册'; }
          if (codeEl) codeEl.focus();
          return;
        }
        busy = false;
        if (submitEl) submitEl.textContent = '保存中…';
      }

      var meta = verified.user && verified.user.user_metadata;
      var nick = (nickWrap && !nickWrap.hidden && nickEl) ? (nickEl.value || '').trim()
        : ((meta && typeof meta.nickname === 'string') ? meta.nickname.trim() : '');
      if (!nick) {
        showNickStep((meta && meta.nickname) || '');
        setMsg('请填一个昵称，全站都会显示这个名字', 'is-err');
        busy = false;
        return;
      }
      if (Array.from(nick).length > 12) {
        showNickStep(nick);
        setMsg('昵称最多 12 个字', 'is-err');
        busy = false;
        return;
      }

      busy = true;
      if (submitEl) { submitEl.disabled = true; submitEl.textContent = '保存中…'; }
      try {
        await auth.rpcAs('create_profile', { p_nick: nick, p_player: auth.playerId() }, verified.access_token);
      } catch (e) {
        showNickStep(nick);
        setMsg((e && e.message) || '昵称保存失败，换一个再试', 'is-err');
        busy = false;
        return;
      }

      var session = verified;
      var cb = opts && opts.onVerified;
      try { auth.save(session); } catch (e) {}
      busy = false;
      close();
      if (typeof cb === 'function') {
        try { cb(session); } catch (e) { try { console.error(e); } catch (x) {} }
      }
    }

    window.XSB_EMAIL_VERIFY = { open: openVerify };
  })();

  /* ===== 人机验证：登录 / 注册 / 重发 / 找回共用 =====
   * Cloudflare Turnstile（Managed 模式）；access token 由 Supabase 服务端校验。
   * getToken(action) 返回 Promise<string>，用户取消/加载失败则 reject。 */
  (function () {
    var SITEKEY = '0x4AAAAAAGvfa_ZS6ZOtgNsX';
    var SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

    var mask, card, boxEl, msgEl, retryEl, cancelEl, closeEl;
    var active = null;
    var scriptPromise = null;
    var widgetId = null;
    var seq = 0;
    var prevFocus = null;
    var prevOverflow = '';
    var bodyLocked = false;

    function err(message, code) {
      var e = new Error(message);
      e.code = code || 'captcha_failed';
      return e;
    }
    function setMsg(text) {
      if (!msgEl) return;
      msgEl.textContent = text || '';
      msgEl.className = 'xsb-verify-msg' + (text ? ' is-err' : '');
    }
    function clearRetry() {
      if (retryEl) retryEl.hidden = true;
    }
    function setBoxLoading(text) {
      if (!boxEl) return;
      boxEl.innerHTML = '';
      if (!text) return;
      var s = document.createElement('span');
      s.className = 'xsb-cap-loading';
      s.textContent = text;
      boxEl.appendChild(s);
    }
    function removeWidget() {
      if (widgetId !== null && window.turnstile && typeof window.turnstile.remove === 'function') {
        try { window.turnstile.remove(widgetId); } catch (e) {}
      }
      widgetId = null;
      if (boxEl) boxEl.innerHTML = '';
    }
    function loadScript() {
      if (window.turnstile && typeof window.turnstile.render === 'function') return Promise.resolve();
      if (scriptPromise) return scriptPromise;
      scriptPromise = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = SCRIPT_SRC;
        s.async = true;
        s.onload = function () {
          if (window.turnstile && typeof window.turnstile.render === 'function') {
            resolve();
          } else {
            scriptPromise = null;
            reject(err('人机验证组件没加载完整，刷新页面再试', 'captcha_load'));
          }
        };
        s.onerror = function () {
          scriptPromise = null;
          reject(err('人机验证组件加载失败，检查网络后重试', 'captcha_load'));
        };
        document.head.appendChild(s);
      });
      return scriptPromise;
    }

    function closeModal() {
      if (!mask) return;
      removeWidget();
      mask.hidden = true;
      if (bodyLocked) {
        document.body.style.overflow = prevOverflow;
        bodyLocked = false;
      }
      var el = prevFocus;
      prevFocus = null;
      if (el && typeof el.focus === 'function' && el.offsetParent !== null) {
        try { el.focus(); } catch (e) {}
      }
    }

    function onSuccess(token, act) {
      if (!active || active !== act) return;
      if (!token) {
        onWidgetError('empty', act, '人机验证没有返回结果，请重试');
        return;
      }
      var a = active;
      active = null;
      closeModal();
      a.resolve(token);
    }

    function onWidgetError(code, act, message) {
      if (!active || active !== act) return;
      if (window.console && code) {
        try { console.warn('[人机验证] 错误代码', code); } catch (e) {}
      }
      setMsg(message || '人机验证没有走通，请点重试或取消');
      if (retryEl) retryEl.hidden = false;
    }

    function start() {
      if (!active || active.starting) return;
      var act = active;
      act.starting = true;
      clearRetry();
      setMsg('');
      removeWidget();
      setBoxLoading('正在加载人机验证…');
      loadScript().then(function () {
        if (!active || active !== act) return;
        act.starting = false;
        if (!window.turnstile || typeof window.turnstile.render !== 'function') {
          onWidgetError('api', act, '人机验证组件没加载完整，刷新页面再试');
          return;
        }
        try {
          boxEl.innerHTML = '';
          var rid = ++act.renderSeq;
          widgetId = window.turnstile.render(boxEl, {
            sitekey: SITEKEY,
            action: act.action,
            theme: (window.XSB_THEME && window.XSB_THEME.resolved() === 'dark') ? 'dark' : 'light',
            size: window.innerWidth < 360 ? 'compact' : 'flexible',
            'response-field': false,
            callback: function (token) {
              if (!active || active !== act || act.renderSeq !== rid) return;
              onSuccess(token, act);
            },
            'error-callback': function (code) {
              if (!active || active !== act || act.renderSeq !== rid) return;
              onWidgetError(code, act);
            },
            'expired-callback': function () {
              if (!active || active !== act || act.renderSeq !== rid) return;
              onWidgetError('expired', act, '验证已过期，请重试');
            },
            'timeout-callback': function () {
              if (!active || active !== act || act.renderSeq !== rid) return;
              onWidgetError('timeout', act, '验证超时，请重试');
            }
          });
        } catch (e) {
          act.starting = false;
          onWidgetError('render', act, '人机验证没能启动，请点重试');
          if (window.console) {
            try { console.warn('[人机验证] render 失败', e); } catch (x) {}
          }
        }
      }, function (e) {
        if (!active || active !== act) return;
        act.starting = false;
        onWidgetError(e && e.code, act, (e && e.message) || '人机验证加载失败，检查网络后重试');
      });
    }

    function cancel() {
      if (!active) { closeModal(); return; }
      var a = active;
      active = null;
      closeModal();
      a.reject(err('已取消人机验证', 'captcha_cancelled'));
    }

    function build() {
      mask = document.createElement('div');
      mask.className = 'xsb-cap-mask';
      mask.hidden = true;
      mask.innerHTML =
        '<div class="xsb-verify-card xsb-cap-card" role="dialog" aria-modal="true" aria-labelledby="xsbCapTitle">' +
          '<button type="button" class="xsb-verify-x" id="xsbCapClose" aria-label="关闭" title="关闭">' +
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
          '</button>' +
          '<h2 class="xsb-verify-title" id="xsbCapTitle">人机验证</h2>' +
          '<p class="xsb-verify-sub">为了确认不是自动脚本，请先完成下面的验证；完成后会自动继续。</p>' +
          '<div class="xsb-cap-box" id="xsbCapBox"></div>' +
          '<p class="xsb-verify-msg" id="xsbCapMsg" role="alert" aria-live="polite"></p>' +
          '<div class="xsb-cap-links">' +
            '<button type="button" class="xsb-verify-link" id="xsbCapRetry" hidden>重试</button>' +
            '<button type="button" class="xsb-verify-link" id="xsbCapCancel">取消</button>' +
          '</div>' +
          '<p class="xsb-verify-hint">如果一直不动，点取消后重新操作；验证由 Cloudflare Turnstile 提供。</p>' +
        '</div>';
      document.body.appendChild(mask);
      card = mask.querySelector('.xsb-cap-card');
      boxEl = mask.querySelector('#xsbCapBox');
      msgEl = mask.querySelector('#xsbCapMsg');
      retryEl = mask.querySelector('#xsbCapRetry');
      cancelEl = mask.querySelector('#xsbCapCancel');
      closeEl = mask.querySelector('#xsbCapClose');

      closeEl.addEventListener('click', cancel);
      cancelEl.addEventListener('click', cancel);
      retryEl.addEventListener('click', function () { if (active) start(); });
      mask.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (ev.target === mask) cancel();
      });

      // window capture：压住下面可能还开着的验证码弹窗 / 重设密码弹窗的 Esc、Tab 监听
      window.addEventListener('keydown', function (ev) {
        if (!mask || mask.hidden) return;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          cancel();
          return;
        }
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        if (ev.key === 'Tab') {
          var list = Array.prototype.slice.call(card.querySelectorAll('button:not([disabled]), iframe, [href], input:not([disabled])'))
            .filter(function (el) { return el.offsetParent !== null; });
          if (!list.length) return;
          var first = list[0], last = list[list.length - 1];
          if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
          else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
        }
      }, true);
    }

    function getToken(action) {
      if (active) return Promise.reject(err('正在验证，请稍候', 'captcha_busy'));
      if (!mask) build();
      return new Promise(function (resolve, reject) {
        var act = {
          seq: ++seq,
          action: String(action || 'auth').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'auth',
          resolve: resolve,
          reject: reject,
          starting: false,
          renderSeq: 0
        };
        active = act;
        prevFocus = document.activeElement;
        prevOverflow = document.body.style.overflow;
        bodyLocked = prevOverflow !== 'hidden';
        if (bodyLocked) document.body.style.overflow = 'hidden';
        clearRetry();
        setMsg('');
        mask.hidden = false;
        if (closeEl) {
          try { closeEl.focus(); } catch (e) {}
        }
        start();
      });
    }

    window.XSB_CAPTCHA = { getToken: getToken };
  })();

  /* ===== 手机端子页面：向下滚隐藏、向上滚出现 =====
   * 首页导航常驻，不参与收起（首页本身要一边滚一边用导航切分区）。 */
  if (!home) {
    (function () {
      var lastY = window.pageYOffset || 0;
      var ticking = false;
      var mq = window.matchMedia('(max-width: 760px)');

      function update() {
        ticking = false;
        var y = window.pageYOffset || 0;

        if (!mq.matches) {
          navEl.classList.remove('is-hidden');
          lastY = y;
          return;
        }

        var delta = y - lastY;
        if (delta > 6 && y > 72) {
          navEl.classList.add('is-hidden');
        } else if (delta < -6) {
          navEl.classList.remove('is-hidden');
        }
        lastY = y;
      }

      window.addEventListener('scroll', function () {
        if (!ticking) {
          ticking = true;
          window.requestAnimationFrame(update);
        }
      }, { passive: true });

      window.addEventListener('resize', function () {
        if (!mq.matches) navEl.classList.remove('is-hidden');
      });
    })();
  }

  /* ===== 首页：按滚动位置切换高亮（子页面是固定的一项） ===== */
  if (home) {
    // 脚本在 body 开头同步执行，此时各板块还没解析出来，等文档解析完再取
    var initHomeNav = function () {
      var map = {};
      var sections = [];

      navLinks.forEach(function (a) {
        var href = a.getAttribute('href') || '';
        if (href.charAt(0) !== '#') return;
        var id = href.slice(1);
        if (!id) return;
        map[id] = a;
        var el = document.getElementById(id);
        if (el) sections.push(el);
      });

      if (!sections.length) return;

      var ticking = false;

      function setActive(id) {
        navLinks.forEach(function (a) {
          a.classList.toggle('is-active', !!id && a === map[id]);
        });
      }

      function update() {
        ticking = false;
        var current = null;
        // 判定线放在视口上部约 1/3：板块标题滚进这个位置就算当前，不必等它顶到最上面。
        var line = Math.max(120, window.innerHeight * 0.35);
        sections.forEach(function (s) {
          if (s.getBoundingClientRect().top <= line) current = s;
        });
        var doc = document.documentElement;
        if (window.innerHeight + window.pageYOffset >= doc.scrollHeight - 4) {
          current = sections[sections.length - 1];
        }
        setActive(current ? current.id : null);
      }

      function requestUpdate() {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(update);
      }

      window.addEventListener('scroll', requestUpdate, { passive: true });
      window.addEventListener('resize', requestUpdate);
      window.addEventListener('hashchange', requestUpdate);
      // 从子页面跳到 index.html#rules 这类锚点时，浏览器直接定位、不一定触发 scroll 事件
      window.addEventListener('load', function () {
        requestUpdate();
        setTimeout(requestUpdate, 350);
      });
      update();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initHomeNav);
    } else {
      initHomeNav();
    }
  }

  /* ===== 手机端选中胶囊：单独一个元素在各项之间滑动 ===== */
  (function () {
    var pill = linksEl.querySelector('.nav-pill');
    if (!pill) return;

    var raf = 0;
    var hadActive = false;

    function place() {
      raf = 0;
      var active = linksEl.querySelector('a.is-active, a.active');

      // 没有选中项（比如首页停在最顶上）：把胶囊收起来，并记住「这次是从无到有」
      if (!active) {
        pill.style.opacity = '0';
        pill.style.width = '0px';
        hadActive = false;
        return;
      }

      var nr = linksEl.getBoundingClientRect();
      var ar = active.getBoundingClientRect();

      // 文字可能还在 max-width 过渡中；用 scrollWidth 补出它最终要占的宽度
      var txt = active.querySelector('.xsb-txt');
      var extra = 0;
      if (txt) {
        var tr = txt.getBoundingClientRect();
        extra = Math.max(0, txt.scrollWidth - tr.width);
      }

      // 旧选中项正在把文字收回去，它变窄会让右边的项整体左移。
      // 只统计位于目标左侧的那些（右边的不影响目标位置）
      var shift = 0;
      navLinks.forEach(function (a) {
        if (a === active) return;
        var t2 = a.querySelector('.xsb-txt');
        if (!t2) return;
        var r2 = a.getBoundingClientRect();
        if (r2.left >= ar.left) return;
        shift += t2.getBoundingClientRect().width;
      });

      var targetLeft = (ar.left - nr.left - shift) + 'px';

      // 「从无到有」的那一次：先瞬移到目标位置（不做 left 过渡），
      // 再把宽度从 0 展开。看起来就是原地从图标里长出来，而不是从旁边横着滑过来。
      if (!hadActive) {
        pill.style.transition = 'none';
        pill.style.left = targetLeft;
        pill.style.top = (ar.top - nr.top) + 'px';
        pill.style.height = ar.height + 'px';
        pill.style.width = '0px';
        void pill.offsetWidth;
        pill.style.transition = '';
        hadActive = true;
      }

      pill.style.opacity = '1';
      pill.style.left = targetLeft;
      pill.style.top = (ar.top - nr.top) + 'px';
      pill.style.width = (ar.width + extra) + 'px';
      pill.style.height = ar.height + 'px';
    }

    function schedule() {
      if (!raf) raf = requestAnimationFrame(place);
      // 过渡走完、布局稳定后再对一次，防止量到中间态
      setTimeout(place, 420);
    }

    place();
    setTimeout(place, 220);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.addEventListener('load', schedule);

    var obs = new MutationObserver(schedule);
    navLinks.forEach(function (a) {
      obs.observe(a, { attributes: true, attributeFilter: ['class'] });
    });
  })();
})();
