/* 由 前端本地测试区/src/entries/honor-vote.ts 构建生成（npm run build:ts），不要手改；改源码后重新构建。 */
"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };

  // src/lib/honor-vote-api.ts
  function authApi() {
    return window.XSB_AUTH;
  }
  function sessionToken(state2) {
    if (state2 !== "on") return "";
    try {
      return authApi().token() || "";
    } catch (_) {
      return "";
    }
  }
  async function refreshSession() {
    const A = authApi();
    try {
      const ok = await A.refresh();
      return !!ok && A.state() === "on";
    } catch (_) {
      return false;
    }
  }
  var REFRESH_RETRY_GAP = 15e3;
  var lastRefreshAttemptAt = 0;
  async function reviveExpiredSession(A) {
    if (A.state() !== "expired") return;
    const now = Date.now();
    if (now - lastRefreshAttemptAt < REFRESH_RETRY_GAP) return;
    lastRefreshAttemptAt = now;
    await refreshSession();
  }
  async function postRpc(name, args, token) {
    const A = authApi();
    const headers = { apikey: A.LB_KEY, "Content-Type": "application/json" };
    if (token) headers["Authorization"] = "Bearer " + token;
    return fetch(A.LB_URL + "/rest/v1/rpc/" + encodeURIComponent(name), {
      method: "POST",
      headers,
      body: JSON.stringify(args || {})
    });
  }
  function readError(status, data) {
    const d = data && typeof data === "object" ? data : {};
    let msg = "";
    if (typeof d.message === "string") msg = d.message;
    else if (typeof d.msg === "string") msg = d.msg;
    else if (typeof d.error_description === "string") msg = d.error_description;
    else if (typeof d.error === "string") msg = d.error;
    if (!msg) msg = "请求失败（HTTP " + status + "）";
    const e = new Error(msg);
    e.status = status;
    if (typeof d.code === "string") e.code = d.code;
    if (typeof d.hint === "string") e.hint = d.hint;
    return e;
  }
  async function rpc(name, args = {}, requireAuth = false) {
    const A = authApi();
    if (requireAuth) {
      if (A.state() === "expired") await refreshSession();
    } else {
      await reviveExpiredSession(A);
    }
    let token = sessionToken(A.state());
    if (requireAuth && !token) throw new Error("请先登录管理员账号");
    let res;
    try {
      res = await postRpc(name, args, token);
    } catch (_) {
      throw new Error("网络连不上，请检查网络后再试");
    }
    if (res.status === 401 && !requireAuth) {
      const refreshed = token ? await refreshSession() : false;
      try {
        res = await postRpc(name, args, refreshed ? sessionToken(A.state()) : "");
      } catch (_) {
        throw new Error("网络连不上，请检查网络后再试");
      }
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (_) {
      }
    }
    if (!res.ok) throw readError(res.status, data);
    if (requireAuth && (res.status === 401 || typeof data === "string" && data === "")) {
      throw new Error("登录状态已失效，请重新登录");
    }
    return data;
  }
  function errText(e) {
    if (e instanceof Error && e.message) return e.message;
    if (typeof e === "string" && e) return e;
    return "操作没有成功，请稍后再试";
  }
  var CATEGORY_META = [
    { key: "leader", name: "最佳团长" },
    { key: "healer", name: "最佳奶妈" },
    { key: "buddy", name: "最佳打卡搭子" }
  ];
  function categoryName(key) {
    const hit = CATEGORY_META.find((c) => c.key === key);
    return hit ? hit.name : key;
  }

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

  // src/entries/honor-vote.ts
  var CATEGORY_KEYS = ["leader", "healer", "buddy"];
  var GUEST_NICK_KEY = "xsbhxh_hv_guest_nick";
  var REASON_MAX = 100;
  var NICK_MAX = 20;
  var REASON_OVER_MSG = "最多 100 字，请删减后再提交";
  var CTRL_RE = /[\u0000-\u001f\u007f]/;
  var PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  var ASSET_BASE = "../../assets/honor/vote-avatars/";
  var MANIFEST_URL = ASSET_BASE + "manifest.js";
  var PLACEHOLDER_URL = ASSET_BASE + "placeholder.svg";
  var HONOR_RETURN_URL = "../2026-11.html";
  var ADMIN_URL = "manage.html";
  var SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
  var ICONS = {
    trophy: "<svg " + SVG_ATTRS + '><path d="M8 3h8v6a4 4 0 0 1-8 0V3Z"/><path d="M8 5H5v2a3 3 0 0 0 3 3M16 5h3v2a3 3 0 0 1-3 3"/><path d="M12 13v4M9 20h6M10 17h4v3h-4Z"/></svg>',
    arrowLeft: "<svg " + SVG_ATTRS + '><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
    sliders: "<svg " + SVG_ATTRS + '><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
    plus: "<svg " + SVG_ATTRS + '><path d="M12 5v14M5 12h14"/></svg>',
    pencil: "<svg " + SVG_ATTRS + '><path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3Z"/><path d="M13.5 8.5l2 2"/></svg>',
    undo: "<svg " + SVG_ATTRS + '><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
    refresh: "<svg " + SVG_ATTRS + '><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/></svg>',
    close: "<svg " + SVG_ATTRS + '><path d="M6 6l12 12M18 6 6 18"/></svg>',
    check: "<svg " + SVG_ATTRS + '><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    lock: "<svg " + SVG_ATTRS + '><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    calendar: "<svg " + SVG_ATTRS + '><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
    hourglass: "<svg " + SVG_ATTRS + '><path d="M7 3h10M7 21h10M8 3c0 4 1.5 6 4 9-2.5 3-4 5-4 9M16 3c0 4-1.5 6-4 9 2.5 3 4 5 4 9"/></svg>',
    flag: "<svg " + SVG_ATTRS + '><path d="M5 21V4"/><path d="M5 5c4-2 8 2 14 0v9c-6 2-10-2-14 0"/></svg>',
    info: "<svg " + SVG_ATTRS + '><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    alert: "<svg " + SVG_ATTRS + '><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/></svg>',
    user: "<svg " + SVG_ATTRS + '><circle cx="12" cy="8.2" r="3.7"/><path d="M4.8 20a7.4 7.4 0 0 1 14.4 0"/></svg>',
    dot: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4.2"/></svg>',
    ring: "<svg " + SVG_ATTRS + '><circle cx="12" cy="12" r="4.6"/></svg>',
    diamond: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2.8 21.2 12 12 21.2 2.8 12Z"/></svg>'
  };
  function icon(name) {
    const tpl = document.createElement("template");
    tpl.innerHTML = ICONS[name];
    return tpl.content.firstElementChild;
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== void 0) node.textContent = text;
    return node;
  }
  function span(text, className) {
    return el("span", className, text);
  }
  function recordOf(make) {
    return { leader: make(), healer: make(), buddy: make() };
  }
  function isCategoryKey(v) {
    return v === "leader" || v === "healer" || v === "buddy";
  }
  function intText(v) {
    return typeof v === "number" && Number.isFinite(v) ? String(v) : "—";
  }
  function numText(v) {
    return typeof v === "number" && Number.isFinite(v) ? String(v) : "—";
  }
  function isNomFull(nc) {
    return !!nc && typeof nc.remaining === "number" && nc.remaining <= 0;
  }
  function shanghaiDate(iso) {
    if (typeof iso !== "string" || !iso) return null;
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return null;
    const d = new Date(t + 8 * 3600 * 1e3);
    const p = (n) => n < 10 ? "0" + n : String(n);
    return { y: d.getUTCFullYear(), mo: p(d.getUTCMonth() + 1), d: p(d.getUTCDate()), hh: p(d.getUTCHours()), mm: p(d.getUTCMinutes()) };
  }
  function fmtFull(iso) {
    const p = shanghaiDate(iso);
    return p ? p.y + " 年 " + Number(p.mo) + " 月 " + Number(p.d) + " 日 " + p.hh + ":" + p.mm : "";
  }
  function fmtShort(iso) {
    const p = shanghaiDate(iso);
    return p ? p.mo + "-" + p.d + " " + p.hh + ":" + p.mm : "";
  }
  function fmtPeriod(period) {
    if (typeof period !== "string") return "";
    const m = /^(\d{4})-(\d{2})$/.exec(period);
    return m ? m[1] + " 年 " + Number(m[2]) + " 月" : period;
  }
  var state = {
    phase: "loading",
    portal: null,
    resultPublished: false,
    loadError: "",
    pendingNotice: "",
    requestedPeriod: "",
    currentCategory: "leader",
    epoch: 0,
    loadSeq: 0,
    nomDrafts: recordOf(() => ""),
    nomErrors: recordOf(() => ""),
    nomBusy: {},
    ballotDrafts: {},
    voteErrors: {},
    pickTips: {},
    casting: {},
    guestNick: "",
    authKey: "",
    modal: null,
    booted: false
  };
  var appEl = null;
  var placeholderInfo = { url: null, width: 96, height: 110 };
  var modalRefs = null;
  var toastWrap = null;
  var toastNode = null;
  var toastTimer = 0;
  function ensureToastWrap() {
    if (toastWrap && toastWrap.isConnected) return;
    toastWrap = el("div", "vv-toast-wrap");
    document.body.append(toastWrap);
  }
  function clearToast() {
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = 0;
    }
    if (toastNode) {
      toastNode.remove();
      toastNode = null;
    }
  }
  function toast(message, kind = "ok") {
    ensureToastWrap();
    if (!toastWrap) return;
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = 0;
    }
    if (toastNode) {
      toastNode.remove();
      toastNode = null;
    }
    const node = el("div", "vv-toast" + (kind === "error" ? " is-error" : ""), message);
    node.setAttribute("role", kind === "error" ? "alert" : "status");
    toastWrap.append(node);
    toastNode = node;
    toastTimer = window.setTimeout(() => {
      if (toastNode === node) {
        node.remove();
        toastNode = null;
      }
      toastTimer = 0;
    }, kind === "error" ? 5200 : 3200);
  }
  function fetchWithTimeout(url, init, ms) {
    let ctrl = null;
    try {
      ctrl = new AbortController();
    } catch (_) {
      ctrl = null;
    }
    const opts = __spreadValues({}, init);
    if (ctrl) opts.signal = ctrl.signal;
    let timer = 0;
    const timeout = new Promise((_, reject) => {
      timer = window.setTimeout(() => {
        if (ctrl) {
          try {
            ctrl.abort();
          } catch (_2) {
          }
        }
        reject(new Error("timeout"));
      }, ms);
    });
    return Promise.race([fetch(url, opts), timeout]).finally(() => window.clearTimeout(timer));
  }
  function parseSvgSize(text) {
    const fallback = { width: 96, height: 110 };
    try {
      const doc = new DOMParser().parseFromString(text, "image/svg+xml");
      const root = doc.documentElement;
      if (!root || root.nodeName.toLowerCase() !== "svg") return fallback;
      const wAttr = parseFloat(root.getAttribute("width") || "");
      const hAttr = parseFloat(root.getAttribute("height") || "");
      if (Number.isFinite(wAttr) && wAttr > 0 && Number.isFinite(hAttr) && hAttr > 0) return { width: wAttr, height: hAttr };
      const vb = (root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
      if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { width: vb[2], height: vb[3] };
    } catch (_) {
    }
    return fallback;
  }
  async function probePlaceholder() {
    try {
      const res = await fetchWithTimeout(PLACEHOLDER_URL, { cache: "force-cache" }, 2500);
      if (!res.ok) return;
      const text = await res.text();
      if (text.indexOf("<svg") < 0) return;
      const size = parseSvgSize(text);
      placeholderInfo = { url: PLACEHOLDER_URL, width: size.width, height: size.height };
    } catch (_) {
    }
  }
  async function ensureManifest() {
    const w = window;
    if (w.XSB_VOTE_AVATARS && typeof w.XSB_VOTE_AVATARS === "object") return;
    try {
      const res = await fetchWithTimeout(MANIFEST_URL, { cache: "force-cache" }, 2500);
      if (!res.ok) return;
      const text = await res.text();
      if (text.indexOf("XSB_VOTE_AVATARS") < 0) return;
      await new Promise((resolve) => {
        const s = document.createElement("script");
        s.src = MANIFEST_URL;
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => resolve();
        document.head.append(s);
      });
    } catch (_) {
    }
  }
  async function prepareAssets() {
    await Promise.all([ensureManifest(), probePlaceholder()]);
  }
  var assetsReadyPromise = null;
  function ensureAssetsReady() {
    if (!assetsReadyPromise) {
      assetsReadyPromise = prepareAssets().catch(() => {
      });
    }
    return assetsReadyPromise;
  }
  function normalizeVoteName(name) {
    try {
      return name.normalize("NFC").trim();
    } catch (_) {
      return (name || "").trim();
    }
  }
  function manifestEntry(name, period) {
    const w = window;
    const mf = w.XSB_VOTE_AVATARS;
    if (!mf || typeof mf !== "object") return null;
    const pick = (bag) => {
      if (!bag || typeof bag !== "object") return null;
      const raw = bag[normalizeVoteName(name)];
      if (!raw || typeof raw !== "object") return null;
      const obj = raw;
      const file = typeof obj.file === "string" ? obj.file : "";
      const width = typeof obj.width === "number" && Number.isFinite(obj.width) && obj.width > 0 ? obj.width : 0;
      const height = typeof obj.height === "number" && Number.isFinite(obj.height) && obj.height > 0 ? obj.height : 0;
      if (!file || !width || !height) return null;
      return { file, width, height };
    };
    const p = typeof period === "string" ? period : "";
    const periods = mf.periods;
    if (p && periods && typeof periods === "object" && Object.prototype.hasOwnProperty.call(periods, p)) {
      return pick(periods[p]);
    }
    return pick(mf.images);
  }
  function inlinePlaceholderSvg() {
    const wrap = document.createElement("template");
    wrap.innerHTML = '<svg class="hv-ph-inline" xmlns="http://www.w3.org/2000/svg" width="96" height="110" viewBox="0 0 96 110" preserveAspectRatio="xMidYMax meet" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="4" width="88" height="102" rx="14"/><circle cx="48" cy="41" r="13.5"/><path d="M25 86c3-13 12-20 23-20s20 7 23 20"/><path d="M48 74l3.4 4.6-3.4 5-3.4-5Z" fill="currentColor" stroke="none"/></svg>';
    return wrap.content.firstElementChild;
  }
  function buildPlaceholder() {
    const info = placeholderInfo;
    if (info.url) {
      const img = document.createElement("img");
      img.className = "hv-art-ph";
      img.alt = "";
      img.draggable = false;
      img.width = info.width;
      img.height = info.height;
      img.src = info.url;
      img.addEventListener("error", () => {
        const parent = img.parentElement;
        if (parent) parent.replaceChildren(inlinePlaceholderSvg());
      }, { once: true });
      return img;
    }
    return inlinePlaceholderSvg();
  }
  function buildPixelImage(name, naturalScale = true, period = "") {
    const entry = manifestEntry(name, period);
    if (!entry) return null;
    const img = document.createElement("img");
    img.alt = "";
    img.draggable = false;
    img.className = "hv-pixel";
    img.width = entry.width;
    img.height = entry.height;
    if (naturalScale) {
      const dpr = window.devicePixelRatio && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      const m = Math.max(1, Math.round(dpr));
      const cssUnit = m / dpr;
      img.style.width = entry.width * cssUnit + "px";
      img.style.height = entry.height * cssUnit + "px";
    }
    img.src = ASSET_BASE + encodeURIComponent(entry.file);
    return img;
  }
  function buildAvatar(name, containerClass, period = "") {
    const box = el("div", "hv-art " + containerClass);
    const img = buildPixelImage(name, true, period);
    if (img) {
      img.addEventListener("error", () => {
        box.replaceChildren(buildPlaceholder());
      }, { once: true });
      box.append(img);
    } else {
      box.append(buildPlaceholder());
    }
    return box;
  }
  function buildChoiceAvatar(name, period = "") {
    const box = el("div", "hv-cand-art");
    const img = buildPixelImage(name, false, period);
    if (img) {
      img.addEventListener("error", () => {
        box.replaceChildren(buildPlaceholder());
      }, { once: true });
      box.append(img);
    } else {
      box.append(buildPlaceholder());
    }
    return box;
  }
  function readGuestNick() {
    try {
      return window.localStorage.getItem(GUEST_NICK_KEY) || "";
    } catch (_) {
      return "";
    }
  }
  function saveGuestNick(nick) {
    try {
      window.localStorage.setItem(GUEST_NICK_KEY, nick);
    } catch (_) {
    }
  }
  function getAuth() {
    return window.XSB_AUTH;
  }
  function authKeyNow() {
    try {
      const A = getAuth();
      if (!A || typeof A.state !== "function") return "none";
      const st = A.state();
      if (st !== "on") return st;
      let uid = "";
      try {
        if (typeof A.uid === "function") uid = A.uid() || "";
      } catch (_) {
        uid = "";
      }
      if (!uid) uid = (A.token() || "").slice(-12);
      return st + ":" + uid;
    } catch (_) {
      return "err";
    }
  }
  function handleAuthChange() {
    if (!state.booted) return;
    const next = authKeyNow();
    if (next === state.authKey) return;
    state.authKey = next;
    onIdentityChanged();
  }
  function onIdentityChanged() {
    if (state.modal) closeModal(false);
    state.epoch++;
    state.nomDrafts = recordOf(() => "");
    state.nomErrors = recordOf(() => "");
    state.nomBusy = {};
    state.ballotDrafts = {};
    state.voteErrors = {};
    state.pickTips = {};
    state.casting = {};
    state.currentCategory = "leader";
    state.guestNick = readGuestNick();
    state.pendingNotice = "";
    state.portal = null;
    state.loadError = "";
    state.phase = "loading";
    clearToast();
    renderApp();
    void loadPortal({ showLoading: false });
  }
  function viewModeOf(portal) {
    if (portal.voting) return "vote";
    if (portal.nomination.state === "open") return "nom-open";
    if (portal.nomination.state === "upcoming") return "nom-upcoming";
    return "nom-closed";
  }
  function votingIsOpen(voting) {
    return voting.is_open === true && voting.state === "open";
  }
  function maxPicksOf(cat) {
    const n = cat.max_picks;
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  function nomCategoryOf(nom, key) {
    const list = Array.isArray(nom.categories) ? nom.categories : [];
    for (const c of list) {
      if (c && c.key === key) return c;
    }
    return null;
  }
  function ensureBallotDraft(key) {
    let d = state.ballotDrafts[key];
    if (!d) {
      d = { selected: [], mode: "project", projectReason: "", projectAnon: false, candReasons: {}, candAnon: {} };
      state.ballotDrafts[key] = d;
    }
    if (!Array.isArray(d.selected)) d.selected = [];
    if (!d.candReasons || typeof d.candReasons !== "object") d.candReasons = {};
    if (!d.candAnon || typeof d.candAnon !== "object") d.candAnon = {};
    return d;
  }
  function errsOf(key) {
    let e = state.voteErrors[key];
    if (!e) {
      e = {};
      state.voteErrors[key] = e;
    }
    return e;
  }
  function selectedCandidates(cat, draft) {
    const cands = Array.isArray(cat.candidates) ? cat.candidates : [];
    return cands.filter((c) => draft.selected.indexOf(c.id) >= 0);
  }
  function isPortalShape(v) {
    if (!v || typeof v !== "object") return false;
    const o = v;
    return !!o["nomination"] && typeof o["nomination"] === "object" && !!o["actor"] && typeof o["actor"] === "object";
  }
  async function loadPortal(opts = {}) {
    const seq = ++state.loadSeq;
    const period = state.requestedPeriod;
    const args = {};
    if (period) args["p_period"] = period;
    const assetsReady = ensureAssetsReady();
    const rpcPromise = rpc("honor_vote_portal", args);
    if (opts.showLoading) {
      state.phase = "loading";
      state.loadError = "";
      renderApp();
    }
    let data = null;
    let error = "";
    try {
      const result = await rpcPromise;
      if (seq !== state.loadSeq) return { ok: false, error: "" };
      if (isPortalShape(result)) {
        await assetsReady;
        if (seq !== state.loadSeq) return { ok: false, error: "" };
        data = result;
      } else {
        error = "页面数据格式不正确，请稍后重试";
      }
    } catch (e) {
      if (seq !== state.loadSeq) return { ok: false, error: "" };
      error = errText(e);
    }
    if (error || !data) {
      const msg = error || "页面数据格式不正确，请稍后重试";
      if (opts.keepOnError) return { ok: false, error: msg };
      state.phase = "error";
      state.loadError = msg;
      state.portal = null;
      renderApp();
      return { ok: false, error: msg };
    }
    if (data.voting && !votingIsOpen(data.voting)) {
      const published = await loadPublishedResults("xsb-honor-vote.js");
      if (seq !== state.loadSeq) return { ok: false, error: "" };
      state.resultPublished = published.has(data.voting.period);
    } else {
      state.resultPublished = false;
    }
    applyPortal(data, opts.focus);
    return { ok: true, error: "" };
  }
  function applyPortal(data, focus) {
    if (!Array.isArray(data.periods)) data.periods = [];
    if (!Array.isArray(data.nomination.categories)) data.nomination.categories = [];
    if (data.voting) {
      if (!Array.isArray(data.voting.categories)) data.voting.categories = [];
      for (const c of data.voting.categories) {
        if (!Array.isArray(c.candidates)) c.candidates = [];
      }
    }
    const mode = viewModeOf(data);
    const voting = data.voting;
    const castableOf = (k) => {
      if (!voting) return null;
      const cat = voting.categories.find((c) => c.key === k);
      return cat && !cat.has_voted && votingIsOpen(voting) ? cat : null;
    };
    if (mode === "vote") {
      const wasVote = state.portal !== null && state.portal.voting !== null;
      state.nomDrafts = recordOf(() => "");
      state.nomErrors = recordOf(() => "");
      state.nomBusy = {};
      for (const k of Object.keys(state.ballotDrafts)) {
        const cat = castableOf(k);
        if (!cat) {
          delete state.ballotDrafts[k];
          delete state.voteErrors[k];
          delete state.pickTips[k];
          continue;
        }
        const draft = state.ballotDrafts[k];
        if (!draft) continue;
        const ids = new Set(cat.candidates.map((c) => c.id));
        draft.selected = draft.selected.filter((id) => ids.has(id));
        const keepReason = {};
        const keepAnon = {};
        for (const c of cat.candidates) {
          if (typeof draft.candReasons[c.id] === "string") keepReason[c.id] = draft.candReasons[c.id];
          if (draft.candAnon[c.id] === true) keepAnon[c.id] = true;
        }
        draft.candReasons = keepReason;
        draft.candAnon = keepAnon;
      }
      for (const k of Object.keys(state.voteErrors)) {
        if (!castableOf(k)) delete state.voteErrors[k];
      }
      for (const k of Object.keys(state.pickTips)) {
        if (!castableOf(k)) delete state.pickTips[k];
      }
      const keys = voting ? voting.categories.map((c) => c.key) : [];
      if (!wasVote || keys.indexOf(state.currentCategory) < 0) state.currentCategory = keys.length ? keys[0] : "leader";
    } else {
      state.ballotDrafts = {};
      state.voteErrors = {};
      state.pickTips = {};
      state.casting = {};
      state.nomBusy = {};
      if (mode === "nom-open") {
        if (CATEGORY_KEYS.indexOf(state.currentCategory) < 0) state.currentCategory = "leader";
      } else {
        state.nomDrafts = recordOf(() => "");
        state.nomErrors = recordOf(() => "");
      }
    }
    state.portal = data;
    state.phase = "ready";
    state.loadError = "";
    state.pendingNotice = "";
    validateModal();
    renderApp(focus);
  }
  function focusInApp(selector) {
    if (!appEl || !selector) return false;
    let node = null;
    try {
      node = appEl.querySelector(selector);
    } catch (_) {
      node = null;
    }
    if (node instanceof HTMLElement) {
      try {
        node.focus();
        return document.activeElement === node;
      } catch (_) {
        return false;
      }
    }
    return false;
  }
  function renderLoading() {
    const wrap = el("div", "hv-loading-wrap");
    wrap.setAttribute("data-hv-skeleton", "");
    wrap.setAttribute("aria-busy", "true");
    const sk = el("div", "hv-skeleton");
    sk.setAttribute("aria-hidden", "true");
    const back = el("div", "hv-sk-backrow");
    back.append(el("span", "hv-sk-line hv-sk-line--back"));
    sk.append(back);
    const hero = el("div", "vv-hero hv-sk-hero");
    const crest = el("span", "hv-sk-crest");
    crest.append(icon("trophy"));
    hero.append(crest);
    hero.append(el("span", "hv-sk-bar hv-sk-bar--eyebrow"));
    hero.append(el("span", "hv-sk-bar hv-sk-bar--period"));
    hero.append(el("span", "hv-sk-bar hv-sk-bar--title"));
    const rule = el("span", "hv-sk-rule");
    rule.append(el("span", "hv-sk-rule-line"), el("i"), el("span", "hv-sk-rule-line hv-sk-rule-line--r"));
    hero.append(rule);
    hero.append(el("span", "hv-sk-bar hv-sk-bar--state"));
    hero.append(el("span", "hv-sk-bar hv-sk-bar--meta"));
    sk.append(hero);
    const tabs = el("div", "hv-sk-tabs");
    for (let i = 0; i < 3; i++) {
      const tab = el("div", i === 0 ? "hv-sk-tab hv-sk-tab--on" : "hv-sk-tab");
      tab.append(el("span", "hv-sk-bar hv-sk-bar--tabname"), el("span", "hv-sk-bar hv-sk-bar--tabstate"));
      tabs.append(tab);
    }
    sk.append(tabs);
    const card = el("div", "hv-sk-card");
    const head = el("div", "hv-sk-card-head");
    head.append(el("span", "hv-sk-bar hv-sk-bar--h2"));
    const stats = el("span", "hv-sk-stats");
    stats.append(el("span", "hv-sk-bar hv-sk-bar--stat"), el("span", "hv-sk-bar hv-sk-bar--stat hv-sk-bar--stat-s"));
    head.append(stats);
    card.append(head);
    card.append(el("div", "hv-sk-divider"));
    const rows = el("div", "hv-sk-rows");
    const kinds = ["a", "b", "c", "d"];
    for (let i = 0; i < kinds.length; i++) {
      const row = el("div", "hv-sk-row");
      row.append(el("span", "hv-sk-dot"), el("span", "hv-sk-bar hv-sk-bar--row hv-sk-bar--row-" + kinds[i]), el("span", "hv-sk-bar hv-sk-bar--tail"));
      rows.append(row);
    }
    card.append(rows);
    sk.append(card);
    wrap.append(sk);
    const status = el("p", "vv-sr", "正在加载提名与投票页面…");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.setAttribute("aria-atomic", "true");
    wrap.append(status);
    return wrap;
  }
  function renderErrorView() {
    const frag = document.createDocumentFragment();
    const row = el("div", "vv-backrow");
    row.append(backLink());
    frag.append(row);
    const card = el("div", "vv-card hv-empty-card hv-error-card");
    const ic = el("div", "hv-empty-icon");
    ic.setAttribute("aria-hidden", "true");
    ic.append(icon("alert"));
    card.append(ic);
    card.append(el("h1", "hv-empty-title", "页面没有加载出来"));
    if (state.pendingNotice) {
      const okNote = el("p", "hv-pending-note", state.pendingNotice);
      okNote.setAttribute("role", "status");
      card.append(okNote);
    }
    const desc = el("p", "hv-empty-desc", state.loadError || "请稍后再试。");
    card.append(desc);
    const actions = el("div", "hv-empty-actions");
    const retry = el("button", "vv-btn vv-btn--primary");
    retry.type = "button";
    retry.append(icon("refresh"), span("重试"));
    retry.addEventListener("click", () => {
      void loadPortal({ showLoading: true });
    });
    actions.append(retry);
    if (state.requestedPeriod) {
      const cur = el("button", "vv-btn vv-btn--outline");
      cur.type = "button";
      cur.append(icon("calendar"), span("查看当前期"));
      cur.addEventListener("click", () => {
        state.requestedPeriod = "";
        try {
          const u = new URL(location.href);
          u.searchParams.delete("period");
          history.replaceState(null, "", u.toString());
        } catch (_) {
        }
        void loadPortal({ showLoading: true });
      });
      actions.append(cur);
    }
    card.append(actions);
    frag.append(card);
    return frag;
  }
  function backLink() {
    const a = el("a", "vv-back");
    a.href = HONOR_RETURN_URL;
    a.append(icon("arrowLeft"), span("往期荣誉榜"));
    return a;
  }
  function renderBackRow(portal) {
    const row = el("div", "vv-backrow");
    row.append(backLink());
    if (portal.actor.is_admin === true) {
      const admin = el("a", "vv-btn vv-btn--outline vv-btn--small hv-admin-link");
      admin.href = ADMIN_URL;
      admin.append(icon("sliders"), span("管理后台"));
      row.append(admin);
    }
    return row;
  }
  function stageOf(portal) {
    return portal.voting ? "vote" : "nominate";
  }
  function setDocumentTitle(portal) {
    const site = "新手保护联盟";
    if (!portal) {
      document.title = "荣誉榜 · " + site;
      return;
    }
    const stage = stageOf(portal) === "vote" ? "投票" : "提名";
    const period = fmtPeriod(portal.selected_period);
    document.title = period ? stage + " · " + period + " · " + site : stage + " · " + site;
  }
  function heroStateInfo(portal) {
    if (portal.voting) {
      const open = portal.voting.state === "open";
      return { stage: "vote", key: open ? "open" : "ended", text: open ? "投票进行中" : "投票已结束" };
    }
    const nom = portal.nomination.state;
    if (nom === "open") return { stage: "nominate", key: "open", text: "提名进行中" };
    if (nom === "upcoming") return { stage: "nominate", key: "upcoming", text: "提名尚未开始" };
    return { stage: "nominate", key: "closed", text: "提名已截止 · 名单整理中" };
  }
  function heroMetaText(portal) {
    const voting = portal.voting;
    const nom = portal.nomination;
    if (voting) {
      const t2 = fmtShort(voting.ends_at);
      if (!t2) return "";
      return voting.state === "open" ? "投票截止 " + t2 + "（北京时间）" : "投票已于 " + t2 + " 结束（北京时间）";
    }
    if (nom.state === "open") {
      const t2 = fmtShort(nom.closes_at);
      return t2 ? "提名截止 " + t2 + "（北京时间）" : "";
    }
    if (nom.state === "upcoming") {
      const o = fmtShort(nom.opens_at);
      const c = fmtShort(nom.closes_at);
      if (o && c) return "提名开始 " + o + " · 截止 " + c + "（北京时间）";
      if (o) return "提名开始 " + o + "（北京时间）";
      return "";
    }
    const t = fmtShort(nom.closes_at);
    return t ? "提名已于 " + t + " 截止（北京时间）" : "";
  }
  function renderHero(portal) {
    const hero = el("header", "vv-hero hv-hero");
    const crest = el("div", "vv-hero-crest");
    crest.setAttribute("aria-hidden", "true");
    crest.append(icon("trophy"));
    hero.append(crest);
    hero.append(el("p", "vv-hero-eyebrow", "新手保护联盟 · 荣誉榜"));
    hero.append(el("p", "vv-hero-period", fmtPeriod(portal.selected_period)));
    hero.append(el("h1", "vv-hero-title", stageOf(portal) === "vote" ? "投票" : "提名"));
    const rule = el("div", "vv-hero-rule");
    rule.setAttribute("aria-hidden", "true");
    rule.append(el("span"), el("i"), el("span"));
    hero.append(rule);
    const info = heroStateInfo(portal);
    const stateEl = el("p", "hv-hero-state");
    stateEl.id = "hv-hero-status";
    stateEl.setAttribute("data-stage", info.stage);
    stateEl.setAttribute("data-state", info.key);
    const dot = el("span", "hv-hero-state-dot");
    dot.setAttribute("aria-hidden", "true");
    stateEl.append(dot, span(info.text, "hv-hero-state-text"));
    hero.append(stateEl);
    const meta = heroMetaText(portal);
    if (meta) hero.append(el("p", "vv-hero-meta", meta));
    return hero;
  }
  function renderPeriods(portal) {
    const list = Array.isArray(portal.periods) ? portal.periods : [];
    if (list.length <= 1) return null;
    const nav = el("nav", "hv-periods");
    nav.setAttribute("aria-label", "切换期次");
    for (const p of list) {
      if (!p || typeof p.period !== "string") continue;
      const btn = el("button", "hv-period", fmtPeriod(p.period));
      btn.type = "button";
      if (p.period === portal.selected_period) btn.setAttribute("aria-current", "true");
      btn.addEventListener("click", () => {
        choosePeriod(p.period);
      });
      nav.append(btn);
    }
    return nav;
  }
  function choosePeriod(period) {
    const portal = state.portal;
    if (!portal || period === portal.selected_period) return;
    state.requestedPeriod = period;
    try {
      const u = new URL(location.href);
      u.searchParams.set("period", period);
      history.replaceState(null, "", u.toString());
    } catch (_) {
    }
    if (state.modal) closeModal(false);
    state.epoch++;
    state.nomDrafts = recordOf(() => "");
    state.nomErrors = recordOf(() => "");
    state.nomBusy = {};
    state.ballotDrafts = {};
    state.voteErrors = {};
    state.pickTips = {};
    state.casting = {};
    state.pendingNotice = "";
    state.currentCategory = "leader";
    clearToast();
    void loadPortal({ showLoading: true });
  }
  function renderApp(focusSelector) {
    if (!appEl) return;
    closePopover(false);
    if (state.phase === "loading") {
      setDocumentTitle(null);
      if (!appEl.querySelector("[data-hv-skeleton]")) appEl.replaceChildren(renderLoading());
      return;
    }
    if (state.phase === "error" || !state.portal) {
      setDocumentTitle(null);
      appEl.replaceChildren(renderErrorView());
      return;
    }
    const portal = state.portal;
    setDocumentTitle(portal);
    const frag = document.createDocumentFragment();
    frag.append(renderBackRow(portal));
    frag.append(renderHero(portal));
    const periodsEl = renderPeriods(portal);
    if (periodsEl) frag.append(periodsEl);
    frag.append(renderStage(portal));
    appEl.replaceChildren(frag);
    if (focusSelector) focusInApp(focusSelector);
  }
  function panelShell(key) {
    const p = el("section", "hv-panel");
    p.id = "hv-panel-" + key;
    p.setAttribute("role", "tabpanel");
    p.setAttribute("aria-labelledby", "hv-tab-" + key);
    return p;
  }
  function emptyStateCard(iconName, title, desc, extraClass) {
    const card = el("section", "vv-card hv-empty-card" + (extraClass ? " " + extraClass : ""));
    const ic = el("div", "hv-empty-icon");
    ic.setAttribute("aria-hidden", "true");
    ic.append(icon(iconName));
    card.append(ic);
    card.append(el("h2", "hv-empty-title", title));
    if (desc) card.append(el("p", "hv-empty-desc", desc));
    return card;
  }
  function renderNomEmpty(portal, kind) {
    const nom = portal.nomination;
    if (kind === "upcoming") {
      const when = fmtFull(nom.opens_at);
      const desc = when ? "本期提名将于 " + when + "（北京时间）开始。" : "本期提名尚未开始，请稍后再来。";
      return emptyStateCard("calendar", "提名尚未开始", desc);
    }
    return emptyStateCard("hourglass", "本期提名已截止", "名单整理中，等待刀个刀发布投票。");
  }
  function tabStatusOf(portal, mode, key) {
    if (mode === "vote") {
      const voting = portal.voting;
      if (!voting) return null;
      const c = Array.isArray(voting.categories) ? voting.categories.find((x) => x && x.key === key) : void 0;
      if (!c || typeof c.has_voted !== "boolean") return null;
      const voted = c.has_voted === true;
      if (votingIsOpen(voting)) return voted ? { text: "已投", tone: "done" } : { text: "待投票", tone: "wait" };
      if (voting.state === "ended") return voted ? { text: "已投", tone: "done" } : { text: "未投", tone: "off" };
      return voted ? { text: "已投", tone: "done" } : null;
    }
    const nc = nomCategoryOf(portal.nomination, key);
    if (!nc) return null;
    const usedNum = typeof nc.used === "number" && Number.isFinite(nc.used) ? nc.used : null;
    const limitNum = typeof nc.limit === "number" && Number.isFinite(nc.limit) && nc.limit > 0 ? nc.limit : null;
    if (usedNum === null || limitNum === null) return null;
    if (usedNum >= limitNum || nc.remaining === 0) return { text: "已满 " + usedNum + "/" + limitNum, tone: "full" };
    if (usedNum > 0) return { text: "已提名 " + usedNum + "/" + limitNum, tone: "doing" };
    return { text: "待提名 0/" + limitNum, tone: "wait" };
  }
  function renderStage(portal) {
    const mode = viewModeOf(portal);
    const stage = el("section", "hv-stage");
    stage.setAttribute("aria-label", mode === "vote" ? "荣誉榜投票" : "荣誉榜提名");
    if (mode === "nom-upcoming") {
      stage.append(renderNomEmpty(portal, "upcoming"));
      return stage;
    }
    if (mode === "nom-closed") {
      stage.append(renderNomEmpty(portal, "closed"));
      return stage;
    }
    let keys;
    let labelOf;
    let ariaLabel;
    if (mode === "vote") {
      const cats = portal.voting ? portal.voting.categories : [];
      keys = cats.map((c) => c.key).filter(isCategoryKey);
      labelOf = (k) => {
        const c = cats.find((x) => x.key === k);
        return c && typeof c.name === "string" && c.name ? c.name : categoryName(k);
      };
      ariaLabel = "按项目切换投票";
    } else {
      keys = CATEGORY_KEYS.slice();
      labelOf = (k) => {
        const nc = nomCategoryOf(portal.nomination, k);
        return nc && typeof nc.name === "string" && nc.name ? nc.name : categoryName(k);
      };
      ariaLabel = "按项目切换提名";
    }
    if (!keys.length) {
      stage.append(emptyStateCard("flag", "暂时没有可查看的项目", "请稍后刷新页面再试。"));
      return stage;
    }
    if (keys.indexOf(state.currentCategory) < 0) state.currentCategory = keys[0];
    const statusMode = mode === "vote" ? "vote" : "nom-open";
    const tablist = el("div", "vv-tabs hv-tabs");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", ariaLabel);
    for (const key of keys) {
      const selected = key === state.currentCategory;
      const tab = el("button", "vv-tab hv-tab");
      tab.type = "button";
      tab.id = "hv-tab-" + key;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.setAttribute("aria-controls", "hv-panel-" + key);
      tab.tabIndex = selected ? 0 : -1;
      tab.append(span(labelOf(key), "hv-tab-label"));
      const status = tabStatusOf(portal, statusMode, key);
      if (status) {
        const st = el("span", "hv-tab-state hv-tab-state--" + status.tone);
        if (status.tone === "done") {
          const flag = el("span", "hv-tab-flag");
          flag.setAttribute("aria-hidden", "true");
          flag.append(icon("check"));
          st.append(flag);
        } else {
          const ic = el("span", "hv-tab-state-icon");
          ic.setAttribute("aria-hidden", "true");
          ic.append(icon(status.tone === "full" ? "lock" : status.tone === "doing" ? "dot" : "ring"));
          st.append(ic);
        }
        st.append(span(status.text, "hv-tab-state-text"));
        tab.append(st);
      }
      const mark = el("span", "hv-tab-mark");
      mark.setAttribute("aria-hidden", "true");
      mark.append(icon("diamond"));
      tab.append(mark);
      tab.addEventListener("click", () => {
        activateCategory(key, false);
      });
      tab.addEventListener("keydown", (ev) => {
        onTabKeydown(ev, keys, key);
      });
      tablist.append(tab);
    }
    const host = el("div", "hv-panel-host");
    host.append(renderPanel(portal));
    stage.append(tablist, host);
    return stage;
  }
  function onTabKeydown(ev, keys, current) {
    const idx = keys.indexOf(current);
    let next = -1;
    if (ev.key === "ArrowRight" || ev.key === "ArrowDown") next = (idx + 1) % keys.length;
    else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") next = (idx - 1 + keys.length) % keys.length;
    else if (ev.key === "Home") next = 0;
    else if (ev.key === "End") next = keys.length - 1;
    if (next < 0) return;
    ev.preventDefault();
    activateCategory(keys[next], true);
  }
  function focusTabButton(key) {
    if (!appEl) return;
    const tab = appEl.querySelector("#hv-tab-" + key);
    if (tab) {
      try {
        tab.focus();
      } catch (_) {
      }
    }
  }
  function activateCategory(key, focusTab) {
    const portal = state.portal;
    if (!portal) return;
    if (state.currentCategory === key) {
      if (focusTab) focusTabButton(key);
      return;
    }
    state.currentCategory = key;
    if (appEl) {
      const tabs = appEl.querySelectorAll(".hv-tab");
      tabs.forEach((node) => {
        const t = node;
        const on = t.id === "hv-tab-" + key;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
      });
      const host = appEl.querySelector(".hv-panel-host");
      if (host) host.replaceChildren(renderPanel(portal));
    }
    if (focusTab) focusTabButton(key);
  }
  function renderPanel(portal) {
    const mode = viewModeOf(portal);
    if (mode === "vote") return renderVotePanel(portal);
    if (mode === "nom-open") return renderNominatePanel(portal);
    return renderNomEmpty(portal, mode === "nom-upcoming" ? "upcoming" : "closed");
  }
  function remountCurrentPanel() {
    const portal = state.portal;
    if (!portal || !appEl) return;
    const host = appEl.querySelector(".hv-panel-host");
    if (!host) return;
    host.replaceChildren(renderPanel(portal));
  }
  function validateNominee(raw) {
    const trimmed = raw.trim();
    if (trimmed === "") return "请填写要提名的昵称";
    if (CTRL_RE.test(raw)) return "昵称不能包含换行或控制字符";
    if (Array.from(trimmed).length > NICK_MAX) return "昵称最多 " + NICK_MAX + " 个字";
    return "";
  }
  function strongNum(text) {
    const b = el("b");
    b.textContent = text;
    return b;
  }
  function fillNomButton(btn, busy, full) {
    btn.disabled = busy || full;
    btn.replaceChildren(icon("plus"), span(busy ? "提交中…" : "提名"));
  }
  function setNomFormError(msg) {
    const root = appEl ? appEl.querySelector('[data-hv-err="nom"]') : null;
    if (!root) return;
    const t = root.querySelector("[data-hv-msg]");
    if (msg) {
      if (t) t.textContent = msg;
      root.hidden = false;
    } else {
      if (t) t.textContent = "";
      root.hidden = true;
    }
  }
  function syncNomUi(key) {
    if (!appEl) return;
    const form = appEl.querySelector(".hv-nom-form");
    if (!form) return;
    const busy = !!state.nomBusy[key];
    const input = form.querySelector("input.vv-input");
    const btn = form.querySelector('button[type="submit"]');
    if (input) input.disabled = busy;
    if (btn) fillNomButton(btn, busy, false);
  }
  function renderMine(key, entries) {
    const wrap = el("div", "hv-mine");
    const head = el("div", "hv-mine-head");
    head.append(el("h3", "hv-mine-title", "我的提名"));
    head.append(el("span", "hv-mine-sub", entries.length + " 条"));
    wrap.append(head);
    if (!entries.length) {
      wrap.append(el("p", "hv-mine-empty", "还没有你的提名"));
      return wrap;
    }
    const list = el("ul", "hv-mine-list");
    list.setAttribute("aria-label", categoryName(key) + "我的提名");
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const li = el("li", "hv-mine-item");
      const nm = el("span", "hv-mine-name");
      nm.textContent = entry.nominee;
      const acts = el("span", "hv-mine-actions");
      const edit = el("button", "vv-btn hv-mine-btn");
      edit.type = "button";
      edit.append(icon("pencil"), span("修改"));
      edit.addEventListener("click", () => {
        openEditModal(entry, edit);
      });
      const wd = el("button", "vv-btn hv-mine-btn hv-withdraw");
      wd.type = "button";
      wd.append(icon("undo"), span("撤回"));
      wd.addEventListener("click", () => {
        openWithdrawModal(entry, wd);
      });
      acts.append(edit, wd);
      li.append(nm, acts);
      list.append(li);
    }
    wrap.append(list);
    return wrap;
  }
  function othersFrom(nc) {
    const others = [];
    const all = nc && Array.isArray(nc.all_entries) ? nc.all_entries : [];
    for (const e of all) {
      if (e && e.is_mine === false && typeof e.nominee === "string") others.push(e.nominee);
    }
    return others;
  }
  function renderAllBlock(nc, projectLabel) {
    const others = othersFrom(nc);
    const wrap = el("div", "hv-all");
    const head = el("div", "hv-all-head");
    head.append(el("h3", "hv-all-title", "大家的提名"));
    head.append(el("span", "hv-all-count", others.length + " 人"));
    wrap.append(head);
    if (!others.length) {
      wrap.append(el("p", "vv-help hv-all-empty", "还没有其他人的提名"));
      return wrap;
    }
    const list = el("ul", "hv-all-list");
    list.setAttribute("aria-label", projectLabel + "大家的提名（只读参考）");
    for (const nominee of others) {
      const li = el("li", "hv-all-name");
      li.textContent = nominee;
      list.append(li);
    }
    wrap.append(list);
    return wrap;
  }
  function renderNominatePanel(portal) {
    const nom = portal.nomination;
    const key = state.currentCategory;
    const panel = panelShell(key);
    const nc = nomCategoryOf(nom, key);
    const name = nc && nc.name ? nc.name : categoryName(key);
    const entries = nc && Array.isArray(nc.entries) ? nc.entries : [];
    const limit = nc && typeof nc.limit === "number" ? nc.limit : null;
    const used = nc && typeof nc.used === "number" ? nc.used : null;
    const remaining = nc && typeof nc.remaining === "number" ? nc.remaining : null;
    const full = isNomFull(nc);
    const busy = !!state.nomBusy[key];
    const err = state.nomErrors[key] || "";
    const draft = state.nomDrafts[key] || "";
    const card = el("div", "vv-card hv-nom-card");
    const head = el("div", "hv-card-head");
    const titleWrap = el("div", "hv-title-wrap");
    titleWrap.append(el("h2", "vv-section-title", name));
    titleWrap.append(infoButton("提名规则", buildNominationRules));
    head.append(titleWrap);
    const quota = el("div", "hv-quota");
    quota.setAttribute("role", "group");
    quota.setAttribute("aria-label", "本项目名额");
    const q1 = el("span", "hv-quota-item");
    q1.append("已用 ", strongNum(used !== null ? String(used) : "—"), " / " + (limit !== null ? String(limit) : "—"));
    const q2 = el("span", "hv-quota-item");
    q2.append("剩余 ", strongNum(remaining !== null ? String(remaining) : "—"));
    quota.append(q1, q2);
    head.append(quota);
    card.append(head);
    const existing = el("div", "hv-existing");
    existing.append(renderAllBlock(nc, name));
    existing.append(renderMine(key, entries));
    card.append(existing);
    card.append(el("hr", "vv-divider hv-nom-divider"));
    if (full) {
      const fullWrap = el("div", "hv-nom-form hv-nom-full");
      fullWrap.setAttribute("role", "status");
      const line = el("p", "hv-full-note");
      line.append(icon("info"), span("名额已用完，可修改或撤回已有提名"));
      fullWrap.append(line);
      card.append(fullWrap);
      panel.append(card);
      return panel;
    }
    const addHead = el("div", "hv-add-head");
    addHead.append(el("h3", "hv-add-title", "新增提名"));
    card.append(addHead);
    const form = el("form", "hv-nom-form");
    form.noValidate = true;
    const label = el("label", "vv-sr");
    label.htmlFor = "hv-nom-input";
    label.textContent = "提名昵称";
    const row = el("div", "vv-input-row hv-nom-row");
    const input = el("input", "vv-input");
    input.id = "hv-nom-input";
    input.type = "text";
    input.name = "nominee";
    input.autocomplete = "off";
    input.placeholder = "输入昵称，1～20 个字";
    input.value = draft;
    input.disabled = busy;
    input.setAttribute("aria-describedby", "hv-nom-err");
    if (err) input.setAttribute("aria-invalid", "true");
    const btn = el("button", "vv-btn vv-btn--primary hv-nom-btn");
    btn.type = "submit";
    fillNomButton(btn, busy, false);
    row.append(input, btn);
    form.append(label, row);
    const errNoteEls = errNote();
    errNoteEls.root.id = "hv-nom-err";
    errNoteEls.root.setAttribute("data-hv-err", "nom");
    errNoteEls.text.textContent = err;
    errNoteEls.root.hidden = !err;
    form.append(errNoteEls.root);
    input.addEventListener("input", () => {
      state.nomDrafts[key] = input.value;
      if (state.nomErrors[key]) delete state.nomErrors[key];
      setNomFormError("");
      input.removeAttribute("aria-invalid");
    });
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      void handleNominate(key);
    });
    card.append(form);
    panel.append(card);
    return panel;
  }
  async function handleNominate(key) {
    const portal = state.portal;
    if (!portal || viewModeOf(portal) !== "nom-open") return;
    if (state.nomBusy[key]) return;
    const raw = state.nomDrafts[key] || "";
    const problem = validateNominee(raw);
    if (problem) {
      state.nomErrors[key] = problem;
      if (state.currentCategory === key) {
        setNomFormError(problem);
        const input = appEl ? appEl.querySelector("#hv-nom-input") : null;
        if (input) {
          input.setAttribute("aria-invalid", "true");
          try {
            input.focus();
          } catch (_) {
          }
        }
      }
      return;
    }
    delete state.nomErrors[key];
    state.nomBusy[key] = true;
    if (state.currentCategory === key) {
      setNomFormError("");
      const input = appEl ? appEl.querySelector("#hv-nom-input") : null;
      if (input) input.removeAttribute("aria-invalid");
      syncNomUi(key);
    }
    const myEpoch = state.epoch;
    const period = portal.nomination.period || portal.selected_period;
    let res = null;
    let message = "";
    try {
      const args = { p_period: period, p_category: key, p_name: raw };
      res = await rpc("honor_vote_nominate", args);
    } catch (e) {
      message = errText(e);
    }
    if (myEpoch !== state.epoch) return;
    delete state.nomBusy[key];
    if (res) {
      state.nomDrafts[key] = "";
      delete state.nomErrors[key];
      const display = typeof res.nominee === "string" && res.nominee ? res.nominee : raw.trim();
      toast("已提名「" + display + "」");
      state.pendingNotice = "已提名「" + display + "」，但页面数据刷新失败。";
      await loadPortal({ keepOnError: false, focus: "#hv-nom-input" });
      return;
    }
    state.nomErrors[key] = message;
    if (state.currentCategory === key) {
      syncNomUi(key);
      setNomFormError(message);
      const input = appEl ? appEl.querySelector("#hv-nom-input") : null;
      if (input) {
        input.setAttribute("aria-invalid", "true");
        try {
          input.focus();
        } catch (_) {
        }
      }
    }
    const r = await loadPortal({ keepOnError: true, focus: state.currentCategory === key ? "#hv-nom-input" : "" });
    if (myEpoch !== state.epoch) return;
    if (r.ok) {
      const stillOpen = state.portal ? viewModeOf(state.portal) === "nom-open" : false;
      if (!stillOpen) toast(message, "error");
    }
  }
  function renderVotePanel(portal) {
    const voting = portal.voting;
    const key = state.currentCategory;
    const panel = panelShell(key);
    const cat = voting ? voting.categories.find((c) => c.key === key) || null : null;
    if (!voting || !cat) {
      panel.append(emptyStateCard("flag", "暂时没有可查看的项目", "请稍后刷新页面再试。"));
      return panel;
    }
    if (cat.has_voted === true) {
      panel.append(renderRankingPanel(voting, cat, portal.selected_period));
      return panel;
    }
    if (!votingIsOpen(voting)) {
      const pubPeriod = voting.period || portal.selected_period;
      if (state.resultPublished && /^\d{4}-\d{2}$/.test(pubPeriod)) {
        const card = emptyStateCard("flag", "本轮投票已结束", "结果已公布，请查看本期荣誉榜。", "hv-ended-card is-published");
        const actions = el("div", "hv-empty-actions hv-ended-actions");
        const link = el("a", "vv-btn vv-btn--primary hv-ended-result-link");
        link.href = "../" + pubPeriod + ".html";
        link.append(icon("trophy"), span("查看本期荣誉榜"));
        actions.append(link);
        card.append(actions);
        panel.append(card);
        return panel;
      }
      panel.append(emptyStateCard("flag", "本轮投票已结束", "结果核对中，请留意后续公布。", "hv-ended-card"));
      return panel;
    }
    if (!Array.isArray(cat.candidates) || cat.candidates.length === 0) {
      panel.append(emptyStateCard("user", "暂时没有可选的候选人", "请稍后刷新页面看看。"));
      return panel;
    }
    if (maxPicksOf(cat) <= 0) {
      panel.append(emptyStateCard("alert", "暂时无法投票", "本项目的投票设置暂不可用，请稍后刷新重试。"));
      return panel;
    }
    const draft = ensureBallotDraft(key);
    panel.append(renderBallotCard(portal, voting, cat, draft));
    return panel;
  }
  function rankValue(v) {
    return typeof v === "number" && Number.isFinite(v) ? v : Infinity;
  }
  function renderRankingPanel(voting, cat, period = "") {
    const open = votingIsOpen(voting);
    const ranking = cat.ranking;
    const card = el("div", "vv-card hv-result");
    const lock = el("div", "hv-lockline");
    lock.append(icon("lock"));
    lock.append(el("span", void 0, open ? "已投出，不可修改。" : "本轮投票已结束 · 已投出，不可修改。"));
    card.append(lock);
    if (!ranking || typeof ranking !== "object") {
      const missing = el("div", "hv-rank-missing");
      missing.append(el("p", "hv-help", "排行暂时没有取到，请刷新重试。"));
      const retry = el("button", "vv-btn vv-btn--outline");
      retry.type = "button";
      retry.append(icon("refresh"), span("刷新"));
      retry.addEventListener("click", () => {
        void loadPortal({ keepOnError: true });
      });
      missing.append(retry);
      card.append(missing);
      return card;
    }
    const head = el("div", "hv-result-head");
    const h2 = el("h2", "vv-section-title hv-rank-heading", "票数排行");
    h2.tabIndex = -1;
    h2.setAttribute("data-hv-rank-heading", "");
    head.append(h2);
    const stats = el("p", "hv-result-stats");
    const vb = el("b");
    vb.textContent = intText(ranking.voters);
    const tb = el("b");
    tb.textContent = intText(ranking.total_votes);
    stats.append(vb, " 位伙伴参与 · ", tb, " 票次");
    head.append(stats);
    card.append(head);
    const rawRows = Array.isArray(ranking.rows) ? ranking.rows.slice() : [];
    const rows = rawRows.slice().sort((a, b) => {
      const ra = rankValue(a && a.rank);
      const rb = rankValue(b && b.rank);
      return ra === rb ? 0 : ra < rb ? -1 : 1;
    });
    if (!rows.length) {
      const empty = el("div", "vv-empty");
      empty.append(icon("trophy"));
      empty.append(el("p", void 0, "暂无排行数据"));
      card.append(empty);
      return card;
    }
    const table = el("table", "hv-rank-table");
    const caption = el("caption", "vv-sr", cat.name + "票数排行");
    table.append(caption);
    const thead = el("thead");
    const htr = el("tr");
    const thRank = el("th", "hv-rank-col-rank");
    thRank.scope = "col";
    thRank.textContent = "名次";
    const thPerson = el("th", "hv-rank-col-person");
    thPerson.scope = "col";
    thPerson.textContent = "候选人";
    const thVotes = el("th", "hv-rank-col-votes");
    thVotes.scope = "col";
    thVotes.textContent = "票数";
    htr.append(thRank, thPerson, thVotes);
    thead.append(htr);
    table.append(thead);
    const tbody = el("tbody");
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const tr = el("tr", "hv-rank-row");
      const rk = rankValue(row.rank);
      if (rk === 1) tr.classList.add("is-first");
      const tdRank = el("td", "hv-rank-rank");
      const no = el("span", "hv-rank-no");
      no.textContent = numText(row.rank);
      tdRank.append(no);
      const tdPerson = el("td", "hv-rank-person");
      const inner = el("div", "hv-rank-person-inner");
      inner.append(buildAvatar(typeof row.name === "string" ? row.name : "", "hv-rank-art", period));
      const nm = el("span", "hv-rank-name");
      nm.textContent = typeof row.name === "string" ? row.name : "";
      inner.append(nm);
      tdPerson.append(inner);
      const tdVotes = el("td", "hv-rank-votes");
      const vb2 = el("b");
      vb2.textContent = numText(row.votes);
      tdVotes.append(vb2, el("span", "hv-rank-unit", "票"));
      tr.append(tdRank, tdPerson, tdVotes);
      tbody.append(tr);
    }
    table.append(tbody);
    card.append(table);
    if (!open && state.resultPublished) {
      const pubPeriod = voting.period || period;
      if (/^\d{4}-\d{2}$/.test(pubPeriod)) {
        const actions = el("div", "hv-empty-actions hv-result-actions");
        const link = el("a", "vv-btn vv-btn--outline hv-result-link");
        link.href = "../" + pubPeriod + ".html";
        link.append(icon("trophy"), span("查看本期荣誉榜"));
        actions.append(link);
        card.append(actions);
      }
    }
    return card;
  }
  function renderPickCount(container, count, max) {
    container.replaceChildren();
    container.append("已选 ");
    const b = el("b", "hv-pick-num", String(count));
    container.append(b);
    container.append(" / 最多 " + max + " 人");
    if (count > max) container.classList.add("is-over");
    else container.classList.remove("is-over");
  }
  function renderCounter(node, text) {
    const n = Array.from(text).length;
    node.textContent = n + " / " + REASON_MAX;
    if (n > REASON_MAX) node.classList.add("is-over");
    else node.classList.remove("is-over");
  }
  function fillSubmitButton(btn, busy) {
    btn.disabled = busy;
    btn.replaceChildren(icon("check"), span(busy ? "提交中…" : "提交投票"));
  }
  function errNote(attrValue) {
    const root = el("div", "vv-note vv-note--error hv-form-msg");
    root.hidden = true;
    root.setAttribute("role", "alert");
    if (attrValue) root.setAttribute("data-hv-err", attrValue);
    root.append(icon("alert"));
    const text = el("span");
    text.setAttribute("data-hv-msg", "");
    root.append(text);
    return { root, text };
  }
  function fillErr(note, msg) {
    if (msg) {
      note.root.hidden = false;
      note.text.textContent = msg;
    } else {
      note.root.hidden = true;
      note.text.textContent = "";
    }
  }
  function setErrorNode(attrValue, msg) {
    if (!appEl) return;
    const root = appEl.querySelector('[data-hv-err="' + attrValue + '"]');
    if (!root) return;
    const textNode = root.querySelector("[data-hv-msg]");
    if (msg) {
      if (textNode) textNode.textContent = msg;
      root.hidden = false;
    } else {
      if (textNode) textNode.textContent = "";
      root.hidden = true;
    }
  }
  function setPickTip(key, text) {
    if (text) state.pickTips[key] = text;
    else delete state.pickTips[key];
    if (state.currentCategory !== key || !appEl) return;
    const tipEl = appEl.querySelector("[data-hv-pick-tip]");
    if (!tipEl) return;
    tipEl.textContent = text;
    tipEl.hidden = !text;
  }
  function clearSubmitError(key) {
    const errs = state.voteErrors[key];
    if (errs && errs.submit) delete errs.submit;
    setErrorNode("submit", "");
  }
  function clearNickError(key) {
    const errs = state.voteErrors[key];
    if (errs && errs.nick) delete errs.nick;
    setErrorNode("nick", "");
    if (appEl) {
      const nickInput = appEl.querySelector('[data-hv-field="nick"]');
      if (nickInput) nickInput.removeAttribute("aria-invalid");
    }
  }
  function onAnonTouched(key) {
    clearNickError(key);
    clearSubmitError(key);
  }
  function syncPickUi(cat, draft) {
    if (!appEl) return;
    const max = maxPicksOf(cat);
    const count = draft.selected.length;
    const grid = appEl.querySelector(".hv-cands");
    if (grid) {
      if (max > 0 && count >= max) grid.classList.add("is-full");
      else grid.classList.remove("is-full");
      const btns = grid.querySelectorAll("button.hv-cand");
      btns.forEach((node) => {
        const btn = node;
        const idNum = Number(btn.getAttribute("data-candidate-id"));
        const on = draft.selected.indexOf(idNum) >= 0;
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    const countEl = appEl.querySelector("[data-hv-pick-count]");
    if (countEl) renderPickCount(countEl, count, max);
  }
  function remountModeBody(cat, draft) {
    if (!appEl) return;
    const portal = state.portal;
    if (!portal || !portal.voting) return;
    const body = appEl.querySelector("[data-hv-mode-body]");
    if (!body) return;
    body.replaceChildren(buildModeBody(portal, cat, draft, errsOf(cat.key)));
  }
  function onModeChanged(key, draft) {
    const errs = errsOf(key);
    delete errs.nick;
    delete errs.submit;
    setErrorNode("nick", "");
    setErrorNode("submit", "");
    if (appEl) {
      const nickInput = appEl.querySelector('[data-hv-field="nick"]');
      if (nickInput) nickInput.removeAttribute("aria-invalid");
    }
    const portal = state.portal;
    if (!portal || !portal.voting) return;
    const cat = portal.voting.categories.find((c) => c.key === key);
    if (cat) remountModeBody(cat, draft);
  }
  function onCandidateClick(cat, draft, candId) {
    const key = cat.key;
    const max = maxPicksOf(cat);
    const idx = draft.selected.indexOf(candId);
    if (idx < 0 && draft.selected.length >= max) {
      setPickTip(key, "最多选 " + max + " 人，可取消已选的一位再换选。");
      return;
    }
    if (idx >= 0) draft.selected.splice(idx, 1);
    else draft.selected.push(candId);
    setPickTip(key, "");
    clearSubmitError(key);
    syncPickUi(cat, draft);
    if (draft.mode === "candidate") remountModeBody(cat, draft);
  }
  function buildNickField(key, errs) {
    const portal = state.portal;
    const actorKind = portal && portal.actor.kind === "account" ? "account" : "guest";
    const actorNickname = portal && portal.actor.kind === "account" ? portal.actor.nickname : null;
    const field = el("div", "hv-nick-field");
    const line = el("div", "hv-nick-line");
    const label = el("label", "vv-label");
    label.htmlFor = "hv-nick-input";
    label.textContent = "你的昵称";
    const input = el("input", "vv-input hv-nick-inline");
    input.id = "hv-nick-input";
    input.type = "text";
    input.autocomplete = "off";
    input.setAttribute("data-hv-field", "nick");
    input.setAttribute("aria-describedby", "hv-nick-err");
    if (errs.nick) input.setAttribute("aria-invalid", "true");
    if (actorKind === "account") {
      const nick = typeof actorNickname === "string" ? actorNickname : "";
      input.classList.add("is-locked");
      input.readOnly = true;
      input.value = nick;
      if (nick.trim() === "") input.placeholder = "当前账号还没有昵称";
      label.title = "使用当前账号昵称，不可在这里修改";
    } else {
      input.value = state.guestNick;
      input.placeholder = "非匿名时必填";
      input.addEventListener("input", () => {
        state.guestNick = input.value;
        clearNickError(key);
        clearSubmitError(key);
      });
    }
    const nickErr = errNote("nick");
    nickErr.text.id = "hv-nick-err";
    fillErr(nickErr, errs.nick);
    line.append(label, input);
    field.append(line, nickErr.root);
    return field;
  }
  function buildProjectMode(portal, key, draft, errs) {
    void portal;
    const wrap = el("div", "hv-project-mode");
    const field = el("div", "hv-reason-field");
    const taId = "hv-project-reason";
    const lab = el("label", "vv-sr");
    lab.htmlFor = taId;
    lab.textContent = "投票理由（选填，最多 100 字）";
    const ta = el("textarea", "vv-textarea");
    ta.id = taId;
    ta.rows = 3;
    ta.placeholder = "写点想说的话…";
    ta.spellcheck = false;
    ta.value = draft.projectReason || "";
    ta.setAttribute("data-hv-field", "project-reason");
    ta.setAttribute("aria-describedby", "hv-project-count hv-project-err");
    if (errs.projectReason) ta.setAttribute("aria-invalid", "true");
    const errEls = errNote("project-reason");
    errEls.text.id = "hv-project-err";
    fillErr(errEls, errs.projectReason);
    const meta = el("div", "hv-meta-row");
    meta.append(buildNickField(key, errs));
    const anonLab = el("label", "vv-check hv-anon");
    const anon = el("input");
    anon.type = "checkbox";
    anon.checked = draft.projectAnon === true;
    anon.setAttribute("data-hv-project-anon", "");
    anon.setAttribute("aria-label", "匿名提交这条理由");
    anon.addEventListener("change", () => {
      draft.projectAnon = anon.checked;
      onAnonTouched(key);
    });
    anonLab.append(anon, span("匿名"));
    meta.append(anonLab);
    const countWrap = el("span", "hv-meta-count");
    const counter = el("span", "vv-count");
    counter.id = "hv-project-count";
    counter.setAttribute("data-hv-counter", "");
    renderCounter(counter, ta.value);
    countWrap.append(counter);
    meta.append(countWrap);
    ta.addEventListener("input", () => {
      draft.projectReason = ta.value;
      renderCounter(counter, ta.value);
      if (errs.projectReason) {
        delete errs.projectReason;
        setErrorNode("project-reason", "");
        ta.removeAttribute("aria-invalid");
      }
      clearSubmitError(key);
    });
    field.append(lab, ta, errEls.root);
    wrap.append(field, meta);
    return wrap;
  }
  function buildCandidateMode(portal, cat, draft, errs) {
    const key = cat.key;
    const wrap = el("div", "hv-candidate-mode");
    const selected = selectedCandidates(cat, draft);
    const all = selected.length > 0 && selected.every((c) => draft.candAnon[c.id] === true);
    const some = selected.some((c) => draft.candAnon[c.id] === true);
    const tools = el("div", "hv-cand-tools");
    const masterRow = el("label", "vv-check hv-master");
    const master = el("input");
    master.type = "checkbox";
    master.checked = all;
    master.indeterminate = some && !all;
    master.disabled = selected.length === 0;
    master.setAttribute("data-hv-master-anon", "");
    master.addEventListener("change", () => {
      const sel = selectedCandidates(cat, draft);
      if (!sel.length) return;
      const wasAll = sel.every((c) => draft.candAnon[c.id] === true);
      const next = !wasAll;
      for (const c of sel) draft.candAnon[c.id] = next;
      syncMasterAnon(cat, draft);
      onAnonTouched(key);
    });
    masterRow.append(master, span("全部匿名"));
    tools.append(masterRow);
    wrap.append(tools);
    if (!selected.length) {
      wrap.append(el("p", "vv-help hv-no-pick", "先在上方选择候选人"));
    } else {
      const list = el("div", "hv-cand-reasons");
      for (const c of selected) {
        const block = el("div", "hv-cand-reason");
        const head = el("div", "hv-cr-head");
        const nm = el("strong", "hv-cr-name");
        nm.textContent = c.name;
        const metaCtl = el("span", "hv-cr-meta");
        const anonLab = el("label", "vv-check hv-anon hv-cr-anon");
        const anon = el("input");
        anon.type = "checkbox";
        anon.checked = draft.candAnon[c.id] === true;
        anon.setAttribute("data-hv-cand-anon", String(c.id));
        anon.setAttribute("aria-label", "写给「" + c.name + "」的理由匿名");
        anon.addEventListener("change", () => {
          draft.candAnon[c.id] = anon.checked;
          syncMasterAnon(cat, draft);
          onAnonTouched(key);
        });
        anonLab.append(anon, span("匿名"));
        const counter = el("span", "vv-count hv-cr-count");
        counter.id = "hv-cr-count-" + c.id;
        const raw = typeof draft.candReasons[c.id] === "string" ? draft.candReasons[c.id] : "";
        renderCounter(counter, raw);
        metaCtl.append(anonLab, counter);
        head.append(nm, metaCtl);
        block.append(head);
        const ta = el("textarea", "vv-textarea");
        ta.id = "hv-cr-" + c.id;
        ta.rows = 2;
        ta.placeholder = "写点想说的话…";
        ta.spellcheck = false;
        ta.value = raw;
        ta.setAttribute("data-hv-cand-reason", String(c.id));
        ta.setAttribute("data-hv-field", "cand-reason");
        ta.setAttribute("aria-label", "写给「" + c.name + "」的理由（选填，最多 100 字）");
        ta.setAttribute("aria-describedby", "hv-cr-count-" + c.id + " hv-cr-err-" + c.id);
        if (errs.candReason && errs.candReason[c.id]) ta.setAttribute("aria-invalid", "true");
        const errEls = errNote("cand-" + c.id);
        errEls.text.id = "hv-cr-err-" + c.id;
        fillErr(errEls, errs.candReason ? errs.candReason[c.id] : void 0);
        ta.addEventListener("input", () => {
          draft.candReasons[c.id] = ta.value;
          renderCounter(counter, ta.value);
          if (errs.candReason && errs.candReason[c.id]) {
            delete errs.candReason[c.id];
            setErrorNode("cand-" + c.id, "");
            ta.removeAttribute("aria-invalid");
            if (Object.keys(errs.candReason).length === 0) delete errs.candReason;
          }
          clearSubmitError(key);
        });
        block.append(ta, errEls.root);
        list.append(block);
      }
      wrap.append(list);
    }
    const meta = el("div", "hv-meta-row hv-meta-row--cand");
    meta.append(buildNickField(key, errs));
    wrap.append(meta);
    void portal;
    return wrap;
  }
  function buildModeBody(portal, cat, draft, errs) {
    if (draft.mode === "project") return buildProjectMode(portal, cat.key, draft, errs);
    return buildCandidateMode(portal, cat, draft, errs);
  }
  function buildSubmitZone(key, errs) {
    const zone = el("div", "hv-submit-zone");
    const submitErr = errNote("submit");
    submitErr.root.classList.add("hv-submit-error");
    submitErr.root.tabIndex = -1;
    fillErr(submitErr, errs.submit);
    zone.append(submitErr.root);
    const row = el("div", "hv-submit-row");
    const irrev = el("p", "hv-irrev");
    irrev.append(icon("lock"), span("提交后不可更改"));
    const busy = !!state.casting[key];
    const submitBtn = el("button", "vv-btn vv-btn--primary hv-submit-btn");
    submitBtn.type = "button";
    submitBtn.setAttribute("data-hv-submit", "");
    fillSubmitButton(submitBtn, busy);
    submitBtn.addEventListener("click", () => {
      void handleCast(key);
    });
    row.append(irrev, submitBtn);
    zone.append(row);
    return zone;
  }
  function buildReasonBox(portal, cat, draft, errs) {
    const key = cat.key;
    const box = el("section", "hv-reason-box");
    box.setAttribute("aria-labelledby", "hv-reason-title-" + key);
    const head = el("div", "hv-reason-head");
    const heading = el("div", "hv-reason-heading");
    const title = el("h3", "hv-reason-title");
    title.id = "hv-reason-title-" + key;
    title.append("投票理由", el("span", "hv-opt", "选填"));
    heading.append(title, infoButton("投票规则", buildVotingRules));
    head.append(heading);
    const modeSet = el("fieldset", "hv-modes");
    modeSet.append(el("legend", "vv-sr", "理由书写方式"));
    const opts = el("div", "hv-mode-opts");
    const radioName = "hv-reason-mode-" + key;
    const defs = [
      { value: "project", label: "统一写给所有候选人" },
      { value: "candidate", label: "分别写给每位候选人" }
    ];
    for (const def of defs) {
      const opt = el("label", "hv-mode-opt" + (draft.mode === def.value ? " is-active" : ""));
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = radioName;
      radio.value = def.value;
      radio.checked = draft.mode === def.value;
      radio.addEventListener("change", () => {
        if (!radio.checked || draft.mode === def.value) return;
        draft.mode = def.value;
        const labels = opts.querySelectorAll("label.hv-mode-opt");
        labels.forEach((node) => {
          const lab = node;
          const inp = lab.querySelector("input");
          if (lab === opt) lab.classList.add("is-active");
          else lab.classList.remove("is-active");
          if (inp && inp !== radio && inp.checked) inp.checked = false;
        });
        onModeChanged(key, draft);
      });
      opt.append(radio, span(def.label, "hv-seg-text"));
      opts.append(opt);
    }
    modeSet.append(opts);
    head.append(modeSet);
    box.append(head);
    const body = el("div", "hv-mode-body");
    body.setAttribute("data-hv-mode-body", "");
    body.append(buildModeBody(portal, cat, draft, errs));
    box.append(body);
    box.append(buildSubmitZone(key, errs));
    return box;
  }
  function renderBallotCard(portal, voting, cat, draft) {
    void voting;
    const key = cat.key;
    const max = maxPicksOf(cat);
    const errs = errsOf(key);
    const card = el("div", "vv-card hv-ballot");
    const head = el("div", "hv-pick-head");
    const countEl = el("span", "hv-pick-count");
    countEl.setAttribute("aria-live", "polite");
    countEl.setAttribute("data-hv-pick-count", "");
    renderPickCount(countEl, draft.selected.length, max);
    const tipText = state.pickTips[key] || "";
    const tipEl = el("p", "hv-pick-tip", tipText);
    tipEl.hidden = !tipText;
    tipEl.tabIndex = -1;
    tipEl.setAttribute("role", "alert");
    tipEl.setAttribute("data-hv-pick-tip", "");
    head.append(countEl, tipEl);
    card.append(head);
    const grid = el("div", "hv-cands");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", cat.name + "候选人");
    if (draft.selected.length >= max) grid.classList.add("is-full");
    for (const cand of cat.candidates) {
      if (!cand || typeof cand.id !== "number") continue;
      const on = draft.selected.indexOf(cand.id) >= 0;
      const btn = el("button", "hv-cand");
      btn.type = "button";
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("data-candidate-id", String(cand.id));
      const art = buildChoiceAvatar(typeof cand.name === "string" ? cand.name : "", portal.selected_period);
      const nm = el("span", "hv-cand-name");
      nm.textContent = typeof cand.name === "string" ? cand.name : "";
      const mark = el("span", "hv-cand-mark");
      mark.setAttribute("aria-hidden", "true");
      mark.append(icon("check"));
      btn.append(art, nm, mark);
      btn.addEventListener("click", () => {
        onCandidateClick(cat, draft, cand.id);
      });
      grid.append(btn);
    }
    card.append(grid);
    card.append(buildReasonBox(portal, cat, draft, errs));
    return card;
  }
  function syncMasterAnon(cat, draft) {
    if (!appEl) return;
    const selected = selectedCandidates(cat, draft);
    const all = selected.length > 0 && selected.every((c) => draft.candAnon[c.id] === true);
    const some = selected.some((c) => draft.candAnon[c.id] === true);
    const master = appEl.querySelector("[data-hv-master-anon]");
    if (master) {
      master.disabled = selected.length === 0;
      master.checked = all;
      master.indeterminate = some && !all;
    }
    for (const c of selected) {
      const cb = appEl.querySelector('[data-hv-cand-anon="' + c.id + '"]');
      if (cb) cb.checked = draft.candAnon[c.id] === true;
    }
  }
  function checkCast(portal, cat, draft) {
    const voting = portal.voting;
    const actor = portal.actor;
    const max = maxPicksOf(cat);
    const errors = {};
    let tip = "";
    let focus = "";
    const selected = selectedCandidates(cat, draft);
    const ids = selected.map((c) => c.id);
    if (ids.length < 1) {
      tip = "至少选择 1 位候选人";
      if (!focus) focus = "[data-hv-pick-tip]";
    } else if (ids.length > max) {
      tip = "最多选 " + max + " 人，请先取消多选的候选人";
      if (!focus) focus = "[data-hv-pick-tip]";
    }
    let needsSign = false;
    let projectReason = null;
    let candidateReasons = [];
    if (draft.mode === "project") {
      const raw = draft.projectReason || "";
      if (Array.from(raw).length > REASON_MAX) {
        errors.projectReason = REASON_OVER_MSG;
        if (!focus) focus = '[data-hv-field="project-reason"]';
      }
      if (raw.trim() !== "") {
        projectReason = raw;
        if (draft.projectAnon !== true) needsSign = true;
      }
    } else {
      const candErrs = {};
      const reasonMap = draft.candReasons || {};
      const anonMap = draft.candAnon || {};
      for (const c of selected) {
        const raw = typeof reasonMap[c.id] === "string" ? reasonMap[c.id] : "";
        if (Array.from(raw).length > REASON_MAX) {
          candErrs[c.id] = "这条理由最多 100 字，请删减后再提交";
          if (!focus) focus = '[data-hv-cand-reason="' + c.id + '"]';
        }
        if (raw.trim() !== "") {
          const anon = anonMap[c.id] === true;
          candidateReasons.push({ candidate_id: c.id, text: raw, anonymous: anon });
          if (!anon) needsSign = true;
        }
      }
      if (Object.keys(candErrs).length) errors.candReason = candErrs;
    }
    let guestNickOut = null;
    if (actor.kind === "guest") {
      const rawNick = state.guestNick || "";
      const hasCtrl = CTRL_RE.test(rawNick);
      const nick = rawNick.trim();
      if (hasCtrl) {
        errors.nick = "昵称不能包含换行或控制字符";
        if (!focus) focus = '[data-hv-field="nick"]';
      } else if (nick !== "" && Array.from(nick).length > NICK_MAX) {
        errors.nick = "昵称最多 20 个字";
        if (!focus) focus = '[data-hv-field="nick"]';
      } else if (needsSign && nick === "") {
        errors.nick = "写了署名的理由需要填写昵称（1～20 个字）；不想署名可以勾选匿名";
        if (!focus) focus = '[data-hv-field="nick"]';
      }
      guestNickOut = nick !== "" ? nick : null;
    } else {
      const nick = actor.nickname;
      if (needsSign && !(typeof nick === "string" && nick.trim() !== "")) {
        errors.nick = "当前账号还没有昵称，暂时无法署名；可以勾选匿名或先设置昵称";
        if (!focus) focus = '[data-hv-field="nick"]';
      }
    }
    const errKeys = Object.keys(errors);
    if (tip !== "" || errKeys.length > 0) {
      return { errors: errKeys.length ? errors : null, tip, payload: null, focus };
    }
    const payload = {
      p_period: voting.period,
      p_category: cat.key,
      p_candidate_ids: ids,
      p_reason_mode: draft.mode,
      p_guest_nick: actor.kind === "guest" ? guestNickOut : null
    };
    if (draft.mode === "project") {
      payload.p_project_reason = projectReason;
      payload.p_project_anonymous = draft.projectAnon === true;
    } else {
      payload.p_candidate_reasons = candidateReasons;
    }
    return { errors: null, tip: "", payload, focus: "" };
  }
  function syncCastBusy(key) {
    if (state.currentCategory !== key || !appEl) return;
    const btn = appEl.querySelector("[data-hv-submit]");
    if (!btn) return;
    fillSubmitButton(btn, !!state.casting[key]);
  }
  async function handleCast(key) {
    const portal = state.portal;
    if (!portal || !portal.voting) return;
    if (state.casting[key]) return;
    const voting = portal.voting;
    const cat = voting.categories.find((c) => c.key === key);
    if (!cat || cat.has_voted === true || !votingIsOpen(voting)) return;
    const draft = ensureBallotDraft(key);
    const errs = errsOf(key);
    const check = checkCast(portal, cat, draft);
    if (!check.payload) {
      delete errs.nick;
      delete errs.projectReason;
      delete errs.candReason;
      delete errs.submit;
      const ce = check.errors;
      if (ce) {
        if (ce.nick) errs.nick = ce.nick;
        if (ce.projectReason) errs.projectReason = ce.projectReason;
        if (ce.candReason) errs.candReason = ce.candReason;
      }
      if (check.tip) state.pickTips[key] = check.tip;
      else delete state.pickTips[key];
      if (state.currentCategory === key) {
        remountCurrentPanel();
        if (check.focus) focusInApp(check.focus);
      }
      return;
    }
    delete state.pickTips[key];
    delete errs.submit;
    state.casting[key] = true;
    syncCastBusy(key);
    const myEpoch = state.epoch;
    const actorKind = portal.actor.kind;
    const guestNickValue = check.payload.p_guest_nick || "";
    let submitted = false;
    let message = "";
    try {
      const args = __spreadValues({}, check.payload);
      await rpc("honor_vote_cast", args);
      submitted = true;
    } catch (e) {
      message = errText(e);
    }
    if (myEpoch !== state.epoch) return;
    delete state.casting[key];
    if (submitted) {
      if (actorKind === "guest" && guestNickValue !== "") saveGuestNick(guestNickValue);
      delete state.ballotDrafts[key];
      delete state.voteErrors[key];
      delete state.pickTips[key];
      toast("投票已提交");
      state.pendingNotice = "投票已提交，但页面数据刷新失败。";
      await loadPortal({ keepOnError: false, focus: "#hv-panel-" + key + " [data-hv-rank-heading]" });
      return;
    }
    errs.submit = message;
    let failureToasted = false;
    if (state.currentCategory === key) {
      remountCurrentPanel();
      focusInApp(".hv-submit-error");
    } else {
      toast(message, "error");
      failureToasted = true;
    }
    const r = await loadPortal({ keepOnError: true, focus: state.currentCategory === key ? ".hv-submit-error" : "" });
    if (myEpoch !== state.epoch) return;
    if (r.ok) {
      const p2 = state.portal;
      const v2 = p2 ? p2.voting : null;
      const cat2 = v2 ? v2.categories.find((c) => c.key === key) : null;
      const stillForm = !!(p2 && v2 && cat2 && cat2.has_voted !== true && votingIsOpen(v2));
      if (!stillForm) {
        if (!failureToasted) toast(message, "error");
      } else if (state.currentCategory !== key) {
        if (!failureToasted) toast(message, "error");
      }
    } else if (state.currentCategory !== key && !failureToasted) {
      toast(message, "error");
    }
  }
  function focusModalInput() {
    if (!modalRefs || !modalRefs.input) return;
    try {
      modalRefs.input.focus();
    } catch (_) {
    }
  }
  function setModalError(msg) {
    const m = state.modal;
    if (!m) return;
    m.error = msg;
    if (!modalRefs) return;
    if (msg) {
      modalRefs.errorText.textContent = msg;
      modalRefs.errorRoot.hidden = false;
    } else {
      modalRefs.errorText.textContent = "";
      modalRefs.errorRoot.hidden = true;
    }
    if (modalRefs.input) {
      if (msg) modalRefs.input.setAttribute("aria-invalid", "true");
      else modalRefs.input.removeAttribute("aria-invalid");
    }
  }
  function syncModalBusy() {
    const m = state.modal;
    if (!m || !modalRefs) return;
    const busy = m.busy;
    modalRefs.primary.disabled = busy;
    modalRefs.cancel.disabled = busy;
    modalRefs.close.disabled = busy;
    if (modalRefs.input) modalRefs.input.disabled = busy;
    const edit = m.kind === "edit";
    modalRefs.primary.replaceChildren(icon(edit ? "check" : "undo"), span(busy ? edit ? "保存中…" : "撤回中…" : edit ? "保存修改" : "确认撤回"));
  }
  function setInert(on) {
    if (!appEl) return;
    if (on) appEl.setAttribute("inert", "");
    else appEl.removeAttribute("inert");
  }
  function modalFocusable() {
    if (!modalRefs) return [];
    const nodes = modalRefs.dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
    const out = [];
    nodes.forEach((n) => {
      if (n instanceof HTMLElement) out.push(n);
    });
    return out;
  }
  function onModalKeydown(ev) {
    const m = state.modal;
    if (!m || !modalRefs) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      if (!m.busy) closeModal(true);
      return;
    }
    if (ev.key === "Tab") {
      const list = modalFocusable();
      if (!list.length) {
        ev.preventDefault();
        modalRefs.dialog.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && modalRefs.dialog.contains(active);
      if (ev.shiftKey) {
        if (!inside || active === first) {
          ev.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        ev.preventDefault();
        first.focus();
      }
    }
  }
  function openEditModal(entry, trigger) {
    if (state.modal) closeModal(false);
    const portal = state.portal;
    if (!portal || portal.voting || portal.nomination.state !== "open") return;
    const modal = {
      kind: "edit",
      id: entry.id,
      category: entry.category,
      period: portal.selected_period,
      nominee: entry.nominee,
      value: entry.nominee,
      error: "",
      busy: false,
      returnFocus: trigger
    };
    state.modal = modal;
    buildModalDom();
  }
  function openWithdrawModal(entry, trigger) {
    if (state.modal) closeModal(false);
    const portal = state.portal;
    if (!portal || portal.voting || portal.nomination.state !== "open") return;
    const modal = {
      kind: "withdraw",
      id: entry.id,
      category: entry.category,
      period: portal.selected_period,
      nominee: entry.nominee,
      error: "",
      busy: false,
      returnFocus: trigger
    };
    state.modal = modal;
    buildModalDom();
  }
  function buildModalDom() {
    const m = state.modal;
    if (!m) return;
    const edit = m.kind === "edit";
    const overlay = el("div", "vv-overlay hv-overlay");
    const dialog = el("div", "vv-modal hv-modal");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "hv-modal-title");
    dialog.tabIndex = -1;
    const head = el("div", "vv-modal-head");
    const title = el("h2", "vv-modal-title", edit ? "修改提名" : "撤回提名");
    title.id = "hv-modal-title";
    const close = el("button", "vv-modal-close");
    close.type = "button";
    close.setAttribute("aria-label", "关闭");
    close.append(icon("close"));
    head.append(title, close);
    dialog.append(head);
    const errEls = errNote("modal");
    errEls.text.id = "hv-modal-err";
    let primary;
    let cancel;
    let input = null;
    const addActions = (form, parent, primaryText, primaryClass, iconName) => {
      const actions = el("div", "vv-modal-actions hv-modal-actions");
      cancel = el("button", "vv-btn");
      cancel.type = "button";
      cancel.textContent = "取消";
      primary = el("button", primaryClass);
      if (form) primary.type = "submit";
      else primary.type = "button";
      primary.replaceChildren(icon(iconName), span(primaryText));
      actions.append(cancel, primary);
      parent.append(actions);
    };
    if (edit) {
      const form = el("form", "hv-modal-form");
      form.noValidate = true;
      const sub = el("p", "vv-help hv-modal-sub", categoryName(m.category) + " · " + fmtPeriod(m.period));
      form.append(sub);
      const label = el("label", "vv-label hv-modal-label");
      label.htmlFor = "hv-edit-name";
      label.textContent = "提名昵称";
      input = el("input", "vv-input");
      input.id = "hv-edit-name";
      input.type = "text";
      input.autocomplete = "off";
      input.value = m.value;
      input.setAttribute("aria-describedby", "hv-modal-err");
      form.append(label, input, errEls.root);
      addActions(form, form, "保存修改", "vv-btn vv-btn--primary", "check");
      form.addEventListener("submit", (ev) => {
        ev.preventDefault();
        void handleEditSubmit();
      });
      if (input) {
        input.addEventListener("input", () => {
          const cur = state.modal;
          if (!cur || cur.kind !== "edit") return;
          cur.value = input ? input.value : "";
          if (cur.error) setModalError("");
        });
      }
      dialog.append(form);
    } else {
      const body = el("div", "vv-modal-body hv-modal-text");
      const p = el("p");
      p.id = "hv-modal-desc";
      p.append("确定撤回对 ", (() => {
        const s = el("strong", "hv-wd-name");
        s.textContent = m.nominee;
        return s;
      })(), " 的提名吗？");
      const hint = el("p", "hv-modal-hint", "撤回后名额会释放，截止前可以重新提名。");
      body.append(p, hint);
      dialog.append(body, errEls.root);
      addActions(null, dialog, "确认撤回", "vv-btn vv-btn--danger", "undo");
      dialog.setAttribute("aria-describedby", "hv-modal-desc");
      primary.addEventListener("click", () => {
        void handleWithdrawConfirm();
      });
    }
    modalRefs = {
      overlay,
      dialog,
      primary,
      cancel,
      close,
      input,
      errorRoot: errEls.root,
      errorText: errEls.text
    };
    close.addEventListener("click", () => {
      if (state.modal && !state.modal.busy) closeModal(true);
    });
    cancel.addEventListener("click", () => {
      if (state.modal && !state.modal.busy) closeModal(true);
    });
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay && state.modal && !state.modal.busy) closeModal(true);
    });
    document.body.append(overlay);
    overlay.append(dialog);
    document.documentElement.classList.add("hv-modal-open");
    setInert(true);
    document.addEventListener("keydown", onModalKeydown, true);
    if (input) {
      try {
        input.focus();
        input.select();
      } catch (_) {
      }
    } else {
      try {
        cancel.focus();
      } catch (_) {
      }
    }
  }
  function closeModal(restoreFocus) {
    const m = state.modal;
    if (!m) return;
    document.removeEventListener("keydown", onModalKeydown, true);
    document.documentElement.classList.remove("hv-modal-open");
    if (modalRefs) {
      modalRefs.overlay.remove();
      modalRefs = null;
    }
    state.modal = null;
    setInert(false);
    if (restoreFocus) {
      let target = null;
      if (m.returnFocus && m.returnFocus.isConnected) target = m.returnFocus;
      if (!target && appEl) target = appEl.querySelector("#hv-tab-" + state.currentCategory);
      if (target) {
        try {
          target.focus();
        } catch (_) {
        }
      }
    }
  }
  function validateModal() {
    const m = state.modal;
    const portal = state.portal;
    if (!m) return;
    let valid = false;
    if (portal && !portal.voting && portal.nomination.state === "open" && portal.selected_period === m.period) {
      const nc = nomCategoryOf(portal.nomination, m.category);
      const list = nc && Array.isArray(nc.entries) ? nc.entries : [];
      valid = list.some((e) => e && e.id === m.id);
    }
    if (!valid) {
      const msg = m.error;
      closeModal(false);
      if (msg) toast(msg, "error");
    }
  }
  async function handleEditSubmit() {
    const m = state.modal;
    if (!m || m.kind !== "edit" || m.busy) return;
    const problem = validateNominee(m.value);
    if (problem) {
      setModalError(problem);
      focusModalInput();
      return;
    }
    const modal = m;
    const myEpoch = state.epoch;
    modal.busy = true;
    setModalError("");
    syncModalBusy();
    let ok = false;
    let message = "";
    try {
      const args = { p_id: modal.id, p_name: modal.value };
      await rpc("honor_vote_nomination_update", args);
      ok = true;
    } catch (e) {
      message = errText(e);
    }
    if (myEpoch !== state.epoch) return;
    if (ok) {
      const display = modal.value.trim();
      closeModal(false);
      toast("已修改为「" + display + "」");
      state.pendingNotice = "提名已修改，但页面数据刷新失败。";
      await loadPortal({ keepOnError: false, focus: "#hv-tab-" + modal.category });
      return;
    }
    modal.busy = false;
    syncModalBusy();
    setModalError(message);
    await loadPortal({ keepOnError: true });
  }
  async function handleWithdrawConfirm() {
    const m = state.modal;
    if (!m || m.kind !== "withdraw" || m.busy) return;
    const modal = m;
    const myEpoch = state.epoch;
    modal.busy = true;
    setModalError("");
    syncModalBusy();
    let ok = false;
    let message = "";
    try {
      const args = { p_id: modal.id };
      await rpc("honor_vote_nomination_withdraw", args);
      ok = true;
    } catch (e) {
      message = errText(e);
    }
    if (myEpoch !== state.epoch) return;
    if (ok) {
      closeModal(false);
      toast("已撤回提名");
      state.pendingNotice = "提名已撤回，但页面数据刷新失败。";
      await loadPortal({ keepOnError: false, focus: "#hv-tab-" + modal.category });
      return;
    }
    modal.busy = false;
    syncModalBusy();
    setModalError(message);
    await loadPortal({ keepOnError: true });
  }
  var popoverState = null;
  var popoverSeq = 0;
  function positionPopover() {
    const p = popoverState;
    if (!p) return;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const margin = 10;
    const gap = 8;
    const a = p.anchor.getBoundingClientRect();
    const r = p.el.getBoundingClientRect();
    const pw = r.width;
    const ph = r.height;
    let left = a.left;
    if (left + pw > vw - margin) left = a.right - pw;
    if (left > vw - margin - pw) left = vw - margin - pw;
    if (left < margin) left = margin;
    let top = a.bottom + gap;
    if (top + ph > vh - margin) {
      const above = a.top - gap - ph;
      top = above >= margin ? above : Math.max(margin, vh - margin - ph);
    }
    if (top < margin) top = margin;
    p.el.style.left = Math.round(left) + "px";
    p.el.style.top = Math.round(top) + "px";
  }
  function closePopover(restoreFocus) {
    const p = popoverState;
    if (!p) return;
    popoverState = null;
    if (p.hideTimer) {
      window.clearTimeout(p.hideTimer);
      p.hideTimer = 0;
    }
    if (p.vpTimer) {
      window.clearTimeout(p.vpTimer);
      p.vpTimer = 0;
    }
    document.removeEventListener("pointerdown", p.onDocDown, true);
    document.removeEventListener("keydown", p.onKey, true);
    window.removeEventListener("resize", p.onViewport);
    window.removeEventListener("scroll", p.onViewport, true);
    p.anchor.setAttribute("aria-expanded", "false");
    p.anchor.removeAttribute("aria-controls");
    p.el.remove();
    if (restoreFocus && p.anchor.isConnected) {
      const anchor = p.anchor;
      const ensure = () => {
        if (anchor.isConnected && document.activeElement !== anchor) {
          try {
            anchor.focus();
          } catch (_) {
          }
        }
      };
      ensure();
      const onRelease = (ev) => {
        if (ev.key !== "Escape") return;
        window.removeEventListener("keyup", onRelease, true);
        ensure();
        window.setTimeout(ensure, 0);
      };
      window.addEventListener("keyup", onRelease, true);
      window.setTimeout(ensure, 0);
      window.setTimeout(() => {
        window.removeEventListener("keyup", onRelease, true);
        ensure();
      }, 160);
      window.setTimeout(ensure, 420);
    }
  }
  function scheduleHidePopover(state2) {
    if (popoverState !== state2 || state2.pinned) return;
    if (state2.hideTimer) window.clearTimeout(state2.hideTimer);
    state2.hideTimer = window.setTimeout(() => {
      if (popoverState === state2 && !state2.pinned) closePopover(false);
    }, 200);
  }
  function openPopover(anchor, pinned, build) {
    if (popoverState && popoverState.anchor === anchor) {
      if (pinned) popoverState.pinned = true;
      return;
    }
    if (popoverState) closePopover(false);
    const id = "hv-pop-" + ++popoverSeq;
    const box = el("div", "hv-pop");
    box.id = id;
    box.setAttribute("role", "tooltip");
    box.append(build());
    document.body.append(box);
    anchor.setAttribute("aria-expanded", "true");
    anchor.setAttribute("aria-controls", id);
    const state2 = {
      anchor,
      el: box,
      pinned,
      hideTimer: 0,
      vpTimer: 0,
      onDocDown: () => {
      },
      onKey: () => {
      },
      onViewport: () => {
      }
    };
    state2.onDocDown = (ev) => {
      if (popoverState !== state2) return;
      const t = ev.target;
      if (t && (box.contains(t) || anchor.contains(t))) return;
      closePopover(false);
    };
    state2.onKey = (ev) => {
      if (popoverState !== state2) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        closePopover(true);
      } else if (ev.key === "Tab") {
        closePopover(false);
      }
    };
    state2.onViewport = () => {
      if (popoverState !== state2) return;
      positionPopover();
      if (state2.vpTimer) window.clearTimeout(state2.vpTimer);
      state2.vpTimer = window.setTimeout(() => {
        state2.vpTimer = 0;
        if (popoverState !== state2) return;
        const a = anchor.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight || document.documentElement.clientHeight;
        if (a.bottom < 0 || a.top > vh || a.right < 0 || a.left > vw) closePopover(false);
        else positionPopover();
      }, 180);
    };
    box.addEventListener("mouseenter", () => {
      if (popoverState !== state2) return;
      if (state2.hideTimer) {
        window.clearTimeout(state2.hideTimer);
        state2.hideTimer = 0;
      }
    });
    box.addEventListener("mouseleave", () => {
      scheduleHidePopover(state2);
    });
    document.addEventListener("pointerdown", state2.onDocDown, true);
    document.addEventListener("keydown", state2.onKey, true);
    window.addEventListener("resize", state2.onViewport);
    window.addEventListener("scroll", state2.onViewport, true);
    popoverState = state2;
    positionPopover();
  }
  function infoButton(label, build) {
    const btn = el("button", "hv-info-btn");
    btn.type = "button";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-expanded", "false");
    btn.append(icon("info"));
    btn.addEventListener("mouseenter", () => {
      openPopover(btn, false, build);
    });
    btn.addEventListener("mouseleave", () => {
      if (popoverState && popoverState.anchor === btn) scheduleHidePopover(popoverState);
    });
    btn.addEventListener("click", () => {
      if (popoverState && popoverState.anchor === btn) {
        if (popoverState.pinned) closePopover(true);
        else popoverState.pinned = true;
      } else {
        openPopover(btn, true, build);
      }
    });
    return btn;
  }
  function buildNominationRules() {
    const portal = state.portal;
    const guest = !portal || portal.actor.kind !== "account";
    const box = el("div", "hv-pop-body");
    box.append(el("p", "hv-pop-title", "提名规则"));
    const list = el("ul", "hv-pop-list");
    list.append(el("li", void 0, guest ? "你现在是游客：按当前网络计，每个项目最多提名 3 个；登录账号每个项目最多 5 个。三个项目分别计算名额。" : "你现在已登录：每个项目最多提名 5 个；游客按当前网络计，每个项目最多 3 个。三个项目分别计算名额。"));
    list.append(el("li", void 0, "同一个项目里，同一个昵称只能提名一次。"));
    list.append(el("li", void 0, "提名截止前，本人可以修改或撤回自己的提名。"));
    box.append(list);
    return box;
  }
  function buildVotingRules() {
    const box = el("div", "hv-pop-body");
    box.append(el("p", "hv-pop-title", "投票规则"));
    const list = el("ul", "hv-pop-list");
    const rules = [
      "每个项目只投一次，投出后票和理由都不能修改；三个项目独立，可以只投其中一项或几项。",
      "理由选填，每条最多 100 字。可以统一写给所有候选人，也可以分别写给每位候选人。",
      "不匿名时会以你的昵称署名并展示在荣誉榜上；勾选匿名只在荣誉榜隐藏署名，后台仍会保留署名和内容供审核。",
      "投票期间公开页不显示理由内容，票数排行只对已投本项目的人可见；投票结束后，已投的人仍可查看排行。"
    ];
    for (const rule of rules) list.append(el("li", void 0, rule));
    box.append(list);
    return box;
  }
  function readPeriodFromUrl() {
    try {
      const v = new URLSearchParams(location.search).get("period") || "";
      return PERIOD_RE.test(v) ? v : "";
    } catch (_) {
      return "";
    }
  }
  async function boot() {
    const root = document.getElementById("hv-app");
    if (!root) return;
    appEl = root;
    ensureToastWrap();
    state.booted = true;
    state.guestNick = readGuestNick();
    state.authKey = authKeyNow();
    const A = getAuth();
    if (A && typeof A.onChange === "function") A.onChange(handleAuthChange);
    state.requestedPeriod = readPeriodFromUrl();
    await loadPortal({ showLoading: true });
  }
  if (document.readyState === "loading" && !document.getElementById("hv-app")) {
    document.addEventListener("DOMContentLoaded", () => {
      void boot();
    }, { once: true });
  } else {
    void boot();
  }
})();
