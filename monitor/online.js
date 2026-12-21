/* 后端资源监控 · 在线版数据层
 *
 * 页面在 GitHub Pages 上，数据来自 Supabase RPC（仅管理员可执行）。
 * 管理 API 的 PAT 存在 Supabase Vault，浏览器只拿得到聚合后的用量数据。
 * 这里拦截原监控页的 /api/session、/api/usage、/api/config 请求，复用原页面 UI。
 * 不把登录 Token 写进页面、URL 或日志；网站登录态由 ../assets/auth-state.js 管理。
 */
(function () {
  'use strict';

  var SUPA_URL = 'https://xjyovpninpfztldqoddj.supabase.co';
  var SUPA_KEY = 'sb_publishable_uDRHXpUMaX9Wa2WJrqefrA_cK27Qqxl';
  var PROJECT_REF = 'xjyovpninpfztldqoddj';
  var RPC_BASE = SUPA_URL + '/rest/v1/rpc/';
  var TREND_DAYS = 30;
  var LIMITS = {
    databaseBytes: 500 * 1024 * 1024,
    fileStorageBytes: 1024 * 1024 * 1024,
    egressBytes: 5 * 1024 * 1024 * 1024,
    cachedEgressBytes: 5 * 1024 * 1024 * 1024,
    mau: 50000
  };
  var TREND_METERS = [
    { key: 'db', meter: 'database_size', label: '数据库存储', unit: 'byte' },
    { key: 'storage', meter: 'storage_size', label: '文件存储', unit: 'byte' },
    { key: 'mau', meter: 'monthly_active_users', label: '月活用户', unit: 'user' },
    { key: 'egress', meter: 'egress', label: '出站流量', unit: 'byte' }
  ];
  // 出站粗估的校准均值：用户提供的官方账期页面显示 2026-11-24 至 2026-12-24 账期
  // 到 2026-12-21 已用 Egress 0.073 GB（约 28 天）；与官方最近 7 天完整日请求量反推，
  // 每请求约 1.2 KB。它不是官方 Egress 计量，界面必须标「粗估（非官方）」。
  var EGRESS_EST = Object.freeze({
    bytesPerRequest: 1200,
    basis: '2026-12-21 官方账期 Egress 0.073 GB（账期 2026-11-24 至 2026-12-24，已过约 28 天）',
    shortBasis: '按 2026-12-21 官方账期 Egress 0.073 GB 反推'
  });
  var API_COUNT_RECORD_INTERVAL_MS = 5 * 60 * 1000;
  var lastApiCountRecordAt = 0;
  var nativeFetch = window.fetch.bind(window);
  // 仅内存：解析出的组织 + “接口暂未开放”冷却，避免每 60 秒重复打 4 个已知 403 的接口。
  var orgCache = {
    token: '',
    org: null,
    blockedUntil: 0,
    blockedError: null
  };

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function num(v) {
    var n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function redact(text) {
    return String(text == null ? '' : text).replace(/sbp_[A-Za-z0-9_-]+/g, 'sbp_…');
  }

  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  function errFromMessage(message, status, code) {
    var e = new Error(message || '请求失败');
    e.status = status || 0;
    if (code) e.code = code;
    return e;
  }

  /* ---------- 网站登录态与 RPC ---------- */

  async function tokenFromAuth(forceRefresh) {
    var auth = window.XSB_AUTH;
    if (!auth) return '';
    try {
      var st = auth.state();
      if (forceRefresh || st === 'expired') {
        try { await auth.refresh(); } catch (e) { /* 刷新失败按未登录处理 */ }
      }
      if (auth.state() === 'on') return auth.token() || '';
    } catch (e) {}
    return '';
  }

  function rpcErrorMessage(status, data) {
    if (data && typeof data.message === 'string' && data.message) return data.message;
    if (status === 401) return '登录已过期或未登录。';
    if (status === 403) return '仅管理员可用。';
    return '在线监控服务返回 HTTP ' + status;
  }

  async function rpc(name, body, token) {
    var res;
    try {
      res = await nativeFetch(RPC_BASE + name, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'apikey': SUPA_KEY,
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(body || {})
      });
    } catch (e) {
      throw errFromMessage('连不上在线监控服务，请检查网络后重试。', 0, 'network');
    }
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) {}
    if (!res.ok) {
      var err = errFromMessage(redact(rpcErrorMessage(res.status, data)), res.status, data && data.code);
      err.dbCode = data && data.code;
      err.detail = data && (data.details || data.hint);
      throw err;
    }
    return data;
  }

  function isAdminDenied(e) {
    return !!(e && (e.status === 403 || e.dbCode === '42501' || /仅管理员可用/.test(String(e.message || ''))));
  }

  /* ---------- Management API（pg_net 两步：发起 → 轮询结果） ---------- */

  function extractMgmtMessage(poll) {
    var b = poll && poll.body;
    if (b) {
      if (typeof b.message === 'string' && b.message) return b.message;
      if (typeof b.error_description === 'string' && b.error_description) return b.error_description;
      if (typeof b.error === 'string' && b.error) return b.error;
      if (b.error && typeof b.error.description === 'string' && b.error.description) return b.error.description;
      if (b.error && typeof b.error.message === 'string' && b.error.message) return b.error.message;
    }
    if (poll && typeof poll.text === 'string' && poll.text.trim()) return poll.text.slice(0, 500);
    if (poll && typeof poll.error === 'string') return poll.error;
    return '';
  }

  function missingPermissions(poll) {
    var b = poll && poll.body;
    if (!b) return null;
    if (b.missing_permissions) return b.missing_permissions;
    if (b.error && b.error.missing_permissions) return b.error.missing_permissions;
    return null;
  }

  async function mgmtRequest(token, kind, args, stage) {
    var start;
    try {
      start = await rpc('monitor_mgmt_start', { p_kind: kind, p_args: args || {} }, token);
    } catch (e) {
      e.stage = stage;
      throw e;
    }
    if (!start || !start.ok) {
      var se = errFromMessage(redact((start && start.error) || '管理 API 请求失败。'), (start && start.status) || 0);
      se.stage = stage;
      if (/还没有配置管理 API Token/.test(se.message)) se.code = 'server-token-missing';
      throw se;
    }
    var deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      await sleep(250);
      var poll;
      try {
        poll = await rpc('monitor_mgmt_result', { p_request_id: start.requestId }, token);
      } catch (e) {
        e.stage = stage;
        throw e;
      }
      if (!poll) continue;
      if (poll.notFound) {
        var ne = errFromMessage('管理 API 响应已过期，请刷新重试。', 0, 'expired-response');
        ne.stage = stage;
        throw ne;
      }
      if (poll.pending) continue;
      if (poll.ok) return poll.body === null || poll.body === undefined ? {} : poll.body;
      var msg = extractMgmtMessage(poll);
      var pe = errFromMessage(redact(msg || '管理 API 请求失败。'), poll.status || 0);
      pe.stage = stage;
      pe.missing_permissions = missingPermissions(poll);
      if ((poll.timedOut || poll.status === 0) && /timeout|timed out|超时/i.test(msg)) pe.name = 'TimeoutError';
      throw pe;
    }
    var te = errFromMessage('管理 API 请求超时，请稍后重试。', 0);
    te.name = 'TimeoutError';
    te.stage = stage;
    throw te;
  }

  function upstreamDetail(err) {
    if (!err) return '';
    var parts = [];
    if (err.status) parts.push('HTTP ' + err.status);
    if (err.stage) parts.push('阶段 ' + err.stage);
    if (err.orgSlug) parts.push('组织 ' + err.orgSlug);
    if (err.meter) parts.push('meter ' + err.meter);
    if (err.missing_permissions && (!Array.isArray(err.missing_permissions) || err.missing_permissions.length)) {
      parts.push('missing_permissions ' + (Array.isArray(err.missing_permissions) ? err.missing_permissions.join(', ') : String(err.missing_permissions)));
    }
    if (err.message) parts.push('接口原文：' + redact(err.message).slice(0, 300));
    return parts.length ? '（' + parts.join('；') + '）' : '';
  }

  function friendlyMgmtError(err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return { status: 0, message: '管理 API 请求超时，请检查网络后重试。' };
    }
    if (err && err.status === 401) return { status: 401, message: '管理 API Token 无效或已过期，请管理员更新 Supabase Vault 里的 Token。' };
    if (err && err.status === 403) return { status: 403, message: 'Token 缺少 Usage analytics（用量分析）只读权限，或 Resource access 范围不对。' + upstreamDetail(err) };
    if (err && err.status === 429) return { status: 429, message: '管理 API 请求太频繁，请稍后再试。' };
    if (err && !err.status) {
      if (err.code === 'server-token-missing') return { status: 0, message: '服务端还没有配置管理 API Token，请联系管理员。' };
      return { status: 0, message: '连不上 Supabase 管理 API，请检查网络后重试。' };
    }
    var msg = err && err.message ? String(err.message).slice(0, 500) : '管理 API 请求失败';
    return { status: (err && err.status) || 0, message: msg };
  }

  function isUsageEndpointUnavailable(err) {
    if (!err || err.status !== 403 || !err.stage || err.stage.indexOf('usage:') !== 0) return false;
    if (err.missing_permissions && (!Array.isArray(err.missing_permissions) || err.missing_permissions.length)) return false;
    return /not available yet/i.test(String(err.message || ''));
  }

  function friendlyTrendError(err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return { status: 0, message: '管理 API 请求超时，请检查网络后重试。' };
    }
    if (err && err.status === 401) return { status: 401, message: '管理 API Token 无效或已过期，请管理员更新 Supabase Vault 里的 Token。' };
    if (err && err.status === 403) {
      var stage = err.stage || '';
      if (isUsageEndpointUnavailable(err)) {
        return { status: 403, code: 'usage-endpoint-unavailable', message: 'Supabase 的组织用量接口（Alpha）还没有对你的组织开放（接口原文：This endpoint is not available yet.）。这不是 Token 权限问题；出站流量和四项最近 30 天趋势暂时无法读取，接口请求数据仍可正常使用。' + upstreamDetail(err) };
      }
      if (stage === 'organizations') {
        return { status: 403, message: 'Token 缺少 Organizations 只读权限：请把 Token 的 Resource access 选成 Organization，并勾选 Organizations 只读。' + upstreamDetail(err) };
      }
      if (stage === 'org-select') {
        return { status: 403, message: (err.message || 'Token 能看到多个组织，无法确定本项目属于哪个；请让 Token 的 Resource access 只选包含本项目的组织。') + upstreamDetail(err) };
      }
      if (stage.indexOf('usage:') === 0) {
        return { status: 403, message: '组织用量接口返回 403（权限或组织范围被拒绝）：请确认 Resource access 是 Organization、组织正确，并勾选 Organizations、Organization settings、Usage analytics 只读；若都已确认，请看接口诊断。' + upstreamDetail(err) };
      }
      return { status: 403, message: 'Token 缺少组织级只读权限：需要 Organizations、Organization settings、Usage analytics 三项只读权限。' + upstreamDetail(err) };
    }
    if (err && err.status === 404) return { status: 404, message: '管理 API 找不到组织或项目；请确认 Token 选的组织包含本项目。' + upstreamDetail(err) };
    if (err && err.status === 429) return { status: 429, message: '管理 API 请求太频繁，请稍后再试。' };
    if (err && !err.status) {
      if (err.code === 'server-token-missing') return { status: 0, message: '服务端还没有配置管理 API Token，请联系管理员。' };
      return { status: 0, message: '连不上 Supabase 管理 API，请检查网络后重试。' };
    }
    var msg = err && err.message ? String(err.message).slice(0, 500) : '管理 API 请求失败';
    return { status: (err && err.status) || 0, message: msg };
  }

  /* ---------- 项目请求数 ---------- */

  async function fetchApiCountsOnline(token) {
    var json = await mgmtRequest(token, 'api-counts', {}, 'api-counts');
    if (json && json.error && !Array.isArray(json.result)) {
      var raw = json.error.message || json.error;
      throw errFromMessage(redact(typeof raw === 'string' ? raw : '管理 API 返回错误'), 500);
    }
    var parsed = parseApiCounts(json || {});
    await recordApiCountsOnline(token, parsed);
    return parsed;
  }

  // 每次实际写历史前至少相隔 5 分钟；失败的记录会在下次刷新时重试。
  async function recordApiCountsOnline(token, parsed) {
    if (!parsed || !Array.isArray(parsed.points) || !parsed.points.length) return;
    var now = Date.now();
    if (now - lastApiCountRecordAt < API_COUNT_RECORD_INTERVAL_MS) return;
    lastApiCountRecordAt = now;
    var points = parsed.points.map(function (p) {
      return {
        date: String(p.t || '').slice(0, 10),
        rest: Math.round(num(p.rest)),
        auth: Math.round(num(p.auth)),
        storage: Math.round(num(p.storage)),
        realtime: Math.round(num(p.realtime))
      };
    }).filter(function (p) { return /^\d{4}-\d{2}-\d{2}$/.test(p.date); });
    if (!points.length) return;
    try {
      await rpc('monitor_record_api_counts', { p_points: points }, token);
    } catch (e) {
      // 历史写入失败不能拖垮监控主页面；保留上次尝试时间，5 分钟后重试。
    }
  }

  function parseApiCounts(json) {
    var raw = Array.isArray(json.result) ? json.result : [];
    var points = raw.map(function (row) {
      var t = String(row.timestamp || '');
      var date = new Date(t);
      var rest = num(row.total_rest_requests);
      var auth = num(row.total_auth_requests);
      var storage = num(row.total_storage_requests);
      var realtime = num(row.total_realtime_requests);
      return {
        t: isNaN(date.getTime()) ? t : date.toISOString(),
        rest: rest, auth: auth, storage: storage, realtime: realtime,
        total: rest + auth + storage + realtime
      };
    }).filter(function (p) { return p.t; }).sort(function (a, b) { return new Date(a.t) - new Date(b.t); });
    var totals = { rest: 0, auth: 0, storage: 0, realtime: 0, total: 0 };
    points.forEach(function (p) {
      totals.rest += p.rest; totals.auth += p.auth; totals.storage += p.storage; totals.realtime += p.realtime; totals.total += p.total;
    });
    return { points: points, totals: totals };
  }

  /* ---------- 组织用量（出站流量 / 30 天趋势） ---------- */

  function getTrendWindow() {
    var now = new Date();
    var end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    var start = new Date(end.getTime() - TREND_DAYS * 86400000);
    return { start: start.toISOString(), end: end.toISOString() };
  }

  async function fetchOrganizationsOnline(token) {
    var json = await mgmtRequest(token, 'organizations', {}, 'organizations');
    var arr = Array.isArray(json) ? json : (json && Array.isArray(json.data) ? json.data : []);
    return arr.map(function (o) { return { slug: String(o && o.slug || ''), name: String(o && o.name || '') }; })
      .filter(function (o) { return !!o.slug; });
  }

  async function fetchOrgMeterOnline(token, orgSlug, meter, start, end) {
    var json;
    try {
      json = await mgmtRequest(token, 'org-meter', { slug: orgSlug, meter: meter, start_at: start, end_at: end }, 'usage:' + meter);
    } catch (e) {
      if (e && !e.orgSlug) e.orgSlug = orgSlug;
      if (e && !e.meter) e.meter = meter;
      throw e;
    }
    var attrs = json && json.data && json.data.attributes;
    if (!attrs) {
      var err = errFromMessage('用量接口返回格式不正确', 500);
      err.stage = 'usage:' + meter;
      err.orgSlug = orgSlug;
      err.meter = meter;
      throw err;
    }
    return attrs;
  }

  function isOrgCacheFor(token) { return orgCache.token === token; }

  async function resolveOrganizationOnline(token) {
    if (isOrgCacheFor(token) && orgCache.org) return orgCache.org;
    var orgs = await fetchOrganizationsOnline(token);
    if (!orgs.length) {
      var ne = errFromMessage('这个 Token 看不到任何组织；请把 Resource access 选成 Organization，并选中包含本项目的组织。', 403);
      ne.stage = 'organizations';
      throw ne;
    }
    var org = orgs[0];
    if (orgs.length > 1) {
      var win = getTrendWindow();
      var found = null;
      var lastErr = null;
      for (var i = 0; i < orgs.length; i++) {
        var candidate = orgs[i];
        try {
          var attrs = await fetchOrgMeterOnline(token, candidate.slug, 'database_size', win.start, win.end);
          var qty = attrs && attrs.summary ? num(attrs.summary.quantity) : 0;
          if (qty > 0) { found = candidate; break; }
        } catch (e) {
          if (e && e.status === 403) { lastErr = e; continue; }
          if (e && (e.status === 400 || e.status === 404)) continue;
          throw e;
        }
      }
      if (!found) {
        if (lastErr) throw lastErr;
        var se = errFromMessage('Token 能看到多个组织，无法确定本项目属于哪个；请让 Token 的 Resource access 只选包含本项目的组织。', 403);
        se.stage = 'org-select';
        throw se;
      }
      org = found;
    }
    orgCache.token = token;
    orgCache.org = org;
    return org;
  }

  function utcDateKey(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  }

  function startOfUtcWeek(dateStr) {
    var d = new Date(dateStr + 'T00:00:00Z');
    if (isNaN(d.getTime())) return '';
    var day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() - (day - 1));
    return d.toISOString().slice(0, 10);
  }

  function groupUtcWeeks(daily, aggregation) {
    var groups = new Map();
    daily.forEach(function (p) {
      var key = startOfUtcWeek(p.date);
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    });
    return Array.from(groups.values()).sort(function (a, b) {
      return a[0].date.localeCompare(b[0].date);
    }).map(function (items) {
      var value;
      if (aggregation === 'max') {
        value = Math.max.apply(null, items.map(function (p) { return p.value; }));
      } else if (aggregation === 'last') {
        value = items[items.length - 1].value;
      } else {
        value = items.reduce(function (sum, p) { return sum + p.value; }, 0);
      }
      return { start: items[0].date, end: items[items.length - 1].date, value: value, days: items.length, partial: items.length < 7 };
    });
  }

  function normalizeTrendMeter(def, attrs) {
    var buckets = (Array.isArray(attrs.buckets) ? attrs.buckets.slice() : []).sort(function (a, b) {
      return String(a && a.start_at || '').localeCompare(String(b && b.start_at || ''));
    });
    var isEgress = def.key === 'egress';
    var aggregation = ['sum', 'max', 'last'].indexOf(attrs.aggregation) >= 0 ? attrs.aggregation : (isEgress ? 'sum' : 'last');
    var daily = [];
    buckets.forEach(function (b) {
      if (!b) return;
      var date = utcDateKey(b.start_at);
      if (!date) return;
      daily.push({ date: date, value: num(b.quantity) });
    });

    if (!isEgress) {
      return {
        key: def.key, meter: def.meter, label: def.label, unit: def.unit, aggregation: aggregation,
        daily: daily, weekly: groupUtcWeeks(daily, aggregation),
        summary: attrs.summary ? num(attrs.summary.quantity) : (daily.length ? daily[daily.length - 1].value : null)
      };
    }

    var rawVariant = { uncached: [], cached: [] };
    buckets.forEach(function (b) {
      if (!b) return;
      var date = utcDateKey(b.start_at);
      if (!date) return;
      var vmap = {};
      (Array.isArray(b.variants) ? b.variants : []).forEach(function (v) {
        if (v && v.variant) vmap[v.variant] = num(v.quantity);
      });
      var hasVariants = Object.keys(vmap).length > 0;
      rawVariant.uncached.push({ date: date, value: hasVariants ? num(vmap.uncached) : num(b.quantity) });
      rawVariant.cached.push({ date: date, value: hasVariants ? num(vmap.cached) : 0 });
    });
    var summaryVariants = attrs.summary && Array.isArray(attrs.summary.variants) ? attrs.summary.variants : [];
    var variants = {};
    ['uncached', 'cached'].forEach(function (id) {
      var arr = rawVariant[id];
      var summaryQty = summaryVariants.find(function (v) { return v && v.variant === id; });
      variants[id] = {
        id: id, label: id === 'uncached' ? '未缓存' : '已缓存', daily: arr,
        weekly: groupUtcWeeks(arr, aggregation),
        total: summaryQty ? num(summaryQty.quantity) : arr.reduce(function (sum, p) { return sum + p.value; }, 0)
      };
    });
    return { key: def.key, meter: def.meter, label: def.label, unit: def.unit, aggregation: aggregation, variants: variants };
  }

  async function fetchOfficialTrendsOnline(token) {
    if (isOrgCacheFor(token) && orgCache.blockedUntil > Date.now() && orgCache.blockedError) {
      throw orgCache.blockedError;
    }
    try {
      var org = await resolveOrganizationOnline(token);
      var win = getTrendWindow();
      var raw = await Promise.all(TREND_METERS.map(function (def) {
        return fetchOrgMeterOnline(token, org.slug, def.meter, win.start, win.end);
      }));
      var metrics = {};
      TREND_METERS.forEach(function (def, idx) { metrics[def.key] = normalizeTrendMeter(def, raw[idx]); });
      metrics.db.limit = LIMITS.databaseBytes;
      metrics.storage.limit = LIMITS.fileStorageBytes;
      metrics.mau.limit = LIMITS.mau;
      metrics.egress.limit = LIMITS.egressBytes;
      metrics.egress.variants.uncached.limit = LIMITS.egressBytes;
      metrics.egress.variants.cached.limit = LIMITS.cachedEgressBytes;
      orgCache.blockedUntil = 0;
      orgCache.blockedError = null;
      return {
        configured: true, ok: true, org: { slug: org.slug, name: org.name },
        window: { start: win.start, end: win.end, days: TREND_DAYS }, metrics: metrics,
        generatedAt: new Date().toISOString(), error: null
      };
    } catch (e) {
      if (isUsageEndpointUnavailable(e)) {
        orgCache.token = token;
        orgCache.blockedUntil = Date.now() + 10 * 60 * 1000;
        orgCache.blockedError = e;
      }
      throw e;
    }
  }

  var SELF_TREND_METRICS = [
    { key: 'db', field: 'dbBytes', label: '数据库存储', unit: 'byte', limit: LIMITS.databaseBytes },
    { key: 'storage', field: 'storageBytes', label: '文件存储', unit: 'byte', limit: LIMITS.fileStorageBytes },
    { key: 'mau', field: 'mau', label: '月活用户', unit: 'user', limit: LIMITS.mau }
  ];

  // 官方组织用量失败时用本站自记录快照拼成同样的日 / 周结构。
  // 自记录只覆盖数据库、文件存储和月活近似值；出站流量用官方请求数单独粗估（见下）。
  function buildSelfTrends(history, officialError) {
    var rawRows = history && Array.isArray(history.rows) ? history.rows.slice() : [];
    var rows = rawRows.filter(function (r) {
      return r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || ''));
    }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    if (!rows.length) return null;

    var metrics = {};
    SELF_TREND_METRICS.forEach(function (def) {
      var daily = rows.map(function (r) { return { date: String(r.date), value: num(r[def.field]) }; });
      metrics[def.key] = {
        key: def.key,
        meter: 'self_recorded',
        label: def.label,
        unit: def.unit,
        aggregation: 'last',
        daily: daily,
        weekly: groupUtcWeeks(daily, 'last'),
        summary: daily.length ? daily[daily.length - 1].value : null,
        limit: def.limit
      };
    });

    var firstDate = rows[0].date;
    var lastDate = rows[rows.length - 1].date;
    var endDate = new Date(lastDate + 'T00:00:00Z');
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    return {
      configured: true,
      ok: true,
      source: 'self-recorded',
      sourceLabel: '自记录快照',
      error: null,
      officialError: friendlyTrendError(officialError),
      org: officialError && officialError.orgSlug ? { slug: officialError.orgSlug, name: '' } : null,
      window: { start: firstDate + 'T00:00:00Z', end: endDate.toISOString(), days: rows.length },
      metrics: metrics,
      selfRecorded: { days: rows.length, firstDate: firstDate, lastDate: lastDate },
      generatedAt: new Date().toISOString()
    };
  }

  // 出站粗估：官方 usage.api-counts 的每日请求数 × 校准均值（约 1.2 KB/次）。
  // 这是“平均校准”的粗估，不是官方 Egress 字节计量；误差可能数倍，只能看趋势和数量级。
  function buildEstimatedEgress(apiHistory, officialError) {
    var rawRows = apiHistory && Array.isArray(apiHistory.rows) ? apiHistory.rows.slice() : [];
    var rows = rawRows.filter(function (r) {
      return r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || ''));
    }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    if (!rows.length) return null;

    var daily = [];
    var requestDaily = [];
    var totalRequests = 0;
    rows.forEach(function (r) {
      var total = num(r.rest) + num(r.auth) + num(r.storage) + num(r.realtime);
      totalRequests += total;
      daily.push({ date: String(r.date), value: Math.round(total * EGRESS_EST.bytesPerRequest) });
      requestDaily.push({ date: String(r.date), value: total });
    });
    var totalBytes = daily.reduce(function (sum, p) { return sum + p.value; }, 0);
    var weekly = groupUtcWeeks(daily, 'sum');
    var requestWeekly = groupUtcWeeks(requestDaily, 'sum');
    var firstDate = rows[0].date;
    var lastDate = rows[rows.length - 1].date;
    var endDate = new Date(lastDate + 'T00:00:00Z');
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    var variant = { id: 'uncached', label: '粗估出站', daily: daily, weekly: weekly, total: totalBytes, limit: LIMITS.egressBytes };
    return {
      key: 'egress',
      meter: 'estimated_from_api_counts',
      label: '出站流量',
      unit: 'byte',
      aggregation: 'sum',
      estimated: true,
      selfSourceLabel: '粗估（非官方）',
      daily: daily,
      weekly: weekly,
      summary: daily[daily.length - 1].value,
      limit: LIMITS.egressBytes,
      variants: { uncached: variant },
      estimate: {
        bytesPerRequest: EGRESS_EST.bytesPerRequest,
        basis: EGRESS_EST.basis,
        shortBasis: EGRESS_EST.shortBasis,
        days: rows.length,
        firstDate: firstDate,
        lastDate: lastDate,
        totalRequests: totalRequests,
        requests: { daily: requestDaily, weekly: requestWeekly }
      },
      window: { start: firstDate + 'T00:00:00Z', end: endDate.toISOString(), days: rows.length }
    };
  }

  async function fetchSelfTrendsOnline(token, officialError) {
    var settled = await Promise.allSettled([
      rpc('monitor_metric_history', {}, token),
      rpc('monitor_api_count_history', {}, token)
    ]);
    var base = settled[0].status === 'fulfilled' ? buildSelfTrends(settled[0].value, officialError) : null;
    var egress = settled[1].status === 'fulfilled' ? buildEstimatedEgress(settled[1].value, officialError) : null;
    if (base) {
      if (egress) base.metrics.egress = egress;
      return base;
    }
    if (!egress) return null;
    return {
      configured: true, ok: true, source: 'self-recorded', sourceLabel: '自记录快照',
      error: null, officialError: friendlyTrendError(officialError),
      org: officialError && officialError.orgSlug ? { slug: officialError.orgSlug, name: '' } : null,
      window: egress.window, metrics: { egress: egress },
      selfRecorded: { days: 0, firstDate: null, lastDate: null },
      generatedAt: new Date().toISOString()
    };
  }

  async function fetchTrendsOnline(token) {
    try {
      return await fetchOfficialTrendsOnline(token);
    } catch (officialError) {
      var fallback = await fetchSelfTrendsOnline(token, officialError);
      if (fallback) return fallback;
      throw officialError;
    }
  }

  /* ---------- 一次完整快照 ---------- */

  async function usageToken() {
    var token = await tokenFromAuth(false);
    if (!token) throw errFromMessage('登录已过期或未登录。请用管理员账号登录网站后再打开。', 401, 'not-logged-in');
    try {
      var snap = await rpc('monitor_db_snapshot', {}, token);
      return { token: token, snapshot: snap };
    } catch (e) {
      if (e.status === 401) {
        var t2 = await tokenFromAuth(true);
        if (t2) {
          try { return { token: t2, snapshot: await rpc('monitor_db_snapshot', {}, t2) }; }
          catch (e2) { e = e2; }
        }
      }
      throw e;
    }
  }

  /* ---------- 拦截原页面的本地 API 路径 ---------- */

  async function handleUsage() {
    try {
      var got = await usageToken();
      var token = got.token;
      var snapshot = got.snapshot;
      if (!snapshot || !snapshot.database) return jsonResponse({ error: '在线监控服务返回的数据不完整。' }, 502);

      var settled = await Promise.allSettled([
        fetchApiCountsOnline(token),
        fetchTrendsOnline(token)
      ]);
      var api;
      if (settled[0].status === 'fulfilled') {
        api = { configured: true, hint: '由 Supabase Vault 托管', points: settled[0].value.points, totals: settled[0].value.totals, error: null };
      } else {
        api = { configured: true, hint: '由 Supabase Vault 托管', error: friendlyMgmtError(settled[0].reason) };
      }
      var trends;
      if (settled[1].status === 'fulfilled') {
        trends = settled[1].value;
      } else {
        var reason = settled[1].reason;
        trends = {
          configured: true, ok: false, error: friendlyTrendError(reason),
          org: reason && reason.orgSlug ? { slug: reason.orgSlug, name: '' } : null
        };
      }
      return jsonResponse({
        generatedAt: new Date().toISOString(),
        projectRef: PROJECT_REF,
        plan: 'Free',
        limits: LIMITS,
        database: snapshot.database,
        auth: snapshot.auth,
        storage: snapshot.storage,
        runtime: snapshot.runtime,
        api: api,
        trends: trends,
        warnings: snapshot.warnings || [],
        tookMs: snapshot.tookMs || 0
      }, 200);
    } catch (e) {
      if (isAdminDenied(e)) return jsonResponse({ error: '仅管理员可用。请用管理员账号登录网站后重新打开。' }, 401);
      if (e && e.status === 401) return jsonResponse({ error: '登录已过期或未登录。请用管理员账号登录网站后再打开。' }, 401);
      if (e && e.status === 0) return jsonResponse({ error: redact(e.message || '连不上在线监控服务，请检查网络后重试。') }, 503);
      return jsonResponse({ error: '在线监控服务暂时不可用：' + redact(e && e.message || '未知错误') }, 503);
    }
  }

  async function handleSession(method) {
    if (method === 'GET') {
      var token = await tokenFromAuth(false);
      return jsonResponse({ authenticated: !!token }, 200);
    }
    // 在线版直接使用网站 Supabase 登录态；不再接收本机版通过 postMessage 转交的 Token。
    return jsonResponse({ authenticated: false, error: '请先登录网站，再从账号设置页进入后端资源监控。' }, 200);
  }

  window.fetch = function (input, init) {
    var u;
    try {
      var rawUrl = typeof input === 'string' ? input : (input && input.url);
      u = new URL(rawUrl, location.href);
    } catch (e) {
      return nativeFetch(input, init);
    }
    if (u.origin !== location.origin) return nativeFetch(input, init);
    var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (u.pathname === '/api/usage' && method === 'GET') return handleUsage();
    if (u.pathname === '/api/session') return handleSession(method);
    if (u.pathname === '/api/config') {
      return Promise.resolve(jsonResponse({ error: '线上版的管理 API Token 由 Supabase 服务端托管，无需在浏览器里设置。' }, 400));
    }
    return nativeFetch(input, init);
  };

  // 供离线自动化测试直接验证纯函数与错误分类，不对外提供任何数据。
  window.XSB_MONITOR_ONLINE_API = {
    parseApiCounts: parseApiCounts,
    normalizeTrendMeter: normalizeTrendMeter,
    buildSelfTrends: buildSelfTrends,
    buildEstimatedEgress: buildEstimatedEgress,
    EGRESS_EST: EGRESS_EST,
    groupUtcWeeks: groupUtcWeeks,
    getTrendWindow: getTrendWindow,
    friendlyMgmtError: friendlyMgmtError,
    friendlyTrendError: friendlyTrendError,
    isUsageEndpointUnavailable: isUsageEndpointUnavailable
  };
})();
