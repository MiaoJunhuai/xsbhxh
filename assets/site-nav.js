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
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'
  };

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
                '<input id="xsbNavEmail" class="xsb-input" type="text" name="xsb-nav-account" placeholder="邮箱（当账号名用）" autocomplete="new-password" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-form-type="other">' +
              '</label>' +
              '<label class="xsb-field" id="xsbEmail2Field" hidden>' +
                '<span class="xsb-field-ico">' + svg(ICONS.mail) + '</span>' +
                '<input id="xsbNavEmail2" class="xsb-input" type="email" placeholder="再输一次邮箱" autocomplete="off" spellcheck="false">' +
              '</label>' +
              '<label class="xsb-field" id="xsbNickField" hidden>' +
                '<span class="xsb-field-ico">' + svg(ICONS.account) + '</span>' +
                '<input id="xsbNavNick" class="xsb-input" type="text" placeholder="昵称（全站通用，1~12 个字）" maxlength="12" autocomplete="off" spellcheck="false">' +
              '</label>' +
              '<label class="xsb-field">' +
                '<span class="xsb-field-ico">' + svg(ICONS.lock) + '</span>' +
                '<input id="xsbNavPass" class="xsb-input" type="password" name="xsb-nav-secret" placeholder="密码" autocomplete="new-password" data-lpignore="true" data-form-type="other">' +
                '<button type="button" class="xsb-eye" id="xsbEye" aria-label="显示密码" title="显示密码">' + svg(ICONS.eye) + '</button>' +
              '</label>' +
              '<p class="xsb-auth-hint">密码至少 10 位，含大写字母、数字和符号</p>' +
              '<div class="xsb-auth-msg" id="xsbNavMsg"></div>' +
              '<button type="button" class="xsb-auth-submit" id="xsbNavSubmit">登录</button>' +
              '<p class="xsb-auth-foot">邮箱只当账户名用，注册不发邮件 · 忘记密码找刀哥人工找回</p>' +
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
    var email2El = navEl.querySelector('#xsbNavEmail2');
    var passEl = navEl.querySelector('#xsbNavPass');
    var submitEl = navEl.querySelector('#xsbNavSubmit');
    var noticeList = navEl.querySelector('#xsbNoticeList');
    var noticeRows = [];
    var unread = 0;
    var mode = 'login';
    var lastUnreadAt = 0;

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
      var email2Field = navEl.querySelector('#xsbEmail2Field');
      if (email2Field) email2Field.hidden = mode !== 'signup';
      if (submitEl) submitEl.textContent = mode === 'signup' ? '注册' : '登录';
      if (msgEl) { msgEl.textContent = ''; msgEl.className = 'xsb-auth-msg'; }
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

    async function submit() {
      if (!submitEl) return;
      var email = (emailEl.value || '').trim();
      var email2 = (email2El.value || '').trim();
      var pass = passEl.value || '';
      var nick = (nickEl.value || '').trim();

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showMsg('邮箱格式不对');
      if (mode === 'signup') {
        if (email2 !== email) return showMsg('两次输入的邮箱不一致');
        if (!nick) return showMsg('请填一个昵称，全站都会显示这个名字');
        if (Array.from(nick).length > 12) return showMsg('昵称最多 12 个字');
        if (!pwOk(pass)) return showMsg('密码要至少 10 位，并且同时有大写字母、数字和符号');
      } else if (!pass) {
        return showMsg('请输入密码');
      }

      submitEl.disabled = true;
      submitEl.textContent = '处理中…';
      try {
        var data = await api(mode === 'signup'
          ? '/auth/v1/signup'
          : '/auth/v1/token?grant_type=password', { email: email, password: pass });
        if (!data || !data.access_token) {
          throw new Error('注册没拿到登录状态，请稍后重试或找刀哥');
        }
        A.save(data);
        if (mode === 'signup') {
          try { await rpc('create_profile', { p_nick: nick, p_player: playerId() }); } catch (e) {}
        }
        paint();
        closePops();
        loadUnread(true);
        loadNickname();
      } catch (e) {
        var m = e.message || '操作失败';
        if (/already registered|already been registered/i.test(m)) m = '这个邮箱已经注册过了，切到「登录」';
        else if (/Invalid login credentials/i.test(m)) m = '邮箱或密码不对';
        showMsg(m);
      } finally {
        submitEl.disabled = false;
        submitEl.textContent = mode === 'signup' ? '注册' : '登录';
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
    [emailEl, email2El, passEl, nickEl].forEach(function (el) {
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

  if (!initAuth()) {
    // 页面把 auth-state.js 放在底部时，等它加载完再补画一次
    window.addEventListener('load', function () { initAuth(); });
  }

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
