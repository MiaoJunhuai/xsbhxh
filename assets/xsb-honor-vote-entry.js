/* 由 前端本地测试区/src/entries/honor-vote-entry.ts 构建生成（npm run build:ts），不要手改；改源码后重新构建。 */
"use strict";
(() => {
  // src/lib/honor-results.ts
  function resultsManifestUrl(scriptFile) {
    try {
      const nodes = document.querySelectorAll("script[src]");
      for (let i = 0; i < nodes.length; i++) {
        const s = nodes[i];
        const src = s.getAttribute("src") || "";
        if (!src) continue;
        const clean = src.split("?")[0].split("#")[0];
        const file = clean.substring(clean.lastIndexOf("/") + 1);
        if (file !== scriptFile) continue;
        const abs = new URL(src, location.href);
        return new URL("../honor/results.json", abs).toString();
      }
    } catch (_) {
    }
    return null;
  }
  function periodSet(data) {
    const out = /* @__PURE__ */ new Set();
    const list = data && typeof data === "object" && !Array.isArray(data) ? data.results : null;
    if (!Array.isArray(list)) return out;
    for (const it of list) {
      if (typeof it === "string" && /^\d{4}-\d{2}$/.test(it)) out.add(it);
    }
    return out;
  }
  async function loadPublishedResults(scriptFile, timeoutMs = 2500) {
    const empty = /* @__PURE__ */ new Set();
    const url = resultsManifestUrl(scriptFile);
    if (!url) return empty;
    let ctrl = null;
    try {
      ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    } catch (_) {
      ctrl = null;
    }
    let timer = 0;
    if (ctrl && timeoutMs > 0) {
      timer = window.setTimeout(() => {
        try {
          if (ctrl) ctrl.abort();
        } catch (_) {
        }
      }, timeoutMs);
    }
    try {
      const init = { method: "GET", cache: "no-store", headers: { Accept: "application/json" } };
      if (ctrl) init.signal = ctrl.signal;
      const res = await fetch(url + "?t=" + Date.now(), init);
      if (!res || !res.ok) return empty;
      const data = await res.json();
      return periodSet(data);
    } catch (_) {
      return empty;
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  }

  // src/entries/honor-vote-entry.ts
  var RPC_NAME = "honor_vote_portal";
  var RPC_TIMEOUT_MS = 8e3;
  var REFRESH_MS = 3e4;
  var TICK_MS = 1e3;
  var BEIJING_OFFSET_MS = 8 * 3600 * 1e3;
  var COPY = {
    upcoming: { title: "提名未开启", badge: "未开启", cta: "查看详情" },
    nominating: { title: "提名进行中", badge: "正在进行", cta: "前往提名" },
    collecting: { title: "名单整理中", badge: "整理中", cta: "查看进度" },
    voting: { title: "投票进行中", badge: "正在进行", cta: "前往投票" },
    ended: { title: "投票已结束", badge: "已结束", cta: "查看投票页" }
  };
  function parseMs(value) {
    if (typeof value !== "string" || !value) return null;
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : null;
  }
  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }
  function monthKeyOf(ms) {
    const d = new Date(ms + BEIJING_OFFSET_MS);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1);
  }
  function nextPeriodKey(period) {
    if (!period) return null;
    const m = /^(\d{4})-(\d{2})$/.exec(period);
    if (!m) return null;
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    if (mo < 1 || mo > 12) return null;
    return mo === 12 ? y + 1 + "-01" : y + "-" + pad2(mo + 1);
  }
  function formatPeriodLabel(period) {
    if (typeof period !== "string") return "";
    const m = /^(\d{4})-(\d{2})$/.exec(period);
    if (!m) return "";
    return m[1] + " 年 " + String(parseInt(m[2], 10)) + " 月";
  }
  function formatBeijing(ms) {
    const d = new Date(ms + BEIJING_OFFSET_MS);
    return pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + " " + pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes());
  }
  function formatCountdown(remainingMs) {
    const total = Math.max(0, Math.ceil(remainingMs / 1e3));
    const days = Math.floor(total / 86400);
    const h = Math.floor(total % 86400 / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    const hms = pad2(h) + ":" + pad2(m) + ":" + pad2(s);
    return days > 0 ? "距截止 " + days + " 天 " + hms : "距截止 " + hms;
  }
  function pickPeriod(a, b, fallback) {
    if (typeof a === "string" && a) return a;
    if (typeof b === "string" && b) return b;
    return fallback;
  }
  function authConfig() {
    try {
      const auth = window.XSB_AUTH;
      if (auth && typeof auth.LB_URL === "string" && auth.LB_URL && typeof auth.LB_KEY === "string" && auth.LB_KEY) {
        return { url: auth.LB_URL, key: auth.LB_KEY };
      }
    } catch (_) {
    }
    return null;
  }
  async function callPortal(args) {
    const cfg = authConfig();
    if (!cfg) return { ok: false };
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      if (ctrl) {
        try {
          ctrl.abort();
        } catch (_) {
        }
      }
    }, RPC_TIMEOUT_MS);
    try {
      const init = {
        method: "POST",
        headers: { apikey: cfg.key, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(args || {})
      };
      if (ctrl) init.signal = ctrl.signal;
      const res = await fetch(cfg.url + "/rest/v1/rpc/" + encodeURIComponent(RPC_NAME), init);
      if (!res || !res.ok) return { ok: false };
      const data = await res.json();
      if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false };
      return { ok: true, data };
    } catch (_) {
      void timedOut;
      return { ok: false };
    } finally {
      window.clearTimeout(timer);
    }
  }
  function votingOpen(v) {
    return !!v && (v.is_open === true || v.state === "open");
  }
  async function resolveView() {
    const r0 = await callPortal({});
    if (!r0.ok) return { ok: false };
    const p0 = r0.data;
    const now0 = parseMs(p0.now);
    const month = now0 !== null ? monthKeyOf(now0) : monthKeyOf(Date.now());
    if (p0.voting && votingOpen(p0.voting)) {
      const period2 = pickPeriod(p0.voting.period, p0.selected_period, month);
      return { ok: true, view: { state: "voting", period: period2, deadlineMs: parseMs(p0.voting.ends_at), opensMs: null }, serverNowMs: now0 };
    }
    let p = p0;
    if (p0.selected_period !== month) {
      const r1 = await callPortal({ p_period: month });
      if (!r1.ok) return { ok: false };
      p = r1.data;
    }
    const pNow = parseMs(p.now);
    const serverNowMs = pNow !== null ? pNow : now0;
    const cur = serverNowMs !== null ? monthKeyOf(serverNowMs) : month;
    if (p.voting) {
      const period2 = pickPeriod(p.voting.period, p.selected_period, cur);
      if (votingOpen(p.voting)) {
        return { ok: true, view: { state: "voting", period: period2, deadlineMs: parseMs(p.voting.ends_at), opensMs: null }, serverNowMs };
      }
      if (!await isResultPublished(period2)) {
        return { ok: true, view: { state: "ended", period: period2, deadlineMs: null, opensMs: null }, serverNowMs };
      }
      return resolveNextPeriod(period2, serverNowMs);
    }
    const nom = p.nomination || {};
    const period = pickPeriod(nom.period, p.selected_period, cur);
    if (nom.state === "open") {
      return { ok: true, view: { state: "nominating", period, deadlineMs: parseMs(nom.closes_at), opensMs: parseMs(nom.opens_at) }, serverNowMs };
    }
    if (nom.state === "closed") {
      return { ok: true, view: { state: "collecting", period, deadlineMs: null, opensMs: null }, serverNowMs };
    }
    if (nom.state === "upcoming") {
      if (p0.voting && !votingOpen(p0.voting)) {
        const endedPeriod = pickPeriod(p0.voting.period, p0.selected_period, cur);
        if (!await isResultPublished(endedPeriod)) {
          return { ok: true, view: { state: "ended", period: endedPeriod, deadlineMs: null, opensMs: null }, serverNowMs };
        }
      }
      return { ok: true, view: { state: "upcoming", period, deadlineMs: null, opensMs: parseMs(nom.opens_at) }, serverNowMs };
    }
    return { ok: false };
  }
  async function resolveNextPeriod(period, serverNowMs) {
    const next = nextPeriodKey(period);
    if (!next) return { ok: false };
    const r = await callPortal({ p_period: next });
    if (!r.ok) {
      return { ok: true, view: { state: "upcoming", period: next, deadlineMs: null, opensMs: null }, serverNowMs };
    }
    const q = r.data;
    const qNow = parseMs(q.now);
    const qServerNow = qNow !== null ? qNow : serverNowMs;
    const qnom = q.nomination || {};
    const qPeriod = pickPeriod(qnom.period, q.selected_period, next);
    if (q.voting) {
      const qVotingPeriod = pickPeriod(q.voting.period, q.selected_period, qPeriod);
      if (votingOpen(q.voting)) {
        return { ok: true, view: { state: "voting", period: qVotingPeriod, deadlineMs: parseMs(q.voting.ends_at), opensMs: null }, serverNowMs: qServerNow };
      }
      if (!await isResultPublished(qVotingPeriod)) {
        return { ok: true, view: { state: "ended", period: qVotingPeriod, deadlineMs: null, opensMs: null }, serverNowMs: qServerNow };
      }
      const next2 = nextPeriodKey(next);
      return next2 ? { ok: true, view: { state: "upcoming", period: next2, deadlineMs: null, opensMs: null }, serverNowMs: qServerNow } : { ok: false };
    }
    if (qnom.state === "open") {
      return { ok: true, view: { state: "nominating", period: qPeriod, deadlineMs: parseMs(qnom.closes_at), opensMs: parseMs(qnom.opens_at) }, serverNowMs: qServerNow };
    }
    if (qnom.state === "closed") {
      return { ok: true, view: { state: "collecting", period: qPeriod, deadlineMs: null, opensMs: null }, serverNowMs: qServerNow };
    }
    if (qnom.state === "upcoming") {
      return { ok: true, view: { state: "upcoming", period: qPeriod, deadlineMs: null, opensMs: parseMs(qnom.opens_at) }, serverNowMs: qServerNow };
    }
    return { ok: true, view: { state: "upcoming", period: next, deadlineMs: null, opensMs: null }, serverNowMs };
  }
  async function isResultPublished(period) {
    if (!period) return false;
    try {
      const set = await loadPublishedResults("xsb-honor-vote-entry.js");
      return set.has(period);
    } catch (_) {
      return false;
    }
  }
  function part(root, name) {
    return root.querySelector('[data-hve-part="' + name + '"]');
  }
  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }
  function periodHeading(period) {
    const label = formatPeriodLabel(period);
    return label ? label + " · 荣誉榜月度评选" : "荣誉榜月度评选";
  }
  var SVG_NS = "http://www.w3.org/2000/svg";
  function makeQuietGlyph() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("class", "hve-quiet-glyph");
    const face = document.createElementNS(SVG_NS, "circle");
    face.setAttribute("cx", "12");
    face.setAttribute("cy", "12");
    face.setAttribute("r", "8.4");
    const hands = document.createElementNS(SVG_NS, "path");
    hands.setAttribute("d", "M12 7.4V12l3.1 1.9");
    svg.append(face, hands);
    return svg;
  }
  function ensureQuietGlyph(root) {
    const seal = root.querySelector(".hve-seal");
    if (!seal) return;
    if (seal.querySelector(".hve-quiet-glyph")) return;
    seal.append(makeQuietGlyph());
  }
  function setQuiet(c, quiet) {
    if (quiet) {
      c.root.removeAttribute("href");
      c.root.setAttribute("role", "note");
      c.root.removeAttribute("tabindex");
    } else {
      if (c.href) c.root.setAttribute("href", c.href);
      c.root.removeAttribute("role");
      c.root.removeAttribute("tabindex");
      c.root.removeAttribute("aria-disabled");
    }
  }
  function renderNeutral(c, kind) {
    const loading = kind === "loading";
    setQuiet(c, true);
    c.root.setAttribute("data-state", loading ? "loading" : "error");
    if (loading) c.root.setAttribute("aria-busy", "true");
    else c.root.removeAttribute("aria-busy");
    const shortTitle = "本月评选";
    const hint = loading ? "读取中" : "暂未更新";
    setText(c.refs.eyebrow, "荣誉榜月度评选");
    setText(c.refs.title, shortTitle);
    setText(c.refs.badgeText, hint);
    setText(c.refs.meta, hint);
    setText(c.refs.ctaText, "");
    c.root.setAttribute("aria-label", "荣誉榜月度评选：" + shortTitle + "，" + (loading ? "正在读取" : hint));
    if (!loading && c.announcedKey !== "error") {
      c.announcedKey = "error";
      setText(c.refs.live, "本月评选状态暂时无法获取，稍后会自动重试。");
    }
  }
  function applyView(c, view, serverNowMs) {
    c.lastView = view;
    const copy = COPY[view.state];
    const quiet = view.state === "upcoming";
    setQuiet(c, quiet);
    c.offsetMs = serverNowMs !== null ? serverNowMs - Date.now() : null;
    c.root.setAttribute("data-state", view.state);
    c.root.removeAttribute("aria-busy");
    const dKey = view.state + "|" + (view.period || "") + "|" + (view.deadlineMs === null ? "" : String(view.deadlineMs));
    if (c.deadlineKey !== dKey) {
      c.deadlineKey = dKey;
      c.deadlineFired = false;
    }
    const stageKey = dKey;
    if (quiet) {
      const pl = formatPeriodLabel(view.period);
      const opens = view.opensMs !== null ? formatBeijing(view.opensMs) + " 开始提名" : "";
      setText(c.refs.eyebrow, pl);
      setText(c.refs.title, copy.title);
      setText(c.refs.badgeText, copy.badge);
      setText(c.refs.meta, opens);
      setText(c.refs.ctaText, "");
      const aria = (pl ? pl + " · " : "") + copy.title + (opens ? " · " + opens : "");
      c.root.setAttribute("aria-label", aria);
      if (c.announcedKey !== stageKey) {
        c.announcedKey = stageKey;
        setText(c.refs.live, (pl ? pl + " · " : "") + "荣誉榜月度评选：" + copy.title + (opens ? "，" + opens : "") + "。");
      }
      tick(c);
      return;
    }
    const heading = periodHeading(view.period);
    setText(c.refs.eyebrow, heading);
    setText(c.refs.title, copy.title);
    setText(c.refs.badgeText, copy.badge);
    setText(c.refs.ctaText, copy.cta);
    c.root.setAttribute("aria-label", heading + "：" + copy.title + "，" + copy.cta);
    if (c.announcedKey !== stageKey) {
      c.announcedKey = stageKey;
      setText(c.refs.live, heading + "：" + copy.title + "（" + copy.badge + "），" + copy.cta + "。");
    }
    tick(c);
  }
  function tick(c) {
    const view = c.lastView;
    const meta = c.refs.meta;
    if (!view || !meta) return;
    if (view.state === "nominating" || view.state === "voting") {
      const isVote = view.state === "voting";
      if (view.deadlineMs !== null && c.offsetMs !== null) {
        const left = view.deadlineMs - (Date.now() + c.offsetMs);
        if (left > 0) {
          setText(meta, formatCountdown(left));
          return;
        }
        setText(meta, "距截止 00:00:00");
        if (!c.deadlineFired) {
          c.deadlineFired = true;
          void refresh(c, "deadline");
        }
        return;
      }
      if (view.deadlineMs !== null) {
        setText(meta, (isVote ? "投票截止 " : "提名截止 ") + formatBeijing(view.deadlineMs));
        return;
      }
      setText(meta, isVote ? "投票进行中" : "提名进行中");
      return;
    }
    if (view.state === "upcoming") {
      if (view.opensMs !== null) setText(meta, formatBeijing(view.opensMs) + " 开始提名");
      else setText(meta, "");
      return;
    }
    if (view.state === "collecting") {
      setText(meta, "提名已截止 · 等待发布投票");
      return;
    }
    if (view.state === "ended") {
      setText(meta, "等待公布结果");
      return;
    }
    setText(meta, "");
  }
  function clearRefreshTimer(c) {
    if (c.refreshTimer !== null) {
      window.clearTimeout(c.refreshTimer);
      c.refreshTimer = null;
    }
  }
  function scheduleRefresh(c) {
    if (c.destroyed) return;
    clearRefreshTimer(c);
    c.refreshTimer = window.setTimeout(() => {
      c.refreshTimer = null;
      void refresh(c, "poll");
    }, REFRESH_MS);
  }
  function destroy(c) {
    if (c.destroyed) return;
    c.destroyed = true;
    clearRefreshTimer(c);
    if (c.tickTimer !== null) {
      window.clearInterval(c.tickTimer);
      c.tickTimer = null;
    }
    document.removeEventListener("visibilitychange", c.onVisibility);
    window.removeEventListener("beforeunload", c.onUnload);
    window.removeEventListener("pagehide", c.onUnload);
  }
  async function refresh(c, reason) {
    void reason;
    if (c.destroyed) return;
    if (!c.root.isConnected) {
      destroy(c);
      return;
    }
    if (c.inflight) {
      c.pending = true;
      return;
    }
    c.inflight = true;
    const seq = ++c.seq;
    let result;
    try {
      result = await resolveView();
    } catch (_) {
      result = { ok: false };
    }
    if (c.destroyed) return;
    if (seq !== c.seq) {
      c.inflight = false;
      return;
    }
    if (result.ok && result.view) {
      applyView(c, result.view, result.serverNowMs === void 0 ? null : result.serverNowMs);
    } else if (!c.lastView) {
      renderNeutral(c, "error");
    }
    c.inflight = false;
    scheduleRefresh(c);
    if (c.pending) {
      c.pending = false;
      clearRefreshTimer(c);
      void refresh(c, "pending");
    }
  }
  function mount(root) {
    if (root.getAttribute("data-hve-mounted") === "1") return;
    root.setAttribute("data-hve-mounted", "1");
    const refs = {
      eyebrow: part(root, "eyebrow"),
      title: part(root, "title"),
      badgeText: part(root, "badge-text"),
      meta: part(root, "meta"),
      ctaText: part(root, "cta-text"),
      live: part(root, "live")
    };
    const c = {
      root,
      refs,
      href: root.getAttribute("href") || "vote/index.html",
      lastView: null,
      offsetMs: null,
      deadlineKey: "",
      deadlineFired: false,
      refreshTimer: null,
      tickTimer: null,
      inflight: false,
      pending: false,
      seq: 0,
      destroyed: false,
      announcedKey: null,
      onVisibility: () => {
        if (c.destroyed) return;
        if (document.hidden) return;
        if (c.inflight) {
          c.pending = true;
          return;
        }
        clearRefreshTimer(c);
        void refresh(c, "visible");
      },
      onUnload: () => {
        destroy(c);
      }
    };
    ensureQuietGlyph(root);
    renderNeutral(c, "loading");
    document.addEventListener("visibilitychange", c.onVisibility);
    window.addEventListener("beforeunload", c.onUnload);
    window.addEventListener("pagehide", c.onUnload);
    c.tickTimer = window.setInterval(() => {
      if (c.destroyed) return;
      if (!c.root.isConnected) {
        destroy(c);
        return;
      }
      tick(c);
    }, TICK_MS);
    void refresh(c, "init");
  }
  function boot() {
    const roots = Array.prototype.slice.call(document.querySelectorAll("[data-hv-entry]"));
    if (!roots.length) return;
    for (const root of roots) mount(root);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
