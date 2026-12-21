/* 后端资源监控 · 页面逻辑
 * 每次加载 / 点「刷新」都向 Supabase 在线接口要最新数据（服务端不缓存）。
 */
'use strict';

(function () {
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var AUTO_REFRESH_MS = 60000;

  var state = {
    data: null,
    loading: false,
    lastLoadedAt: 0
  };

  var fmtInt = new Intl.NumberFormat('zh-CN');

  // 小白版解释：只放在 ⓘ 气泡里，页面不常驻长段说明（G5）
  var HELP = {
    plan: '免费层额度：数据库 500 MB、文件存储 1 GB、出站流量 5 GB/月、月活用户 50,000 人；接口调用次数不限。\n连续 7 天完全没有访问，项目会被自动暂停。',
    db: '数据库存储：账单、账号、游戏记录等数据加起来占用的空间。\n免费额度 500 MB，剩余 = 500 MB − 已用。',
    storage: '文件存储：上传的图片、附件等文件占用的空间。\n免费额度 1 GB；“个文件”是已上传的文件数量。',
    mau: '月活用户：最近 30 天内登录或注册过的账号数量，不是同时在线人数。\n这里按登录 / 注册时间近似统计；免费额度 50,000 人。',
    egress: '出站流量：后端发给访客的数据总量，每月免费 5 GB（缓存出站另 5 GB）。\n官方组织用量接口暂未开放时，出站流量会用「官方请求次数 × 约 1.2 KB/次」给出粗估——均值按 2026-12-21 官方账期 Egress 0.073 GB（账期 11/24–12/24）反推，不是官方 Egress 计量；单次响应大小变化会让误差可能达到数倍。\n趋势图中的虚线是同期官方请求次数（右轴，次），仅作参考。\n粗估只适合看趋势和数量级，不能用于判断 5 GB 限额或账单；官方接口恢复后自动切回官方用量。数据库、文件存储、月活另有本站每天的自记录快照。',
    schema: '数据库里的数据按用途分类（称为 schema）。\n“系统开销”是数据库自身运行需要的空间，不是业务数据。',
    tables: '表是存同一类数据的表格，行数就是记录条数（带 ≈ 的是估算值）。\n占用大小包含索引。表名是程序里的名字，这里只读，不会修改任何东西。',
    runtime: '登录用户 = 注册账号总数；近 30 天活跃 ≈ 月活，两者算法略有不同。\n活跃连接是此刻数据库正在处理的连接数，不是用户数；“已运行”是数据库服务连续运行了多久。',
    api: '接口请求：网页和程序调用后端接口的次数，按数据接口（REST）、账号（Auth）、文件（Storage）、实时消息（Realtime）分类。\n免费计划不限次数；需要服务端配置管理 API Token 后才会显示。'
  };

  // 右侧表格里尽量给常用表一个中文名（原始表名放旁边 / 悬停可见）
  var TABLE_ALIAS = {
    'public.bill_head': '账单主表',
    'public.bill_member': '账单成员',
    'public.bill_history': '账单历史',
    'public.bill_item': '账单物品',
    'public.bill_review': '账单评价',
    'public.bill_team_code': '组团码',
    'public.bill_follow': '账单关注',
    'public.profiles': '用户资料',
    'public.runs': '游戏对局',
    'public.scores': '游戏成绩',
    'public.leaderboard': '排行榜',
    'public.leader_apply': '团长认证申请',
    'public.leader_banner': '团长公告',
    'public.leader_notice_template': '公告模板',
    'public.notifications': '站内通知',
    'public.bans': '封禁名单',
    'public.device_keys': '设备绑定',
    'public.user_devices': '用户设备',
    'public.apply_quiz_bank': '面试题库',
    'public.apply_quiz_rate_limit': '面试限流记录',
    'auth.users': '账号',
    'auth.refresh_tokens': '登录续期令牌',
    'auth.sessions': '登录会话',
    'auth.identities': '登录方式',
    'auth.mfa_amr_claims': '二次验证记录',
    'auth.one_time_tokens': '一次性验证码',
    'storage.objects': '文件记录'
  };

  var SCHEMA_META = {
    public: { name: '业务数据', tag: 'public', color: 'var(--chart-1)' },
    auth: { name: '账号', tag: 'auth', color: 'var(--chart-2)' },
    storage: { name: '文件记录', tag: 'storage', color: 'var(--chart-3)' },
    realtime: { name: '实时消息', tag: 'realtime', color: 'var(--chart-4)' },
    vault: { name: '密钥库', tag: 'vault', color: 'var(--chart-5)' },
    system: { name: '系统开销', tag: '', color: 'var(--chart-6)' }
  };

  // 接口请求分类：中文在前，英文技术名放小字；长分类在手机宽度下也不会被截断（G5）
  var API_SERVICES = [
    { key: 'rest', zh: '数据接口', en: 'REST', color: 'var(--chart-1)' },
    { key: 'auth', zh: '账号', en: 'Auth', color: 'var(--chart-2)' },
    { key: 'storage', zh: '文件', en: 'Storage', color: 'var(--chart-3)' },
    { key: 'realtime', zh: '实时消息', en: 'Realtime', color: 'var(--chart-4)' }
  ];

  function apiServiceName(svc) {
    return svc.zh + '（' + svc.en + '）';
  }

  var TREND_FALLBACK = {
    db: { label: '数据库存储', color: 'var(--chart-1)' },
    storage: { label: '文件存储', color: 'var(--chart-3)' },
    mau: { label: '月活用户', color: 'var(--chart-2)' },
    egress: { label: '出站流量', color: 'var(--chart-1)' }
  };
  var TREND_COLORS = { uncached: 'var(--chart-1)', cached: 'var(--chart-2)' };
  var trendState = { key: null, mode: 'daily', trigger: null };

  function $(sel, root) { return (root || document).querySelector(sel); }

  function setText(id, text) {
    var node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(id) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#' + id);
    svg.appendChild(use);
    return svg;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function svgNode(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  /* ---------- 格式化 ---------- */
  function fmtBytes(n) {
    if (n == null) return '—';
    n = Number(n);
    if (!isFinite(n)) return '—';
    if (n <= 0) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var u = 0;
    while (n >= 1024 && u < units.length - 1) { n /= 1024; u++; }
    var digits = u === 0 ? 0 : (n >= 100 ? 0 : 1);
    return n.toFixed(digits).replace(/\.0$/, '') + ' ' + units[u];
  }

  function fmtIntNum(n) {
    if (n == null) return '—';
    n = Number(n);
    if (!isFinite(n)) return '—';
    return fmtInt.format(Math.round(n));
  }

  function fmtPct(p) {
    if (p == null || !isFinite(p)) return '—';
    if (p <= 0) return '0%';
    if (p >= 100) return '100%+';
    if (p < 0.1) return '<0.1%';
    if (p < 1) return p.toFixed(2) + '%';
    return p.toFixed(1) + '%';
  }

  function fmtLegendPct(p) {
    if (!isFinite(p) || p <= 0) return '0%';
    if (p < 0.1) return '<0.1%';
    return p.toFixed(p < 10 ? 1 : 0) + '%';
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function fmtShort(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function fmtBucket(iso, spanMs) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    if (spanMs < 36 * 3600 * 1000) return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function fmtUptime(sec) {
    if (sec == null) return '—';
    sec = Number(sec);
    if (!isFinite(sec) || sec < 0) return '—';
    var days = Math.floor(sec / 86400);
    var hours = Math.floor((sec % 86400) / 3600);
    var mins = Math.floor((sec % 3600) / 60);
    if (days >= 1) return days + ' 天 ' + hours + ' 小时';
    if (hours >= 1) return hours + ' 小时 ' + mins + ' 分';
    return mins + ' 分';
  }

  function clampPct(p) {
    if (!isFinite(p)) return 0;
    return Math.min(100, Math.max(0, p));
  }

  function toneName(p) {
    if (p >= 90) return 'danger';
    if (p >= 70) return 'warn';
    return '';
  }

  /* ---------- 管理员鉴权 ---------- */
  var gateState = { authed: false, loading: false, timer: null };

  function setAuthUi(authed, message) {
    gateState.authed = !!authed;
    var gate = document.getElementById('authGate');
    var topbar = document.querySelector('.topbar');
    var main = document.querySelector('.wrap');
    var foot = document.querySelector('.foot');
    if (gate) gate.hidden = gateState.authed;
    if (topbar) topbar.hidden = !gateState.authed;
    if (main) main.hidden = !gateState.authed;
    if (foot) foot.hidden = !gateState.authed;
    document.body.classList.toggle('auth-locked', !gateState.authed);
    if (!gateState.authed) {
      hideHelp(true);
      var dlg = document.getElementById('settingsDialog');
      if (dlg && dlg.open) dlg.close();
      var tdlg = document.getElementById('trendDialog');
      if (tdlg && tdlg.open) tdlg.close();
    }
    if (message != null) {
      var msg = document.getElementById('authMsg');
      if (msg) msg.textContent = message;
    }
  }

  function askOpenerForToken() {
    if (!window.opener) return false;
    try {
      window.opener.postMessage({ type: 'xsb-monitor-auth-request' }, '*');
      return true;
    } catch (e) {
      return false;
    }
  }

  function waitTokenWithTimeout() {
    if (gateState.timer) clearTimeout(gateState.timer);
    gateState.timer = setTimeout(function () {
      if (!gateState.authed) {
        setAuthUi(false, '没有收到管理员登录信息。请回到账号设置页，用管理员账号重新点「后端资源监控」进入。');
      }
    }, 12000);
  }

  async function establishSession(token) {
    if (gateState.authed) return;
    if (gateState.loading) return;
    if (gateState.timer) { clearTimeout(gateState.timer); gateState.timer = null; }
    if (!token) {
      setAuthUi(false, '登录已过期或未登录。请回到账号设置页，用管理员账号重新点「后端资源监控」进入。');
      return;
    }
    gateState.loading = true;
    setAuthUi(false, '正在验证管理员身份…');
    try {
      var res = await fetch('/api/session', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.authenticated) {
        setAuthUi(false, data.error || '仅管理员可用，请用管理员账号登录后重新打开。');
        return;
      }
      enterApp();
    } catch (e) {
      setAuthUi(false, '读取在线监控服务失败，请检查网络连接后重试。');
    } finally {
      gateState.loading = false;
    }
  }

  async function sessionAlive() {
    try {
      var res = await fetch('/api/session', { cache: 'no-store', credentials: 'same-origin' });
      var data = await res.json().catch(function () { return {}; });
      return !!(res.ok && data.authenticated);
    } catch (e) {
      return false;
    }
  }

  function enterApp() {
    if (gateState.timer) { clearTimeout(gateState.timer); gateState.timer = null; }
    setAuthUi(true, '');
    hideError();
    loadData();
  }

  function initAuth() {
    setAuthUi(false, window.opener
      ? '正在验证管理员身份…'
      : '仅管理员可用。请用管理员账号登录网站，在账号设置页点「后端资源监控」进入。');
    window.addEventListener('message', function (e) {
      if (!window.opener || e.source !== window.opener) return;
      if (!e.data || e.data.type !== 'xsb-monitor-token') return;
      establishSession(e.data.token);
    });
    (async function () {
      if (await sessionAlive()) { enterApp(); return; }
      if (!window.opener) {
        setAuthUi(false, '仅管理员可用。请用管理员账号登录网站，在账号设置页点「后端资源监控」进入。');
        return;
      }
      setAuthUi(false, '正在验证管理员身份…');
      askOpenerForToken();
      waitTokenWithTimeout();
    })();
  }

  /* ---------- 数据加载 ---------- */
  function setLoading(busy) {
    state.loading = busy;
    var btn = document.getElementById('refreshBtn');
    if (!btn) return;
    btn.disabled = busy;
    btn.classList.toggle('is-busy', busy);
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function setStatus(phase) {
    var dot = document.getElementById('statusDot');
    var text = document.getElementById('statusText');
    if (!dot || !text) return;
    dot.className = 'dot' + (phase === 'ok' ? ' ok' : phase === 'err' ? ' err' : '');
    text.textContent = phase === 'ok' ? '运行中' : phase === 'err' ? '连接失败' : (state.data ? '刷新中…' : '正在连接…');
  }

  function showError(message) {
    var banner = document.getElementById('errorBanner');
    var text = document.getElementById('errorText');
    if (!banner || !text) return;
    text.textContent = message;
    banner.hidden = false;
  }

  function hideError() {
    var banner = document.getElementById('errorBanner');
    if (banner) banner.hidden = true;
  }

  async function loadData() {
    if (state.loading || !gateState.authed) return;
    setLoading(true);
    setStatus('');
    try {
      var res = await fetch('/api/usage', { cache: 'no-store', credentials: 'same-origin' });
      var data = await res.json().catch(function () { return {}; });
      if (res.status === 401) {
        setAuthUi(false, data.error || '登录已过期，请重新登录管理员账号后再打开。');
        setStatus('err');
        return;
      }
      if (!res.ok || data.error) throw new Error(data.error || ('读取失败（HTTP ' + res.status + '）'));
      state.data = data;
      state.lastLoadedAt = Date.now();
      render(data);
      hideError();
      setStatus('ok');
    } catch (err) {
      var msg = err && err.message ? err.message : '未知错误';
      if (err instanceof TypeError) msg = '读取在线监控数据失败，请检查网络连接后重试。';
      showError('读取后端数据失败：' + msg);
      setStatus('err');
      var updated = document.getElementById('updatedAt');
      if (updated) {
        updated.textContent = '刷新失败 · ' + fmtTime(new Date().toISOString());
      }
    } finally {
      setLoading(false);
    }
  }

  /* ---------- 渲染：额度卡片 ---------- */
  function renderQuota(o) {
    var bytes = o.bytes;
    var limit = o.limit;
    var kpi = document.getElementById(o.kpiId);
    var wrap = document.getElementById(o.wrapId);
    var bar = document.getElementById(o.barId);
    var pctEl = document.getElementById(o.pctId);
    if (bytes == null || limit == null) {
      setText(o.usedId, '—');
      setText(o.limitId, '—');
      setText(o.pctId, '—');
      setText(o.leftId, '—');
      if (bar) bar.style.width = '0%';
      if (kpi) kpi.removeAttribute('data-tone');
      return;
    }
    var used = Number(bytes);
    var lim = Number(limit);
    var pct = lim > 0 ? (used / lim) * 100 : 0;
    var usedText = o.count ? fmtIntNum(used) : fmtBytes(used);
    var limitText = '/ ' + (o.count ? fmtIntNum(lim) : fmtBytes(lim));
    var leftText = o.count ? fmtIntNum(Math.max(0, lim - used)) : fmtBytes(Math.max(0, lim - used));
    setText(o.usedId, usedText);
    setText(o.limitId, limitText);
    setText(o.pctId, fmtPct(pct));
    setText(o.leftId, leftText);
    if (bar) bar.style.width = clampPct(pct) + '%';
    if (kpi) {
      var tone = toneName(pct);
      if (tone) kpi.setAttribute('data-tone', tone);
      else kpi.removeAttribute('data-tone');
    }
    if (wrap) {
      wrap.setAttribute('aria-valuenow', String(Math.round(clampPct(pct) * 10) / 10));
      wrap.setAttribute('aria-valuetext', usedText + ' / ' + limitText.replace(/^\/\s*/, ''));
    }
  }

  /* ---------- 渲染：数据库构成 ---------- */
  function renderSchemas(db) {
    var segs = document.getElementById('donutSegs');
    var legend = document.getElementById('schemaLegend');
    if (!segs || !legend) return;
    clearNode(segs);
    clearNode(legend);
    var total = Number(db.bytes || 0);
    var list = Array.isArray(db.schemas) ? db.schemas : [];
    setText('dbTotal', fmtBytes(total));
    setText('donutUsed', fmtBytes(total));
    if (!total || !list.length) {
      legend.appendChild(el('li', 'empty', '暂无数据'));
      return;
    }
    var C = 2 * Math.PI * 70;
    var offset = 0;
    list.forEach(function (s) {
      var bytes = Number(s.bytes || 0);
      if (bytes <= 0) return;
      var meta = SCHEMA_META[s.name] || { name: s.name, tag: s.name, color: 'var(--chart-6)' };
      var pct = (bytes / total) * 100;
      var frac = bytes / total;

      var seg = document.createElementNS(SVG_NS, 'circle');
      seg.setAttribute('class', 'donut-seg');
      seg.setAttribute('cx', '100');
      seg.setAttribute('cy', '100');
      seg.setAttribute('r', '70');
      seg.style.stroke = meta.color;
      var segLen = Math.max(frac * C - 1.2, Math.min(0.8, frac * C));
      seg.setAttribute('stroke-dasharray', segLen + ' ' + (C - segLen));
      seg.setAttribute('stroke-dashoffset', String(-offset));
      var ttl = document.createElementNS(SVG_NS, 'title');
      ttl.textContent = meta.name + (meta.tag ? '（' + meta.tag + '）' : '') + '：' + fmtBytes(bytes) + ' · ' + fmtLegendPct(pct);
      seg.appendChild(ttl);
      segs.appendChild(seg);
      offset += frac * C;

      var li = el('li');
      var sw = el('span', 'swatch');
      sw.style.background = meta.color;
      li.appendChild(sw);
      li.appendChild(el('span', 'legend-name', meta.name));
      if (meta.tag) li.appendChild(el('span', 'legend-tag', meta.tag));
      li.appendChild(el('span', 'legend-val', fmtBytes(bytes) + ' · ' + fmtLegendPct(pct)));
      li.title = meta.name + (meta.tag ? '（' + meta.tag + '）' : '') + '：' + fmtBytes(bytes);
      legend.appendChild(li);
    });
  }

  /* ---------- 渲染：占用最大的表 ---------- */
  function renderTables(db) {
    var list = document.getElementById('tableList');
    if (!list) return;
    clearNode(list);
    var rows = Array.isArray(db.tables) ? db.tables : [];
    if (!rows.length) {
      list.appendChild(el('li', 'empty', '暂无数据'));
      return;
    }
    var max = Math.max.apply(null, rows.map(function (r) { return Number(r.bytes || 0); }).concat([1]));
    rows.forEach(function (t) {
      var key = t.schema + '.' + t.name;
      var alias = TABLE_ALIAS[key];
      var li = el('li', 'trow');
      var head = el('div', 'trow-head');
      var name = el('span', 'trow-name', alias || t.name);
      head.appendChild(name);
      if (alias) head.appendChild(el('span', 'trow-raw', t.schema === 'public' ? t.name : key));
      var rowText = t.rows == null ? '—' : (t.rowsEstimated ? '≈' : '') + fmtIntNum(t.rows) + ' 行';
      head.appendChild(el('span', 'trow-meta', rowText + ' · ' + fmtBytes(t.bytes)));
      var barWrap = el('div', 'trow-bar');
      var fill = el('span');
      barWrap.appendChild(fill);
      li.appendChild(head);
      li.appendChild(barWrap);
      li.title = key + '\n' + rowText + ' · ' + fmtBytes(t.bytes) + (alias ? '\n中文名：' + alias : '');
      list.appendChild(li);
      var width = clampPct((Number(t.bytes || 0) / max) * 100);
      requestAnimationFrame(function () { fill.style.width = width + '%'; });
    });
  }

  /* ---------- 渲染：账户与运行 ---------- */
  function renderStats(data) {
    var a = data.auth;
    var r = data.runtime;
    setText('authTotal', a ? fmtIntNum(a.totalUsers) : '—');
    setText('authMau', a ? fmtIntNum(a.mau) : '—');
    setText('auth24', a ? fmtIntNum(a.active24h) : '—');
    setText('authNew', a ? fmtIntNum(a.new30d) : '—');
    setText('rtConn', r ? fmtIntNum(r.activeConnections) + ' / ' + fmtIntNum(r.totalConnections) : '—');
    setText('rtUptime', r ? fmtUptime(r.uptimeSeconds) : '—');
    setText('rtVersion', r && r.postgresVersion ? String(r.postgresVersion) : '—');
    setText('rtLast', a && a.lastSignInAt ? fmtShort(a.lastSignInAt) : '—');
  }

  /* ---------- 渲染：接口请求 ---------- */
  var settingsTrigger = null;

  function openSettings(triggerEl) {
    var dlg = document.getElementById('settingsDialog');
    if (!dlg) return;
    var el = triggerEl;
    if (el && el.currentTarget) el = el.currentTarget;
    if (!el || !el.focus) el = document.getElementById('settingsBtn');
    settingsTrigger = el;
    hideHelp(true);
    setTokenError('');
    var input = document.getElementById('tokenInput');
    if (input) input.value = '';
    renderSettingsStatus();
    if (settingsTrigger) settingsTrigger.focus();
    if (!dlg.open) dlg.showModal();
    if (input) input.focus();
  }

  function renderApi(api) {
    var body = document.getElementById('apiBody');
    var sub = document.getElementById('apiSub');
    if (!body) return;
    clearNode(body);

    if (!api || !api.configured) {
      if (sub) sub.textContent = '未连接';
      var empty = el('div', 'api-empty');
      empty.appendChild(icon('i-alert'));
      empty.appendChild(el('span', '', '管理 API 数据还没有准备好，请稍后刷新重试。'));
      body.appendChild(empty);
      return;
    }

    if (api.error) {
      if (sub) sub.textContent = '读取失败';
      var errBox = el('div', 'api-error');
      errBox.appendChild(icon('i-alert'));
      errBox.appendChild(el('span', '', api.error.message || '管理 API 请求失败'));
      body.appendChild(errBox);
      return;
    }

    if (sub) sub.textContent = '近 7 天';
    var totals = api.totals || {};
    var summary = el('div', 'api-summary');
    summary.appendChild(el('strong', '', fmtIntNum(totals.total || 0)));
    summary.appendChild(el('span', '', '次请求'));
    body.appendChild(summary);

    var grid = el('div', 'api-services');
    API_SERVICES.forEach(function (svc) {
      var box = el('div', 'svc');
      var name = el('div', 'svc-name');
      var dot = el('i');
      dot.style.background = svc.color;
      name.appendChild(dot);
      name.appendChild(el('span', '', svc.zh));
      box.appendChild(name);
      box.appendChild(el('div', 'svc-en', svc.en));
      box.appendChild(el('b', '', fmtIntNum(totals[svc.key] || 0)));
      box.title = apiServiceName(svc) + '：' + fmtIntNum(totals[svc.key] || 0) + ' 次';
      grid.appendChild(box);
    });
    body.appendChild(grid);

    var points = Array.isArray(api.points) ? api.points.filter(function (p) { return p && p.t; }) : [];
    if (!points.length) {
      body.appendChild(el('div', 'api-empty', '近 7 天没有请求记录。'));
      return;
    }
    if (points.length <= 1) return;

    var chart = el('div', 'api-chart');
    var max = Math.max.apply(null, points.map(function (p) { return Number(p.total || 0); }).concat([1]));
    var span = new Date(points[points.length - 1].t).getTime() - new Date(points[0].t).getTime();
    var labelStep = Math.ceil(points.length / 7);
    points.forEach(function (p, idx) {
      var col = el('div', 'api-col');
      col.title = fmtDateTime(p.t) + '\n合计 ' + fmtIntNum(p.total || 0) + ' 次\n' +
        API_SERVICES.map(function (svc) {
          return apiServiceName(svc) + ' ' + fmtIntNum(p[svc.key] || 0);
        }).join(' · ');
      var track = el('div', 'api-col-track');
      var bar = el('div', 'api-col-bar');
      track.appendChild(bar);
      var label = el('div', 'api-col-label', idx % labelStep === 0 ? fmtBucket(p.t, span) : '');
      col.appendChild(track);
      col.appendChild(label);
      chart.appendChild(col);
      var height = Math.max(2, (Number(p.total || 0) / max) * 100);
      requestAnimationFrame(function () { bar.style.height = height + '%'; });
    });
    body.appendChild(chart);
  }

  /* ---------- 出站流量 / 最近 30 天趋势 ---------- */
  function trendMetric(key) {
    var data = state.data;
    return data && data.trends && data.trends.metrics ? data.trends.metrics[key] || null : null;
  }

  function fmtTrendValue(value, unit) {
    return unit === 'user' ? fmtIntNum(value) : fmtBytes(value);
  }

  function fmtDateOnly(dateStr) {
    return dateStr ? String(dateStr).slice(5).replace('-', '/') : '—';
  }

  function fmtTrendRange(win) {
    if (!win || !win.start || !win.end) return '';
    var start = String(win.start).slice(0, 10);
    var end = new Date(String(win.end));
    if (!isNaN(end.getTime())) {
      end.setUTCDate(end.getUTCDate() - 1);
      return fmtDateOnly(start) + '–' + fmtDateOnly(end.toISOString().slice(0, 10));
    }
    return fmtDateOnly(start);
  }

  function trendLimitText(key, metric) {
    var limits = (state.data && state.data.limits) || {};
    if (key === 'egress') {
      var u = metric && metric.variants && metric.variants.uncached;
      return '未缓存对照 ' + fmtBytes((u && u.limit) || limits.egressBytes) + '/月';
    }
    if (key === 'db') return '免费额度 ' + fmtBytes((metric && metric.limit) || limits.databaseBytes);
    if (key === 'storage') return '免费额度 ' + fmtBytes((metric && metric.limit) || limits.fileStorageBytes);
    if (key === 'mau') return '免费额度 ' + fmtIntNum((metric && metric.limit) || limits.mau) + ' 人';
    return '';
  }

  function trendTickStep(maxValue, unit) {
    if (!(maxValue > 0)) maxValue = 1;
    var raw = maxValue / 4;
    if (unit === 'user') raw = Math.max(1, raw);
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    var step = nice * mag;
    if (unit === 'user') step = Math.max(1, Math.round(step));
    return step;
  }

  function trendLabelIndices(n, maxLabels) {
    if (n <= 0) return [];
    if (n <= maxLabels) {
      var all = [];
      for (var i = 0; i < n; i++) all.push(i);
      return all;
    }
    var out = [];
    for (var k = 0; k < maxLabels; k++) {
      var idx = Math.round(k * (n - 1) / (maxLabels - 1));
      if (out[out.length - 1] !== idx) out.push(idx);
    }
    return out;
  }

  function renderEgress(trends) {
    var limit = state.data && state.data.limits ? Number(state.data.limits.egressBytes) : 5 * 1024 * 1024 * 1024;
    var metric = trends && trends.metrics ? trends.metrics.egress : null;
    var un = metric && metric.variants ? metric.variants.uncached : null;
    var ca = metric && metric.variants ? metric.variants.cached : null;
    var used = un && un.total != null ? Number(un.total) : null;
    var cached = ca && ca.total != null ? Number(ca.total) : null;
    var estimated = !!(metric && metric.estimated);
    var usedEl = document.getElementById('egressUsed');
    var pctEl = document.getElementById('egressPct');
    var leftEl = document.getElementById('egressLeft');
    renderQuota({
      kpiId: 'kpiEgress',
      wrapId: 'egressBarWrap',
      barId: 'egressBar',
      pctId: 'egressPct',
      usedId: 'egressUsed',
      limitId: 'egressLimit',
      leftId: 'egressLeft',
      bytes: used,
      limit,
      count: false
    });
    var wrap = document.getElementById('egressBarWrap');
    var limitEl = document.getElementById('egressLimit');
    var cachedEl = document.getElementById('egressCached');
    if (used != null) {
      if (estimated) {
        var est = metric.estimate || {};
        if (limitEl) {
          limitEl.textContent = '粗估 ' + (est.days || 0) + ' 天 / ' + fmtBytes(limit) + ' 月额度';
          limitEl.title = '出站粗估：官方请求次数 × 约 1.2 KB/次；非官方 Egress 计量，误差可能数倍，只适合看趋势和数量级，不能用于限额或账单判断。';
        }
        if (usedEl) usedEl.textContent = '≈ ' + fmtBytes(used);
        if (pctEl) pctEl.textContent = '粗估';
        if (leftEl) leftEl.textContent = '—';
        var kpiEl = document.getElementById('kpiEgress');
        if (kpiEl) kpiEl.removeAttribute('data-tone');
        if (wrap) {
          wrap.classList.remove('bar-empty');
          wrap.setAttribute('aria-valuetext', '粗估约 ' + fmtBytes(used) + '（已记录 ' + (est.days || 0) + ' 天，非官方 Egress）');
        }
        if (cachedEl) {
          cachedEl.textContent = '非官方估算';
          cachedEl.title = '按官方请求次数 × 约 1.2 KB/次；非官方 Egress 计量，误差可能数倍。';
        }
      } else {
        if (limitEl) {
          limitEl.textContent = '近 30 天 / ' + fmtBytes(limit) + ' 月额度';
          limitEl.removeAttribute('title');
        }
        if (wrap) {
          wrap.classList.remove('bar-empty');
          wrap.setAttribute('aria-valuetext', fmtBytes(used) + ' / ' + fmtBytes(limit) + '（近 30 天未缓存）');
        }
        if (cachedEl) {
          cachedEl.textContent = cached != null ? '缓存 ' + fmtBytes(cached) : '';
          cachedEl.title = '最近 30 天缓存出站（另计 5 GB/月）';
        }
      }
    } else {
      if (limitEl) {
        limitEl.removeAttribute('title');
        var cardErr = trends && (trends.officialError || trends.error);
        if (trends && trends.configured && cardErr) {
          if (cardErr.code === 'usage-endpoint-unavailable') {
            limitEl.textContent = '官方接口暂未开放';
            limitEl.title = 'Supabase 的组织用量接口（Alpha）当前还没有对你的组织开放；接口请求数据可以正常使用。';
          } else if (cardErr.status === 403) {
            limitEl.textContent = '需要组织级 Token';
          } else {
            limitEl.textContent = '用量读取失败';
          }
        } else {
          limitEl.textContent = '近 30 天 / ' + fmtBytes(limit) + ' 月额度';
        }
      }
      if (wrap) {
        wrap.classList.add('bar-empty');
        wrap.removeAttribute('aria-valuetext');
      }
      if (cachedEl) { cachedEl.textContent = ''; cachedEl.removeAttribute('title'); }
    }
    var link = document.getElementById('egressConsoleLink');
    if (link) {
      var org = trends && trends.org && trends.org.slug ? trends.org.slug : '';
      link.href = org
        ? 'https://supabase.com/dashboard/org/' + encodeURIComponent(org) + '/usage'
        : 'https://supabase.com/dashboard/org/_/usage';
    }
  }

  function trendNoteText(key, metric, mode) {
    var parts = [];
    if (mode === 'weekly') {
      var aggText = metric.aggregation === 'last' ? '每周取当周最后一天的值' : metric.aggregation === 'max' ? '每周取当周最高值' : '每周为当周合计';
      parts.push('按周：每周从周一开始，首尾不足 7 天会标 *；' + aggText + '。');
    } else {
      parts.push('按日：每个点是当天的官方用量（UTC 日期）。');
    }
    if (key === 'egress') parts.push('未缓存对照每月 5 GB，缓存另计 5 GB；账单月准确数值以官方控制台为准。');
    parts.push('图表是官方用量口径，和卡片实时查询的值可能略有差异。');
    return parts.join('');
  }

  function setTrendModeButtons(mode) {
    var daily = document.getElementById('trendDaily');
    var weekly = document.getElementById('trendWeekly');
    var onDaily = mode !== 'weekly';
    if (daily) {
      daily.classList.toggle('is-active', onDaily);
      daily.setAttribute('aria-pressed', onDaily ? 'true' : 'false');
    }
    if (weekly) {
      weekly.classList.toggle('is-active', !onDaily);
      weekly.setAttribute('aria-pressed', onDaily ? 'false' : 'true');
    }
  }

  function setTrendMode(mode) {
    trendState.mode = mode === 'weekly' ? 'weekly' : 'daily';
    setTrendModeButtons(trendState.mode);
    renderTrendView();
  }

  function setTrendError(message, withSettings) {
    var modes = document.getElementById('trendModes');
    if (modes) modes.hidden = true;
    var chart = document.getElementById('trendChart');
    if (chart) chart.hidden = true;
    var legend = document.getElementById('trendLegend');
    if (legend) { legend.hidden = true; clearNode(legend); }
    var note = document.getElementById('trendNote');
    if (note) note.hidden = true;
    var err = document.getElementById('trendError');
    if (!err) return;
    clearNode(err);
    err.appendChild(icon('i-alert'));
    err.appendChild(el('span', 'trend-error-text', message));
    if (withSettings) {
      var btn = el('button', 'btn btn-soft', '打开设置');
      btn.type = 'button';
      btn.addEventListener('click', function () {
        var dlg = document.getElementById('trendDialog');
        trendState.trigger = null;
        if (dlg && dlg.open) dlg.close();
        openSettings(document.getElementById('settingsBtn'));
      });
      err.appendChild(btn);
    }
    err.hidden = false;
  }

  function setTrendSource(text) {
    var node = document.getElementById('trendSource');
    if (!node) return;
    if (text) {
      node.textContent = text;
      node.hidden = false;
    } else {
      node.hidden = true;
      node.textContent = '';
    }
  }

  function selfTrendSourceText(trends, key) {
    var why = trends && trends.officialError && trends.officialError.code === 'usage-endpoint-unavailable'
      ? '官方组织用量接口暂未开放'
      : '官方用量接口当前不可用';
    if (key === 'egress') {
      var egress = trends && trends.metrics ? trends.metrics.egress : null;
      if (egress && egress.estimated) {
        var est = egress.estimate || {};
        var per = est.bytesPerRequest ? (est.bytesPerRequest / 1024).toFixed(1) + ' KB/次' : '约 1.2 KB/次';
        return '数据来源：出站粗估（官方请求次数 × ' + per + '；已有 ' + (est.days || 0) + ' 天；' + (est.shortBasis || '按 2026-12-21 官方账期 Egress 0.073 GB 反推') + '）。非官方计量，误差可能数倍，只适合看趋势和数量级；' + why + '，恢复后自动切回官方用量。';
      }
      return '数据来源：自记录快照（不包含出站流量）。' + why + '，恢复后会自动切回官方用量。';
    }
    var info = trends && trends.selfRecorded;
    var since = info && info.firstDate
      ? '从 ' + info.firstDate + ' 开始，已有 ' + info.days + ' 天'
      : '每天 UTC 00:05 自动采集';
    return '数据来源：自记录快照（' + since + '，每天 UTC 00:05 自动采集）。' + why + '，以下不是 Supabase 官方账单口径；恢复后自动切回官方用量。';
  }

  function selfTrendNoteText(mode) {
    var parts = ['自记录快照：每天 UTC 00:05 左右记录一次，按 UTC 日期展示。'];
    if (mode === 'weekly') parts.push('按周取当周最后一个记录值，首尾不足 7 天会标 *。');
    parts.push('数据来自本站自己的数据库、文件存储和账号统计，不是 Supabase 官方账单口径；官方用量接口恢复后会自动切回官方数据。');
    return parts.join('');
  }

  function egressEstimateNoteText(metric, mode) {
    var est = metric && metric.estimate ? metric.estimate : {};
    var per = est.bytesPerRequest ? (est.bytesPerRequest / 1024).toFixed(1) + ' KB/次' : '约 1.2 KB/次';
    var parts = ['出站粗估 = 官方 usage.api-counts 每日请求次数 × ' + per + '；校准依据：' + (est.basis || '官方账期 Egress 0.073 GB') + ' 与近 7 天完整日请求量反推并取整。'];
    parts.push('图中虚线是同期官方请求次数（右轴，次），仅作参考。');
    if (mode === 'weekly') parts.push('按周：每周为当周请求数换算后的合计，首尾不足 7 天会标 *。');
    parts.push('不是 Supabase 官方 Egress 计量，单次响应大小变化会让误差可能达到数倍；只适合看趋势和数量级，不能用于 5 GB 限额或账单判断。');
    parts.push('已记录 ' + (est.days || 0) + ' 天（' + (est.firstDate || '—') + ' 至 ' + (est.lastDate || '—') + '）；今天的数据可能尚未完整，之后每次打开监控页会补充官方最近 7 天请求数。');
    return parts.join('');
  }

  function drawTrendChart(chartEl, series, mode, unit, label) {
    clearNode(chartEl);
    var width = Math.floor(chartEl.clientWidth || 640);
    if (width < 240) width = 240;
    var narrow = width < 420;
    var height = narrow ? 232 : 268;
    var mLeft = narrow ? 47 : 56;
    var mTop = 12;
    var mBottom = 30;

    var normalized = series.map(function (s) {
      var su = s.unit || unit;
      var isRight = s.axis === 'right';
      return {
        name: s.name,
        color: s.color,
        dash: s.dash || '',
        right: isRight,
        unit: su,
        points: (s.points || []).map(function (p) {
          var d = p.date || p.start || '';
          var value = Number(p.value);
          if (!isFinite(value)) value = 0;
          var title;
          if (mode === 'weekly') {
            title = (p.start || '') + '–' + (p.end || '') + '（' + (p.days || 0) + '天' + (p.partial ? '，不足一周' : '') + '）：' + fmtTrendValue(value, su);
          } else {
            title = (p.date || '') + '：' + fmtTrendValue(value, su);
          }
          return { date: d, value: value, title: title, partial: !!p.partial };
        }).filter(function (p) { return !!p.date; }).sort(function (a, b) { return a.date.localeCompare(b.date); })
      };
    });
    var hasRight = normalized.some(function (s) { return s.right && s.points.length; });
    var mRight = hasRight ? (narrow ? 47 : 56) : 12;
    var plotW = Math.max(40, width - mLeft - mRight);
    var plotH = Math.max(40, height - mTop - mBottom);

    var dateSet = {};
    var maxLeft = 0;
    var maxRight = 0;
    normalized.forEach(function (s) {
      s.points.forEach(function (p) {
        dateSet[p.date] = true;
        if (s.right) { if (p.value > maxRight) maxRight = p.value; }
        else if (p.value > maxLeft) maxLeft = p.value;
      });
    });
    var dates = Object.keys(dateSet).sort();
    var n = dates.length;
    if (!n) {
      chartEl.textContent = '这个指标最近 30 天没有数据。';
      return;
    }
    var tickStep = trendTickStep(maxLeft, unit);
    var yMax = tickStep * 4;
    var rightStep = hasRight ? trendTickStep(maxRight, 'user') : 1;
    var rightYMax = rightStep * 4;
    var xAt = function (i) { return n === 1 ? mLeft + plotW / 2 : mLeft + (i / (n - 1)) * plotW; };
    var yAtLeft = function (value) { return mTop + plotH - (value / yMax) * plotH; };
    var yAtRight = function (value) { return mTop + plotH - (value / rightYMax) * plotH; };
    var yOf = function (s, value) { return s.right ? yAtRight(value) : yAtLeft(value); };
    var dateIndex = {};
    dates.forEach(function (d, i) { dateIndex[d] = i; });

    var svg = svgNode('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      class: 'trend-svg',
      'aria-hidden': 'true',
      focusable: 'false',
      preserveAspectRatio: 'xMidYMid meet'
    });

    for (var t = 0; t <= 4; t++) {
      var yy = yAtLeft(tickStep * t);
      svg.appendChild(svgNode('line', { x1: mLeft, x2: mLeft + plotW, y1: yy, y2: yy, class: 'trend-grid' }));
      var tick = svgNode('text', { x: mLeft - 8, y: yy + 3, class: 'trend-axis', 'text-anchor': 'end' });
      tick.textContent = fmtTrendValue(tickStep * t, unit);
      svg.appendChild(tick);
      if (hasRight) {
        var rt = svgNode('text', {
          x: mLeft + plotW + 8, y: yAtRight(rightStep * t) + 3,
          class: 'trend-axis trend-axis-right', 'text-anchor': 'start'
        });
        rt.textContent = fmtTrendValue(rightStep * t, 'user');
        svg.appendChild(rt);
      }
    }

    var partialByDate = {};
    normalized.forEach(function (s) {
      s.points.forEach(function (p) { if (p.partial) partialByDate[p.date] = true; });
    });
    trendLabelIndices(n, narrow ? 4 : 6).forEach(function (i) {
      var xt = svgNode('text', {
        x: xAt(i),
        y: height - 8,
        class: 'trend-axis',
        'text-anchor': i === 0 ? 'start' : (i === n - 1 ? 'end' : 'middle')
      });
      xt.textContent = fmtDateOnly(dates[i]) + (mode === 'weekly' && partialByDate[dates[i]] ? '*' : '');
      svg.appendChild(xt);
    });

    normalized.forEach(function (s) {
      if (!s.points.length) return;
      var d = s.points.map(function (p) {
        return xAt(dateIndex[p.date]) + ' ' + yOf(s, p.value);
      });
      var path = svgNode('path', {
        d: 'M' + d.join(' L'),
        class: 'trend-line',
        'stroke-width': normalized.length > 1 ? '2' : '2.2'
      });
      path.style.stroke = s.color;
      if (s.dash) path.style.strokeDasharray = s.dash;
      svg.appendChild(path);
      s.points.forEach(function (p) {
        var idx = dateIndex[p.date];
        if (idx == null) return;
        var dot = svgNode('circle', {
          cx: xAt(idx),
          cy: yOf(s, p.value),
          r: normalized.length > 1 ? (n <= 7 ? 2.8 : 2.1) : (n <= 7 ? 3.2 : 2.4),
          class: 'trend-dot'
        });
        dot.style.fill = 'var(--surface)';
        dot.style.stroke = s.color;
        var title = svgNode('title', {});
        title.textContent = p.title;
        dot.appendChild(title);
        svg.appendChild(dot);
      });
    });

    var summary = normalized.filter(function (s) { return s.points.length; }).map(function (s) {
      var vals = s.points.map(function (p) { return p.value; });
      return s.name + '：最新 ' + fmtTrendValue(vals[vals.length - 1], s.unit) + '，最高 ' + fmtTrendValue(Math.max.apply(null, vals), s.unit);
    }).join('；');
    chartEl.setAttribute('aria-label', label + '最近 30 天' + (mode === 'weekly' ? '按周' : '按日') + '趋势图。' + summary);
    chartEl.appendChild(svg);
  }

  function renderTrendView() {
    var dlg = document.getElementById('trendDialog');
    if (!dlg || !dlg.open || !trendState.key) return;
    var key = trendState.key;
    var fb = TREND_FALLBACK[key] || { label: '用量', color: 'var(--chart-1)' };
    var metric = trendMetric(key);
    var data = state.data;
    var trends = data && data.trends;
    var title = document.getElementById('trendTitle');
    var sub = document.getElementById('trendSub');
    var label = metric && metric.label ? metric.label : fb.label;
    if (title) title.textContent = label + ' · 最近 30 天';
    setTrendSource('');
    var consoleLink = document.getElementById('trendConsole');
    if (consoleLink) {
      var org = trends && trends.org && trends.org.slug ? trends.org.slug : '';
      consoleLink.href = org
        ? 'https://supabase.com/dashboard/org/' + encodeURIComponent(org) + '/usage'
        : 'https://supabase.com/dashboard/org/_/usage';
    }
    setTrendModeButtons(trendState.mode);

    if (!data) {
      if (sub) sub.textContent = '最近 30 天';
      setTrendError('正在读取数据，请稍候…', false);
      return;
    }
    if (!trends || !trends.configured) {
      if (sub) sub.textContent = '最近 30 天';
      setTrendError('服务端还没有配置组织级只读 Token，暂时无法查看出站流量和最近 30 天的数据。', false);
      return;
    }
    if (trends.error) {
      if (sub) sub.textContent = '最近 30 天';
      setTrendError(trends.error.message || '读取官方用量失败。', false);
      return;
    }
    var isSelf = trends.source === 'self-recorded';
    if (isSelf) {
      setTrendSource(selfTrendSourceText(trends, key));
      if (!metric) {
        if (sub) sub.textContent = '最近 30 天';
        if (key === 'egress') setTrendError('官方组织用量接口当前不可用；没有可用的出站请求数历史，出站流量无法粗估。接口请求数据仍可正常使用。', false);
        else setTrendError('这个指标最近 30 天没有数据。', false);
        return;
      }
    }
    if (!metric) {
      if (sub) sub.textContent = '最近 30 天';
      setTrendError('这个指标最近 30 天没有数据。', false);
      return;
    }

    var isEstimated = !!(metric && metric.estimated);
    var selfBadge = isEstimated ? (metric.selfSourceLabel || '粗估（非官方）') : '自记录快照';
    var modeKey = trendState.mode === 'weekly' ? 'weekly' : 'daily';
    var series = [];
    if (key === 'egress') {
      var variants = metric.variants || {};
      var uncached = variants.uncached || {};
      if (isEstimated) {
        series.push({ name: '粗估出站（按请求次数）', color: TREND_COLORS.uncached, points: uncached[modeKey] || [] });
        var requestSeries = metric.estimate && metric.estimate.requests ? metric.estimate.requests[modeKey] : null;
        if (requestSeries && requestSeries.length) {
          series.push({ name: '请求次数（右轴）', color: 'var(--chart-2)', points: requestSeries, axis: 'right', unit: 'user', dash: '4 3' });
        }
      } else {
        var cached = variants.cached || {};
        series.push({ name: '未缓存', color: TREND_COLORS.uncached, points: uncached[modeKey] || [] });
        series.push({ name: '已缓存', color: TREND_COLORS.cached, points: cached[modeKey] || [], dash: '4 3' });
      }
    } else {
      series.push({ name: label, color: fb.color, points: metric[modeKey] || [] });
    }
    var hasPoints = series.some(function (s) { return s.points.length > 0; });
    if (!hasPoints) {
      if (sub) sub.textContent = '最近 30 天';
      setTrendError('这个指标最近 30 天没有数据。', false);
      return;
    }

    var range = fmtTrendRange(metric && metric.window ? metric.window : trends.window);
    if (sub) sub.textContent = (range ? range + ' · ' : '') + (isSelf ? selfBadge : trendLimitText(key, metric) + ' · 官方用量');
    var err = document.getElementById('trendError');
    if (err) { err.hidden = true; clearNode(err); }
    var modes = document.getElementById('trendModes');
    if (modes) modes.hidden = false;
    var chart = document.getElementById('trendChart');
    if (chart) chart.hidden = false;
    var legend = document.getElementById('trendLegend');
    if (legend) {
      legend.hidden = series.length < 2;
      clearNode(legend);
      if (series.length > 1) {
        series.forEach(function (s) {
          var item = el('span', 'trend-legend-item');
          var swatch = el('i');
          swatch.style.background = s.dash
            ? 'repeating-linear-gradient(90deg, ' + s.color + ' 0 4px, transparent 4px 7px)'
            : s.color;
          item.appendChild(swatch);
          item.appendChild(el('span', '', s.name + (s.dash ? '（虚线）' : '')));
          legend.appendChild(item);
        });
      }
    }
    var note = document.getElementById('trendNote');
    if (note) {
      note.hidden = false;
      note.textContent = isSelf
        ? (isEstimated ? egressEstimateNoteText(metric, modeKey) : selfTrendNoteText(modeKey))
        : trendNoteText(key, metric, modeKey);
    }
    drawTrendChart(chart, series, modeKey, metric.unit, isSelf ? label + '（' + selfBadge + '）' : label);
  }

  function openTrend(key, trigger) {
    var dlg = document.getElementById('trendDialog');
    if (!dlg) return;
    hideHelp(true);
    trendState.key = key;
    trendState.mode = 'daily';
    trendState.trigger = trigger || null;
    if (!dlg.open) dlg.showModal();
    var panel = dlg.querySelector('.trend-panel');
    if (panel) panel.scrollTop = 0;
    renderTrendView();
    var modes = document.getElementById('trendModes');
    var daily = document.getElementById('trendDaily');
    if (modes && !modes.hidden && daily) daily.focus();
    else {
      var close = document.getElementById('trendClose');
      if (close) close.focus();
    }
  }

  function initTrend() {
    var dlg = document.getElementById('trendDialog');
    if (!dlg) return;
    var closeBtn = document.getElementById('trendClose');
    var doneBtn = document.getElementById('trendDone');
    var dailyBtn = document.getElementById('trendDaily');
    var weeklyBtn = document.getElementById('trendWeekly');
    Array.prototype.forEach.call(document.querySelectorAll('.trend-btn'), function (btn) {
      btn.addEventListener('click', function () {
        openTrend(btn.getAttribute('data-trend'), btn);
      });
    });
    if (closeBtn) closeBtn.addEventListener('click', function () { dlg.close(); });
    if (doneBtn) doneBtn.addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) dlg.close();
    });
    if (dailyBtn) dailyBtn.addEventListener('click', function () { setTrendMode('daily'); });
    if (weeklyBtn) weeklyBtn.addEventListener('click', function () { setTrendMode('weekly'); });
    dlg.addEventListener('close', function () {
      var target = trendState.trigger;
      trendState.trigger = null;
      trendState.key = null;
      trendState.mode = 'daily';
      if (target && target.isConnected) {
        setTimeout(function () { target.focus(); }, 0);
      }
    });
    var resizeTimer = null;
    window.addEventListener('resize', function () {
      if (!dlg.open) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { if (dlg.open) renderTrendView(); }, 120);
    });
  }

  /* ---------- 总渲染 ---------- */
  function render(data) {
    if (!data) return;
    var limits = data.limits || {};
    var db = data.database || {};
    renderQuota({
      kpiId: 'kpiDb',
      wrapId: 'dbBarWrap',
      barId: 'dbBar',
      pctId: 'dbPct',
      usedId: 'dbUsed',
      limitId: 'dbLimit',
      leftId: 'dbLeft',
      bytes: db.bytes,
      limit: limits.databaseBytes,
      count: false
    });
    renderSchemas(db);
    renderTables(db);

    var st = data.storage;
    renderQuota({
      kpiId: 'kpiStorage',
      wrapId: 'storBarWrap',
      barId: 'storBar',
      pctId: 'storPct',
      usedId: 'storUsed',
      limitId: 'storLimit',
      leftId: 'storLeft',
      bytes: st ? st.bytes : null,
      limit: limits.fileStorageBytes,
      count: false
    });
    setText('storObjs', st ? fmtIntNum(st.objects) + ' 个文件' : '');

    renderQuota({
      kpiId: 'kpiMau',
      wrapId: 'mauBarWrap',
      barId: 'mauBar',
      pctId: 'mauPct',
      usedId: 'mauUsed',
      limitId: 'mauLimit',
      leftId: 'mauLeft',
      bytes: data.auth ? data.auth.mau : null,
      limit: limits.mau,
      count: true
    });

    renderStats(data);
    renderApi(data.api);
    renderEgress(data.trends);

    var updatedText = '更新于 ' + fmtDateTime(data.generatedAt);
    setText('updatedAt', updatedText);
    setText('footUpdated', '数据更新于 ' + fmtDateTime(data.generatedAt));

    var trendDlg = document.getElementById('trendDialog');
    if (trendDlg && trendDlg.open) renderTrendView();
  }

  /* ---------- 解释气泡 ---------- */
  var helpPop = null;
  var helpTarget = null;
  var helpCloseTimer = null;

  function hideHelp(immediate) {
    if (helpCloseTimer) { clearTimeout(helpCloseTimer); helpCloseTimer = null; }
    if (helpTarget) {
      helpTarget.setAttribute('aria-expanded', 'false');
      helpTarget.removeAttribute('aria-describedby');
      helpTarget = null;
    }
    if (immediate && helpPop) helpPop.classList.remove('is-open');
  }

  function positionHelp(btn) {
    if (!helpPop || !btn) return;
    var r = btn.getBoundingClientRect();
    var pw = helpPop.offsetWidth;
    var ph = helpPop.offsetHeight;
    var margin = 12;
    var gap = 8;
    var left = r.left + r.width / 2 - pw / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - pw - margin));
    var top = r.bottom + gap;
    if (top + ph > window.innerHeight - margin) top = r.top - gap - ph;
    if (top < margin) top = margin;
    helpPop.style.left = Math.round(left) + 'px';
    helpPop.style.top = Math.round(top) + 'px';
  }

  function showHelp(btn) {
    if (!helpPop || !btn) return;
    if (helpCloseTimer) { clearTimeout(helpCloseTimer); helpCloseTimer = null; }
    if (helpTarget && helpTarget !== btn) {
      helpTarget.setAttribute('aria-expanded', 'false');
      helpTarget.removeAttribute('aria-describedby');
    }
    helpTarget = btn;
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-describedby', 'helpPop');
    helpPop.textContent = HELP[btn.getAttribute('data-help')] || '';
    if (!helpPop.textContent) return;
    helpPop.classList.add('is-open');
    helpPop.style.visibility = 'hidden';
    positionHelp(btn);
    helpPop.style.visibility = '';
  }

  function closeHelpSoon() {
    if (helpCloseTimer) clearTimeout(helpCloseTimer);
    helpCloseTimer = setTimeout(function () {
      if (helpTarget) hideHelp(true);
    }, 140);
  }

  function isHelpNode(node) {
    return !!(node && node.closest && (node.closest('.info-btn') || node.closest('.help-pop')));
  }

  function initHelp() {
    helpPop = el('div', 'help-pop');
    helpPop.id = 'helpPop';
    helpPop.setAttribute('role', 'tooltip');
    document.body.appendChild(helpPop);

    document.querySelectorAll('.info-btn').forEach(function (btn) {
      btn.setAttribute('aria-expanded', 'false');
      btn.type = 'button';
    });

    document.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.info-btn') : null;
      if (btn) {
        e.preventDefault();
        if (helpTarget === btn && helpPop.classList.contains('is-open')) hideHelp(true);
        else showHelp(btn);
        return;
      }
      if (helpTarget && !helpPop.contains(e.target)) hideHelp(true);
    });

    document.addEventListener('pointerover', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      var btn = e.target.closest ? e.target.closest('.info-btn') : null;
      if (btn) showHelp(btn);
      else if (helpPop.contains(e.target) && helpCloseTimer) {
        clearTimeout(helpCloseTimer); helpCloseTimer = null;
      }
    });

    document.addEventListener('pointerout', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      var from = e.target.closest ? e.target.closest('.info-btn') : null;
      var fromPop = helpPop.contains(e.target);
      if (!from && !fromPop) return;
      var to = e.relatedTarget;
      if ((to && to.closest && to.closest('.info-btn') === helpTarget) || (to && helpPop.contains(to))) return;
      closeHelpSoon();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && helpTarget) {
        hideHelp(true);
        if (e.target && e.target.closest && e.target.closest('.info-btn')) e.target.closest('.info-btn').focus();
      }
    });

    window.addEventListener('scroll', function () {
      if (helpTarget) positionHelp(helpTarget);
    }, true);
    window.addEventListener('resize', function () {
      if (helpTarget) positionHelp(helpTarget);
    });
  }

  /* ---------- 主题切换（复用全站 theme.js 逻辑，不另写一套） ---------- */
  function initTheme() {
    var btn = document.getElementById('themeBtn');
    var use = document.getElementById('themeIcon');
    if (!btn || !use) return;
    var theme = window.XSB_THEME;
    function sync() {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      use.setAttribute('href', dark ? '#i-sun' : '#i-moon');
      btn.title = dark ? '切换到浅色' : '切换到深色';
      btn.setAttribute('aria-label', btn.title);
    }
    btn.addEventListener('click', function () {
      if (theme) theme.toggle();
    });
    if (theme && theme.onChange) theme.onChange(sync);
    sync();
  }

  /* ---------- 设置弹窗 ---------- */
  var tokenBusy = false;

  function setTokenError(message) {
    var box = document.getElementById('tokenError');
    if (!box) return;
    if (message) {
      box.textContent = message;
      box.hidden = false;
    } else {
      box.textContent = '';
      box.hidden = true;
    }
  }

  function setTokenBusy(busy) {
    tokenBusy = busy;
    ['tokenInput', 'saveTokenBtn', 'clearTokenBtn'].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.disabled = busy;
    });
    renderSettingsStatus();
  }

  function renderSettingsStatus() {
    var api = state.data && state.data.api;
    var on = !!(api && api.configured);
    var status = document.getElementById('settingsStatus');
    var clearBtn = document.getElementById('clearTokenBtn');
    var saveBtn = document.getElementById('saveTokenBtn');
    var input = document.getElementById('tokenInput');
    if (status) {
      status.textContent = tokenBusy ? '正在验证…' : (on ? '已连接' + (api.hint ? '（' + api.hint + '）' : '') : '未连接');
      status.setAttribute('data-state', on ? 'on' : 'off');
    }
    if (clearBtn) clearBtn.hidden = !on || tokenBusy;
    if (saveBtn) saveBtn.textContent = tokenBusy ? '验证中…' : (on ? '更换并验证' : '保存并验证');
    if (input) input.placeholder = on ? '粘贴新的 Token 以更换' : 'sbp_…';
  }

  async function postConfig(payload) {
    var res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ('保存失败（HTTP ' + res.status + '）'));
    return data;
  }

  function initSettings() {
    var dlg = document.getElementById('settingsDialog');
    var form = document.getElementById('settingsForm');
    var input = document.getElementById('tokenInput');
    var closeBtn = document.getElementById('settingsClose');
    var cancelBtn = document.getElementById('cancelTokenBtn');
    var saveBtn = document.getElementById('saveTokenBtn');
    var clearBtn = document.getElementById('clearTokenBtn');
    var settingsBtn = document.getElementById('settingsBtn');
    if (!dlg || !form || !input) return;

    settingsBtn.addEventListener('click', function () { openSettings(settingsBtn); });
    closeBtn.addEventListener('click', function () { if (!tokenBusy) dlg.close(); });
    cancelBtn.addEventListener('click', function () { if (!tokenBusy) dlg.close(); });
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg && !tokenBusy) dlg.close();
    });
    dlg.addEventListener('close', function () {
      hideHelp(true);
      setTimeout(function () {
        var target = settingsTrigger && settingsTrigger.isConnected ? settingsTrigger : settingsBtn;
        if (target) target.focus();
        settingsTrigger = null;
      }, 0);
    });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (tokenBusy) return;
      var token = input.value.trim();
      if (!token) { setTokenError('请先粘贴 Token。'); input.focus(); return; }
      if (token.indexOf('sbp_') !== 0) { setTokenError('Token 应该以 sbp_ 开头。'); input.focus(); return; }
      setTokenError('');
      setTokenBusy(true);
      try {
        await postConfig({ token: token });
        dlg.close();
        await loadData();
      } catch (err) {
        if (err instanceof TypeError) setTokenError('连不上本地监控服务，请确认本机后台监控服务在运行。');
        else setTokenError(err && err.message ? err.message : '验证失败');
      } finally {
        setTokenBusy(false);
      }
    });

    clearBtn.addEventListener('click', async function () {
      if (tokenBusy) return;
      setTokenError('');
      setTokenBusy(true);
      try {
        await postConfig({ clear: true });
        dlg.close();
        await loadData();
      } catch (err) {
        setTokenError(err instanceof TypeError ? '连不上本地监控服务，请确认本机后台监控服务在运行。' : (err.message || '断开失败'));
      } finally {
        setTokenBusy(false);
      }
    });

    if (saveBtn) saveBtn.disabled = false;
  }

  /* ---------- 启动 ---------- */
  function init() {
    initHelp();
    initTheme();
    initSettings();
    initTrend();

    document.getElementById('refreshBtn').addEventListener('click', function () {
      loadData();
    });
    document.getElementById('retryBtn').addEventListener('click', function () {
      loadData();
    });

    setInterval(function () {
      if (gateState.authed && !document.hidden && !state.loading) loadData();
    }, AUTO_REFRESH_MS);
    document.addEventListener('visibilitychange', function () {
      if (gateState.authed && !document.hidden && !state.loading && Date.now() - state.lastLoadedAt > AUTO_REFRESH_MS) loadData();
    });

    initAuth();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
