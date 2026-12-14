/* ===== 全站登录状态：唯一一份判断逻辑 =====
 *
 * 这个文件负责「读本地状态 / 判断令牌 / 续期 / 存删」和账号相关的认证接口；
 * 不直接碰页面 DOM。人机验证弹窗在 site-nav.js 的 XSB_CAPTCHA 里，这里只向它要 token。
 *
 * 用法：
 *   XSB_AUTH.state()        'off' | 'on' | 'expired'
 *   XSB_AUTH.token()        access_token（没有就是 ''）
 *   XSB_AUTH.refreshToken() refresh_token
 *   XSB_AUTH.email()        登录邮箱（没登录就是 ''）
 *   XSB_AUTH.uid()          user id（以 token 里的 sub 为准）
 *   XSB_AUTH.expAt()        令牌过期时刻，毫秒；0 表示解不出来
 *   XSB_AUTH.tokenAlive()   令牌是否还在有效期内
 *   XSB_AUTH.refresh()      Promise<boolean>，用 refresh_token 续期
 *   XSB_AUTH.save(data)     把登录/续期接口返回的 data 写进本地
 *   XSB_AUTH.clear()        退出登录
 *   XSB_AUTH.onChange(fn)   状态变化时回调（save / refresh / clear 都会触发）
 *
 * 人机验证（2026-12-15）：
 *   XSB_AUTH.signInWithPassword(email, password)     密码登录，会先弹人机验证
 *   注册 / 重发验证码 / 找回密码也会先弹人机验证，再带 captcha_token 调接口
 *
 * 注册（2026-12-15 改版：验证码直接放在注册表单里）：
 *   XSB_AUTH.signupStart(email)                      点「发送验证码」时先用随机强密码建未验证账号，发验证码
 *   XSB_AUTH.signupFinish(session, password, nickname, state)  验证码通过后设用户密码、建昵称资料、保存登录态
 *
 * 邮箱验证 / 找回密码（2026-12-15）：
 *   XSB_AUTH.emailSignUp(email, password, nickname)  注册；Confirm email 开启时返回里没有 session
 *   XSB_AUTH.emailVerify(email, code)                提交注册邮箱验证码，成功返回带 access_token 的数据
 *   XSB_AUTH.emailResend(email)                      重发注册验证码
 *   XSB_AUTH.emailRecover(email, redirectTo)         发密码重置邮件
 *   XSB_AUTH.emailUpdatePassword(token, password)    用邮件恢复会话设新密码
 *   XSB_AUTH.rpcAs(name, body, token)                带指定令牌调 REST RPC（邮箱恢复、验证后用）
 *   XSB_AUTH.playerId()                              这台设备的 player_id（没有就生成）
 *   XSB_AUTH.errorKind(e) / errorText(e)             把 Supabase 的英文错误分类并翻成中文
 *
 * 以前这套判断在 8 个页面里各抄了一份，只看「本地有没有邮箱」，
 * 令牌过期后仍然显示「已登录」。现在只有这里一份，改存储方式只改这里。
 */
window.XSB_AUTH = (function () {
  var K_TOKEN = 'xsbhxh_token';
  var K_REFRESH = 'xsbhxh_refresh';
  var K_EMAIL = 'xsbhxh_email';
  var K_UID = 'xsbhxh_uid';
  var K_DEVICE = 'xsbhxh_device_key';

  var LB_URL = 'https://xjyovpninpfztldqoddj.supabase.co';
  var LB_KEY = 'sb_publishable_uDRHXpUMaX9Wa2WJrqefrA_cK27Qqxl';

  var listeners = [];
  var refreshing = null;

  function get(k) {
    try { return localStorage.getItem(k) || ''; } catch (e) { return ''; }
  }
  function set(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }
  function del(k) {
    try { localStorage.removeItem(k); } catch (e) {}
  }

  // 解 JWT 的 payload。解不出来返回 null（不是合法令牌就当没登录）。
  function payload(tok) {
    var part = String(tok || '').split('.')[1];
    if (!part) return null;
    try {
      var b64 = part.replace(/-/g, '+').replace(/_/g, '/');
      var pad = b64.length % 4 ? new Array(5 - (b64.length % 4)).join('=') : '';
      return JSON.parse(atob(b64 + pad)) || null;
    } catch (e) {
      return null;
    }
  }

  function token() { return get(K_TOKEN); }
  function refreshToken() { return get(K_REFRESH); }
  function email() { return get(K_EMAIL); }

  // 这台设备的密钥：第一次生成后固定不变，换浏览器才变。
  // 服务端用它证明「认领/查询的确实是这台设备」，光知道 player_id 不够。
  function deviceKey() {
    var k = get(K_DEVICE);
    if (k && /^[0-9a-f]{32}$/.test(k)) return k;
    var b = new Uint8Array(16);
    try {
      crypto.getRandomValues(b);
    } catch (e) {
      for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    }
    var s = '';
    for (var j = 0; j < 16; j++) s += ('0' + b[j].toString(16)).slice(-2);
    set(K_DEVICE, s);
    return s;
  }

  // 过期时刻（毫秒）。没有 exp 的令牌返回 0，按「不会过期」处理，和旧逻辑一致。
  function expAt() {
    var p = payload(token());
    return (p && p.exp) ? p.exp * 1000 : 0;
  }

  // 光有邮箱不够：令牌过期了它还在本地，会把「登录已过期」错显示成「已登录」。
  function tokenAlive() {
    var tok = token();
    if (!tok) return false;
    var p = payload(tok);
    if (!p) return false;
    var exp = p.exp ? p.exp * 1000 : 0;
    return !exp || exp > Date.now();
  }

  // 三种状态：未登录 / 已登录 / 登录已过期（令牌失效又续不上）
  function state() {
    if (!email()) return 'off';
    return tokenAlive() ? 'on' : 'expired';
  }

  // user id 以 token 里的 sub 为准：有时候本地 uid 丢了但 token 还在，
  // 这时候提交会把成绩记成匿名，排行榜上裂成两条。
  function uid() {
    var p = payload(token());
    var fromTok = (p && p.sub) || '';
    if (fromTok) {
      if (fromTok !== get(K_UID)) set(K_UID, fromTok);
      return fromTok;
    }
    return get(K_UID);
  }

  function notify() {
    var st = state();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](st); } catch (e) {}
    }
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  // 登录 / 续期接口返回的数据写进本地
  function save(data) {
    if (!data) return;
    if (data.access_token) set(K_TOKEN, data.access_token);
    if (data.refresh_token) set(K_REFRESH, data.refresh_token);
    var u = data.user || {};
    if (u.id) set(K_UID, u.id);
    if (u.email) set(K_EMAIL, u.email);
    notify();
  }

  function clear() {
    del(K_TOKEN);
    del(K_REFRESH);
    del(K_EMAIL);
    del(K_UID);
    notify();
  }

  // 只扔掉令牌、保留邮箱：界面会变成「登录已过期」，玩家还知道该重新登一次。
  // 用在「续期也续不上、只能先以匿名身份用」的场景。
  function dropToken() {
    del(K_TOKEN);
    del(K_REFRESH);
    notify();
  }

  // 用 refresh_token 换一个新的 access_token。
  // 令牌 1 小时就过期，不续期玩家会被静默踢下线；同一时刻只发一个请求，
  // 免得几个模块同时续期、把一次性轮换的 refresh_token 用废。
  function refresh() {
    if (refreshing) return refreshing;
    var rt = refreshToken();
    if (!rt) return Promise.resolve(false);

    refreshing = fetch(LB_URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'apikey': LB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: rt })
    }).then(function (res) {
      if (!res.ok) return false;
      return res.json().then(function (data) {
        if (!data || !data.access_token) return false;
        save(data);
        return true;
      }, function () { return false; });
    }).then(function (ok) {
      refreshing = null;
      return ok;
    }, function () {
      refreshing = null;
      return false;
    });

    return refreshing;
  }

  // ---------- 邮箱验证 / 找回密码（接口和错误提示全站共用） ----------
  async function request(method, path, body, token) {
    var headers = { 'apikey': LB_KEY, 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = 'Bearer ' + token;
    var opts = { method: method, headers: headers };
    if (body !== null && body !== undefined) opts.body = JSON.stringify(body);
    var res;
    try {
      res = await fetch(LB_URL + path, opts);
    } catch (e) {
      var ne = new Error('网络连不上，检查一下网络或稍后再试');
      ne.network = true;
      throw ne;
    }
    var text = await res.text();
    var data = null;
    if (text) { try { data = JSON.parse(text); } catch (e) {} }
    if (!res.ok) {
      var msg = (data && (data.msg || data.error_description || data.message)) || ('请求失败（HTTP ' + res.status + '）');
      var err = new Error(msg);
      err.status = res.status;
      err.code = (data && (data.error_code || data.code)) || '';
      err.detail = data;
      throw err;
    }
    return data;
  }

  function errorKind(e) {
    var s = String(((e && e.code) || '') + ' ' + ((e && e.message) || '')).toLowerCase();
    if (/captcha_cancelled/.test(s)) return 'captcha_cancelled';
    if (/captcha_busy/.test(s)) return 'captcha_busy';
    if (/captcha_unavailable/.test(s)) return 'captcha_unavailable';
    if (/captcha_failed|captcha|turnstile|hcaptcha/.test(s)) return 'captcha_failed';
    if (/email.*not.*confirmed|email_not_confirmed/.test(s)) return 'email_not_confirmed';
    if (/session_not_found|session.*does not exist/.test(s)) return 'session_not_found';
    if (/invalid login credentials|invalid_credentials/.test(s)) return 'invalid_credentials';
    if (/otp.*expired|otp_expired|token has expired|expired.*(link|token|otp)/.test(s)) return 'otp_expired';
    if (/invalid otp|invalid_otp|invalid.*(token|otp|code)/.test(s)) return 'invalid_otp';
    if (/user_already_exists|already registered|already been registered/.test(s)) return 'already_registered';
    if (/email.*already.*confirm|already confirmed|email_already_confirmed/.test(s)) return 'email_already_confirmed';
    if (/over_email_send_rate_limit|email rate limit|rate limit|only request this after|for security purposes|too many requests/.test(s)) return 'rate_limit';
    if (/weak_password|password.*(weak|at least|characters|requirements|short)/.test(s)) return 'weak_password';
    if (/signups not allowed|signup.*disabled/.test(s)) return 'signups_disabled';
    if (/email address not authorized|smtp/.test(s)) return 'email_unavailable';
    return 'unknown';
  }

  function errorText(e) {
    switch (errorKind(e)) {
      case 'captcha_cancelled': return '已取消人机验证';
      case 'captcha_busy': return '正在验证，请稍候';
      case 'captcha_unavailable': return '人机验证组件没加载出来，刷新页面再试';
      case 'captcha_failed': return '人机验证没通过，请重试';
      case 'email_not_confirmed': return '邮箱还没验证，请完成邮箱验证';
      case 'session_not_found': return '登录已过期，请重新登录';
      case 'invalid_credentials': return '邮箱或密码不对';
      case 'invalid_otp': return '验证码不对，重新看一下邮件里的验证码';
      case 'otp_expired': return '验证码过期了，重新发送一个';
      case 'already_registered': return '这个邮箱已经注册过了，直接登录或选择「忘记密码」';
      case 'email_already_confirmed': return '这个邮箱已经验证过了，直接登录';
      case 'rate_limit': return '发送太频繁了，等一会儿再试';
      case 'weak_password': return '密码要至少 10 位，并且同时包含大写字母、数字和符号';
      case 'signups_disabled': return '服务器暂时关闭了注册';
      case 'email_unavailable': return '发信服务还没配置好，请联系刀哥';
      default: return (e && (e.message || e.error_description)) || '操作失败';
    }
  }

  function passwordOk(p) {
    return String(p || '').length >= 10 && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
  }

  function makeUuid() {
    if (window.crypto && typeof crypto.randomUUID === 'function') {
      try { return crypto.randomUUID(); } catch (e) {}
    }
    var b = new Uint8Array(16);
    if (window.crypto && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(b);
    else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.from(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function playerId() {
    var key = 'xsbhxh_player_id_v1';
    var v = get(key);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) return v;
    var id = makeUuid();
    set(key, id);
    return id;
  }

  // 向 site-nav.js 的人机验证窗口要一个 Turnstile token；
  // token 由 Supabase 服务端校验，前端只是为了把弹窗和请求串起来。
  async function captchaToken(action) {
    var cap = window.XSB_CAPTCHA;
    if (!cap || typeof cap.getToken !== 'function') {
      var e = new Error('人机验证组件还没加载好，刷新页面再试');
      e.code = 'captcha_unavailable';
      throw e;
    }
    return cap.getToken(action);
  }

  function withCaptcha(body, token) {
    body = body || {};
    body.gotrue_meta_security = { captcha_token: token };
    return body;
  }

  async function signInWithPassword(email, password) {
    var token = await captchaToken('login');
    return request('POST', '/auth/v1/token?grant_type=password', withCaptcha({
      email: email,
      password: password
    }, token));
  }

  async function emailSignUp(email, password, nickname) {
    var token = await captchaToken('signup');
    return request('POST', '/auth/v1/signup', withCaptcha({
      email: email,
      password: password,
      data: { nickname: nickname || '' }
    }, token));
  }

  function randomStrongPassword() {
    var bytes = new Uint8Array(16);
    var i;
    try {
      if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
      else for (i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    } catch (e) {
      for (i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    var hex = '';
    for (i = 0; i < bytes.length; i++) hex += ('0' + bytes[i].toString(16)).slice(-2);
    return 'Xsb@' + hex;
  }

  // 注册第一步：表单里的「发送验证码」。
  // Supabase 的 signup 必须同时带密码，所以先用临时随机强密码建未验证账号；
  // 最后点「注册」时由 signupFinish() 把密码改成用户填的。
  async function signupStart(email) {
    return emailSignUp(email, randomStrongPassword(), '');
  }

  async function signupFinish(session, password, nickname, state) {
    if (!session || !session.access_token) {
      var e0 = new Error('验证成功但没拿到登录状态，请刷新后再试');
      e0.code = 'signup_session_missing';
      throw e0;
    }
    state = state || {};
    if (!state.passwordSet || state.passwordFor !== password) {
      try {
        await emailUpdatePassword(session.access_token, password);
      } catch (e) {
        try { e.signupStep = 'password'; } catch (x) {}
        throw e;
      }
      state.passwordSet = true;
      state.passwordFor = password;
    }
    try {
      await rpcAs('create_profile', { p_nick: nickname, p_player: playerId() }, session.access_token);
    } catch (e) {
      try { e.signupStep = 'profile'; } catch (x) {}
      throw e;
    }
    save(session);
    return session;
  }

  async function fetchUser(token) {
    return request('GET', '/auth/v1/user', null, token);
  }

  async function emailVerify(email, token) {
    var data = await request('POST', '/auth/v1/verify', { email: email, token: token, type: 'signup' });
    // 极少数响应只有令牌没有 user；补一次 /user，保存登录态和读昵称都要用
    if (data && data.access_token && !data.user) {
      try { data.user = await fetchUser(data.access_token); } catch (e) {}
    }
    return data;
  }

  async function emailResend(email) {
    var token = await captchaToken('resend');
    return request('POST', '/auth/v1/resend', withCaptcha({ email: email, type: 'signup' }, token));
  }

  async function emailRecover(email, redirectTo) {
    var token = await captchaToken('recover');
    var path = '/auth/v1/recover';
    if (redirectTo) path += '?redirect_to=' + encodeURIComponent(redirectTo);
    return request('POST', path, withCaptcha({
      email: email,
      code_challenge: null,
      code_challenge_method: null
    }, token));
  }

  async function emailUpdatePassword(token, password) {
    var data = await request('PUT', '/auth/v1/user', { password: password }, token);
    return (data && data.user) || data;
  }

  async function rpcAs(name, body, token) {
    return request('POST', '/rest/v1/rpc/' + name, body || {}, token);
  }

  return {
    token: token,
    refreshToken: refreshToken,
    email: email,
    uid: uid,
    deviceKey: deviceKey,
    expAt: expAt,
    tokenAlive: tokenAlive,
    state: state,
    refresh: refresh,
    save: save,
    clear: clear,
    dropToken: dropToken,
    onChange: onChange,
    LB_URL: LB_URL,
    LB_KEY: LB_KEY,
    K_TOKEN: K_TOKEN,
    K_REFRESH: K_REFRESH,
    K_EMAIL: K_EMAIL,
    K_UID: K_UID,
    K_DEVICE: K_DEVICE,
    passwordOk: passwordOk,
    playerId: playerId,
    errorKind: errorKind,
    errorText: errorText,
    signInWithPassword: signInWithPassword,
    signupStart: signupStart,
    signupFinish: signupFinish,
    emailSignUp: emailSignUp,
    emailVerify: emailVerify,
    emailResend: emailResend,
    emailRecover: emailRecover,
    emailUpdatePassword: emailUpdatePassword,
    rpcAs: rpcAs,
    fetchUser: fetchUser
  };
})();
