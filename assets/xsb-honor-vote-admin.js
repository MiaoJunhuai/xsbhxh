/* 由 前端本地测试区/src/entries/honor-vote-admin.ts 构建生成（npm run build:ts），不要手改；改源码后重新构建。 */
"use strict";
(() => {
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
  function errStatus(e) {
    if (e && typeof e === "object" && typeof e.status === "number") return e.status;
    return null;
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

  // src/entries/honor-vote-admin.ts
  var ICON_PATHS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
    merge: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
    download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.6h.01"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    shield: '<path d="M12 3l7 2.8v5.4c0 4.4-2.8 7.7-7 9.8-4.2-2.1-7-5.4-7-9.8V5.8L12 3z"/><path d="M9 12l2.1 2.1L15.3 10"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.2A9.8 9.8 0 0 1 12 5c5 0 9 4 10 7a15 15 0 0 1-3 4.2"/><path d="M6.3 6.8A15 15 0 0 0 2 12c1 3 5 7 10 7a9.6 9.6 0 0 0 4.5-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    retry: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>',
    send: '<path d="M21 3L3 10.5l7 2.5 2.5 7L21 3z"/><path d="M10 13l4.5-4.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 6.5"/>',
    inbox: '<path d="M4 13l2.5-7.5h11L20 13"/><path d="M4 13v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5h-5.5l-1 2.5h-3l-1-2.5H4z"/>'
  };
  function icon(name) {
    const tpl = document.createElement("template");
    tpl.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + ICON_PATHS[name] + "</svg>";
    return tpl.content.firstElementChild;
  }
  function appendChild(parent, child) {
    if (child === null || child === void 0 || child === false) return;
    if (Array.isArray(child)) {
      for (const c of child) appendChild(parent, c);
      return;
    }
    parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  function h(tag, props, children) {
    const el = document.createElement(tag);
    const p = props || {};
    if (p.class) el.className = p.class;
    if (p.text !== void 0) el.textContent = p.text;
    if (p.attrs) {
      for (const k of Object.keys(p.attrs)) {
        const v = p.attrs[k];
        if (v === null || v === void 0 || v === false) continue;
        el.setAttribute(k, v === true ? "" : String(v));
      }
    }
    if (p.value !== void 0) el.value = p.value;
    if (p.checked !== void 0) el.checked = p.checked;
    if (p.on) {
      for (const type of Object.keys(p.on)) el.addEventListener(type, p.on[type]);
    }
    if (children) {
      for (const c of children) appendChild(el, c);
    }
    return el;
  }
  function clearEl(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
  function makeButton(o) {
    let cls = "vv-btn";
    if (o.variant === "primary") cls += " vv-btn--primary";
    else if (o.variant === "danger") cls += " vv-btn--danger";
    else if (o.variant === "outline") cls += " vv-btn--outline";
    else if (o.variant === "ghost") cls += " vv-btn--ghost";
    if (o.small) cls += " vv-btn--small";
    if (o.extraClass) cls += " " + o.extraClass;
    const attrs = { type: o.type || "button" };
    if (o.id) attrs.id = o.id;
    if (o.attrs) for (const k of Object.keys(o.attrs)) attrs[k] = o.attrs[k];
    const b = h("button", { class: cls, attrs, on: o.onClick ? { click: o.onClick } : void 0 });
    if (o.icon) b.appendChild(icon(o.icon));
    b.appendChild(h("span", { class: "vadm-btn-label", text: o.label }));
    return b;
  }
  function setButtonLabel(b, text) {
    const l = b.querySelector(".vadm-btn-label");
    if (l) l.textContent = text;
  }
  var BJ_OFFSET_MS = 8 * 3600 * 1e3;
  function fmtBeijing(iso) {
    if (!iso) return "—";
    const ms = Date.parse(iso);
    if (!isFinite(ms)) return "—";
    const d = new Date(ms + BJ_OFFSET_MS);
    const p2 = (n) => n < 10 ? "0" + n : String(n);
    return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()) + " " + p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes());
  }
  function fmtPeriod(period) {
    const m = /^(\d{4})-(\d{2})$/.exec(period);
    return m ? m[1] + " 年 " + Number(m[2]) + " 月" : period;
  }
  function cpLength(s) {
    return Array.from(s).length;
  }
  function projectName(key) {
    return categoryName(key);
  }
  function orderedCategories(round) {
    const list = Array.isArray(round.categories) ? round.categories : [];
    return CATEGORY_META.map((m) => {
      const found = list.find((c) => c && c.key === m.key);
      if (found) {
        return {
          key: found.key,
          name: found.name || m.name,
          max_picks: found.max_picks,
          candidate_count: typeof found.candidate_count === "number" ? found.candidate_count : Array.isArray(found.candidates) ? found.candidates.length : 0,
          ballots_count: typeof found.ballots_count === "number" ? found.ballots_count : 0,
          total_votes: typeof found.total_votes === "number" ? found.total_votes : 0,
          candidates: Array.isArray(found.candidates) ? found.candidates : []
        };
      }
      return { key: m.key, name: m.name, max_picks: null, candidate_count: 0, ballots_count: 0, total_votes: 0, candidates: [] };
    });
  }
  function sanitizeRound(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.categories)) {
      throw new Error("后台返回的名单数据格式不正确，请稍后重试");
    }
    return {
      now: raw.now,
      period: raw.period,
      mode: raw.mode,
      nomination: raw.nomination || { opens_at: "", closes_at: "" },
      published: raw.published === true,
      published_at: raw.published_at || null,
      ends_at: raw.ends_at || null,
      is_open: raw.is_open === true,
      can_edit_draft: raw.can_edit_draft === true,
      can_add_candidate: raw.can_add_candidate === true,
      can_edit_candidates: raw.can_edit_candidates === true,
      categories: raw.categories,
      reasons: Array.isArray(raw.reasons) ? raw.reasons : []
    };
  }
  function canAdd(r) {
    return r.mode === "draft" && r.can_add_candidate === true;
  }
  function isEditable(r) {
    if (r.mode === "draft") return r.can_edit_draft === true;
    if (r.mode === "published") return r.can_edit_candidates === true;
    return false;
  }
  function canExportNow(r) {
    return r.mode === "published" && r.published === true && r.is_open === false;
  }
  function phaseOf(r) {
    switch (r.mode) {
      case "upcoming":
        return "提名未开始";
      case "nominating":
        return "提名进行中";
      case "draft":
        return "名单整理中";
      case "published":
        return r.is_open ? "投票进行中" : "投票已结束";
      default:
        return "";
    }
  }
  function heroTimes(r) {
    const nom = r.nomination || { opens_at: "", closes_at: "" };
    if (r.mode === "upcoming") {
      return [
        { label: "提名开放", value: fmtBeijing(nom.opens_at) },
        { label: "提名截止", value: fmtBeijing(nom.closes_at) }
      ];
    }
    if (r.mode === "nominating") {
      return [
        { label: "提名开放", value: fmtBeijing(nom.opens_at) },
        { label: "提名截止", value: fmtBeijing(nom.closes_at) }
      ];
    }
    if (r.mode === "draft") {
      return [
        { label: "提名截止", value: fmtBeijing(nom.closes_at) },
        { label: "投票尚未发布" }
      ];
    }
    if (r.mode === "published") {
      if (r.is_open) {
        return [
          { label: "发布于", value: fmtBeijing(r.published_at) },
          { label: "投票截止", value: fmtBeijing(r.ends_at) }
        ];
      }
      return [
        { label: "发布于", value: fmtBeijing(r.published_at) },
        { label: "已于", value: fmtBeijing(r.ends_at), suffix: " 结束" }
      ];
    }
    return [];
  }
  function periodStateText(st) {
    switch (st) {
      case "upcoming":
        return "提名未开始";
      case "nominating":
        return "提名进行中";
      case "collecting":
        return "名单整理中";
      case "voting":
        return "投票进行中";
      case "ended":
        return "投票已结束";
      default:
        return "";
    }
  }
  function classifyFailure(e) {
    const status = errStatus(e);
    const msg = errText(e);
    const rawCode = e && typeof e === "object" ? e.code : void 0;
    const code = typeof rawCode === "string" ? rawCode : "";
    if (msg.indexOf("请先登录管理员账号") >= 0 || msg.indexOf("登录状态已失效") >= 0) return "login";
    if (code === "42501" || msg.indexOf("仅管理员可用") >= 0 || /permission denied/i.test(msg)) return "forbidden";
    if (status === 401) return "login";
    if (status === 403) return "forbidden";
    if (/^(Invalid JWT|JWT expired|Token has expired)/i.test(msg.trim())) return "login";
    return "other";
  }
  function validateCandidateName(raw) {
    const name = raw.trim();
    if (!name) return { name, error: "请输入候选人昵称" };
    if (cpLength(name) > 20) return { name, error: "昵称最多 20 个字（当前 " + cpLength(name) + " 字）" };
    if (/[\u0000-\u001f\u007f]/.test(name)) return { name, error: "昵称不能包含换行或控制字符" };
    return { name, error: "" };
  }
  function normalizeReasonRaw(raw) {
    return raw.replace(/\r\n?/g, "\n").trim();
  }
  function validateReasonInput(raw) {
    const text = normalizeReasonRaw(raw);
    const count = cpLength(text);
    if (count < 1) return { text, count, error: "理由不能改成空白；不想展示请使用隐藏" };
    if (count > 100) return { text, count, error: "每条理由最多 100 个字，请删减后再保存（当前 " + count + " 字）" };
    return { text, count, error: "" };
  }
  function validatePublishInputs(round, picks) {
    const cats = orderedCategories(round);
    const errors = { leader: "", healer: "", buddy: "" };
    const settings = { leader: 1, healer: 1, buddy: 1 };
    let first = null;
    for (const m of CATEGORY_META) {
      const cat = cats.find((c) => c.key === m.key);
      const count = cat ? cat.candidates.length : 0;
      const raw = String(picks[m.key] === void 0 || picks[m.key] === null ? "" : picks[m.key]).trim();
      let err = "";
      if (count < 1) {
        err = "「" + m.name + "」还没有候选人，请先在名单里新增候选人";
      } else if (!/^[0-9]+$/.test(raw)) {
        err = "「" + m.name + "」请填写整数（1～" + count + " 之间）";
      } else {
        const n = parseInt(raw, 10);
        if (n < 1 || n > count) err = "「" + m.name + "」每人最多可选人数需在 1～" + count + " 之间（当前候选人数 " + count + " 人）";
        else settings[m.key] = n;
      }
      if (err) {
        errors[m.key] = err;
        if (!first) first = m.key;
      }
    }
    return { ok: first === null, settings, errors, first };
  }
  function safeFileStem(period) {
    return /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(period) ? period : "export";
  }
  var CSV_HEADERS = ["项目", "名次", "候选人", "得票数", "投票理由", "署名", "是否匿名", "理由是否经管理员修改"];
  function csvField(v) {
    const s = v === null || v === void 0 ? "" : String(v);
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function buildCsvText(data) {
    const lines = [CSV_HEADERS.map(csvField).join(",")];
    const cats = Array.isArray(data.categories) ? data.categories : [];
    for (const cat of cats) {
      const catName = cat && cat.name !== void 0 && cat.name !== null ? String(cat.name) : "";
      const cands = cat && Array.isArray(cat.candidates) ? cat.candidates : [];
      for (const c of cands) {
        const base = [catName, c.rank, c.name, c.votes];
        const reasons = Array.isArray(c.reasons) ? c.reasons : [];
        if (reasons.length === 0) {
          lines.push(base.concat(["", "", "", ""]).map(csvField).join(","));
          continue;
        }
        for (const r of reasons) {
          const anon = r.anonymous === true;
          const author = anon ? "" : r.author === null || r.author === void 0 ? "" : String(r.author);
          const edited = r.was_edited === true ? "是" : "否";
          const reasonText = r.text === null || r.text === void 0 ? "" : String(r.text);
          lines.push(base.concat([reasonText, author, anon ? "是" : "否", edited]).map(csvField).join(","));
        }
      }
    }
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }
  var state = {
    view: "loading",
    loginReason: "off",
    errorMsg: "",
    overview: null,
    period: "",
    round: null,
    loadingPeriod: false,
    category: "leader",
    reasonCategory: "all",
    reasonStatus: "all",
    picks: { leader: "1", healer: "1", buddy: "1" },
    addInputs: { leader: "", healer: "", buddy: "" },
    addErrors: { leader: "", healer: "", buddy: "" },
    pubErrors: { leader: "", healer: "", buddy: "" },
    addBusy: false,
    exporting: null
  };
  var loadSeq = 0;
  function resetErrors() {
    state.addErrors = { leader: "", healer: "", buddy: "" };
    state.pubErrors = { leader: "", healer: "", buddy: "" };
  }
  function syncPicks(reset) {
    if (!state.round) return;
    const cats = orderedCategories(state.round);
    for (const m of CATEGORY_META) {
      const cat = cats.find((c) => c.key === m.key);
      const count = cat ? cat.candidates.length : 0;
      if (reset || count < 1) {
        state.picks[m.key] = "1";
        continue;
      }
      const raw = state.picks[m.key];
      if (!/^[0-9]+$/.test(raw)) {
        state.picks[m.key] = "1";
        continue;
      }
      let n = parseInt(raw, 10);
      if (n < 1) n = 1;
      if (n > count) n = count;
      state.picks[m.key] = String(n);
    }
  }
  var toastWrap = null;
  function toast(msg, isError = false) {
    if (!toastWrap || !toastWrap.isConnected) {
      toastWrap = h("div", { class: "vv-toast-wrap", attrs: { id: "vadm-toasts", role: "status", "aria-live": "polite" } });
      document.body.appendChild(toastWrap);
    }
    const el = h("div", { class: "vv-toast" + (isError ? " is-error" : ""), text: msg, attrs: isError ? { role: "alert" } : void 0 });
    toastWrap.appendChild(el);
    window.setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, isError ? 4800 : 2800);
  }
  var activeDialog = null;
  var dialogSeq = 0;
  function focusableIn(root) {
    const list = Array.from(root.querySelectorAll("button, input, textarea, select, a[href], summary, [tabindex]"));
    return list.filter((el) => {
      if (el.disabled) return false;
      if (el.getAttribute("aria-hidden") === "true") return false;
      if (el.tabIndex < 0) return false;
      if (el.hidden) return false;
      if (el.closest("[hidden]")) return false;
      if (el.getClientRects().length === 0) return false;
      return true;
    });
  }
  function openDialog(opts) {
    if (activeDialog) activeDialog.close(false);
    let trigger = opts.trigger || null;
    if (!trigger) {
      const ae = document.activeElement;
      if (ae instanceof HTMLElement && ae !== document.body && ae !== document.documentElement) trigger = ae;
    }
    const titleId = "vadm-dialog-title-" + ++dialogSeq;
    let closed = false;
    let downOnOverlay = false;
    let savedDisabled = [];
    const overlay = h("div", { class: "vv-overlay vadm-overlay" });
    const closeBtn = h("button", { class: "vv-modal-close", attrs: { type: "button", "aria-label": "关闭弹窗" }, on: { click: () => ctx.close(true) } }, [icon("x")]);
    const head = h("div", { class: "vv-modal-head" }, [
      h("h2", { class: "vv-modal-title", text: opts.title, attrs: { id: titleId } }),
      closeBtn
    ]);
    const body = h("div", { class: "vv-modal-body vadm-modal-body" });
    const errorEl = h("p", { class: "vv-error vadm-dialog-error", attrs: { role: "alert", hidden: true } });
    const actions = h("div", { class: "vv-modal-actions vadm-modal-actions" });
    const dialog = h("div", {
      class: "vv-modal vadm-modal",
      attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": titleId, tabindex: "-1" }
    }, [head, body, errorEl, actions]);
    overlay.appendChild(dialog);
    const onKey = (ev) => {
      if (activeDialog !== ctx) return;
      if (ev.key === "Escape") {
        if (ctx.busy) return;
        ev.preventDefault();
        ev.stopPropagation();
        ctx.close(true);
        return;
      }
      if (ev.key === "Tab") {
        const items = focusableIn(dialog);
        if (items.length === 0) {
          ev.preventDefault();
          dialog.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (ev.shiftKey) {
          if (active === first || !(active instanceof Node) || !dialog.contains(active)) {
            ev.preventDefault();
            last.focus();
          }
        } else if (active === last || !(active instanceof Node) || !dialog.contains(active)) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    overlay.addEventListener("mousedown", (ev) => {
      downOnOverlay = ev.target === overlay;
    });
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay && downOnOverlay && !ctx.busy) ctx.close(true);
      downOnOverlay = false;
    });
    let ctx;
    ctx = {
      dialog,
      body,
      actions,
      busy: false,
      trigger,
      setError(message) {
        errorEl.textContent = message || "";
        errorEl.hidden = !message;
      },
      setBusy(busy) {
        if (busy === ctx.busy) return;
        const controls = Array.from(dialog.querySelectorAll("button, input, textarea, select"));
        if (busy) {
          savedDisabled = controls.map((el) => el.disabled);
          for (const el of controls) el.disabled = true;
        } else {
          controls.forEach((el, i) => {
            el.disabled = savedDisabled[i] === true;
          });
        }
        ctx.busy = busy;
        dialog.setAttribute("aria-busy", busy ? "true" : "false");
      },
      close(restoreFocus = true) {
        if (closed) return;
        closed = true;
        document.removeEventListener("keydown", onKey, true);
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        if (activeDialog === ctx) activeDialog = null;
        if (restoreFocus) {
          let target2 = trigger;
          if (!target2 || !target2.isConnected) target2 = null;
          if (target2) {
            try {
              target2.focus({ preventScroll: true });
            } catch (_) {
              target2.focus();
            }
          }
        }
      }
    };
    activeDialog = ctx;
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    opts.build(ctx);
    let target = null;
    if (opts.initialFocus) {
      try {
        target = opts.initialFocus();
      } catch (_) {
        target = null;
      }
    }
    if (target && target.isConnected && !target.disabled && target.getClientRects().length > 0) {
      target.focus();
      if (opts.selectInitial && target instanceof HTMLInputElement) {
        try {
          target.select();
        } catch (_) {
        }
      }
    } else {
      dialog.focus();
    }
    return ctx;
  }
  function handleLoadFailure(e) {
    const kind = classifyFailure(e);
    if (kind === "login") {
      showLogin();
      return;
    }
    if (kind === "forbidden") {
      showForbidden();
      return;
    }
    showError(errText(e));
  }
  function handleActionAuth(e) {
    const kind = classifyFailure(e);
    if (kind === "login") {
      showLogin();
      return true;
    }
    if (kind === "forbidden") {
      showForbidden();
      return true;
    }
    return false;
  }
  function showLogin() {
    if (activeDialog) activeDialog.close(false);
    const st = authApi().state();
    state.view = "login";
    state.loginReason = st === "on" ? "expired" : st === "expired" ? "expired" : "off";
    state.overview = null;
    state.round = null;
    state.loadingPeriod = false;
    state.addBusy = false;
    state.exporting = null;
    state.errorMsg = "";
    resetErrors();
    render();
  }
  function showForbidden() {
    if (activeDialog) activeDialog.close(false);
    state.view = "forbidden";
    state.overview = null;
    state.round = null;
    state.loadingPeriod = false;
    state.addBusy = false;
    state.exporting = null;
    state.errorMsg = "";
    resetErrors();
    render();
  }
  function showError(message) {
    if (activeDialog) activeDialog.close(false);
    state.view = "error";
    state.errorMsg = message || "操作没有成功，请稍后再试";
    state.overview = null;
    state.round = null;
    state.loadingPeriod = false;
    state.addBusy = false;
    state.exporting = null;
    resetErrors();
    render();
  }
  function periodFromUrl() {
    try {
      const p = new URLSearchParams(location.search).get("period") || "";
      return /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(p) ? p : "";
    } catch (_) {
      return "";
    }
  }
  function syncUrl(period, replace) {
    try {
      const url = new URL(location.href);
      if (period) url.searchParams.set("period", period);
      else url.searchParams.delete("period");
      const next = url.pathname + (url.search || "") + url.hash;
      if (replace) history.replaceState({ vadmPeriod: period }, "", next);
      else history.pushState({ vadmPeriod: period }, "", next);
    } catch (_) {
    }
  }
  function choosePeriod(ov, wanted) {
    const list = Array.isArray(ov.periods) ? ov.periods : [];
    const periods = list.map((p) => p.period);
    if (wanted && periods.indexOf(wanted) >= 0) return wanted;
    if (ov.default_period && periods.indexOf(ov.default_period) >= 0) return ov.default_period;
    return periods.length ? periods[0] : "";
  }
  async function bootstrap(opts = {}) {
    const my = ++loadSeq;
    if (activeDialog) activeDialog.close(false);
    state.view = "loading";
    state.round = null;
    state.overview = null;
    state.loadingPeriod = true;
    state.errorMsg = "";
    state.addBusy = false;
    state.exporting = null;
    resetErrors();
    if (opts.keepPeriod !== void 0) state.period = opts.keepPeriod || "";
    if (opts.fresh) {
      state.picks = { leader: "1", healer: "1", buddy: "1" };
      state.addInputs = { leader: "", healer: "", buddy: "" };
      state.reasonCategory = "all";
      state.reasonStatus = "all";
    }
    render();
    let ov;
    try {
      ov = await rpc("honor_vote_admin_overview", {}, true);
    } catch (e) {
      if (my !== loadSeq) return;
      state.loadingPeriod = false;
      handleLoadFailure(e);
      return;
    }
    if (my !== loadSeq) return;
    if (!ov || typeof ov !== "object" || !Array.isArray(ov.periods)) {
      state.loadingPeriod = false;
      showError("后台返回的期次数据格式不正确，请稍后重试");
      return;
    }
    if (authApi().state() !== "on") {
      showLogin();
      return;
    }
    const wanted = opts.keepPeriod !== void 0 ? opts.keepPeriod : periodFromUrl();
    const period = choosePeriod(ov, wanted);
    state.period = period;
    state.overview = ov;
    syncUrl(period, true);
    if (!period) {
      state.loadingPeriod = false;
      state.view = "ready";
      state.round = null;
      render();
      return;
    }
    let raw;
    try {
      raw = await rpc("honor_vote_admin_round", { p_period: period }, true);
    } catch (e) {
      if (my !== loadSeq) return;
      state.loadingPeriod = false;
      handleLoadFailure(e);
      return;
    }
    if (my !== loadSeq) return;
    if (authApi().state() !== "on") {
      showLogin();
      return;
    }
    try {
      state.round = sanitizeRound(raw);
    } catch (e) {
      state.loadingPeriod = false;
      showError(errText(e));
      return;
    }
    state.loadingPeriod = false;
    state.view = "ready";
    syncPicks(opts.fresh === true);
    render();
  }
  async function refreshRoundAfterAction(onRendered) {
    const period = state.period;
    let raw;
    try {
      raw = await rpc("honor_vote_admin_round", { p_period: period }, true);
    } catch (e) {
      if (handleActionAuth(e)) return false;
      showError("操作已提交，但刷新名单失败：" + errText(e));
      return false;
    }
    if (state.view !== "ready" || state.period !== period) return false;
    try {
      state.round = sanitizeRound(raw);
    } catch (e) {
      showError("操作已提交，但刷新名单失败：" + errText(e));
      return false;
    }
    syncPicks(false);
    resetErrors();
    state.addBusy = false;
    render();
    if (onRendered) onRendered();
    return true;
  }
  async function selectPeriod(period, pushHistory, fromClick) {
    if (state.view !== "ready" || state.loadingPeriod) return;
    if (state.addBusy || state.exporting) return;
    const ov = state.overview;
    if (!ov || !Array.isArray(ov.periods) || !ov.periods.some((p) => p.period === period)) return;
    if (period === state.period && state.round) return;
    const my = ++loadSeq;
    state.period = period;
    state.round = null;
    state.loadingPeriod = true;
    state.reasonCategory = "all";
    state.reasonStatus = "all";
    state.picks = { leader: "1", healer: "1", buddy: "1" };
    state.addInputs = { leader: "", healer: "", buddy: "" };
    resetErrors();
    syncUrl(period, !pushHistory);
    render();
    try {
      const raw = await rpc("honor_vote_admin_round", { p_period: period }, true);
      if (my !== loadSeq || state.view !== "ready" || state.period !== period) return;
      if (authApi().state() !== "on") {
        showLogin();
        return;
      }
      state.round = sanitizeRound(raw);
      state.loadingPeriod = false;
      syncPicks(false);
      render();
      if (fromClick) focusPeriodTab(period);
    } catch (e) {
      if (my !== loadSeq || state.view !== "ready" || state.period !== period) return;
      state.loadingPeriod = false;
      handleLoadFailure(e);
    }
  }
  function handleAuthChange(st) {
    if (st === "on") {
      if (state.view === "login" || state.view === "forbidden" || state.view === "error") {
        void bootstrap({ keepPeriod: state.period || void 0 });
      }
      return;
    }
    if (state.view === "ready" || state.view === "forbidden" || state.view === "error") {
      showLogin();
    } else if (state.view === "login") {
      state.loginReason = st === "expired" ? "expired" : "off";
      render();
    }
  }
  function onPopState() {
    if (state.view !== "ready" || !state.overview || state.loadingPeriod) return;
    if (state.addBusy || state.exporting) return;
    const cur = periodFromUrl();
    const target = choosePeriod(state.overview, cur);
    if (!target) return;
    if (target !== state.period) void selectPeriod(target, false, true);
    else if (cur !== target) syncUrl(target, true);
  }
  function focusEl(el) {
    if (!el || !el.isConnected) return;
    try {
      el.focus({ preventScroll: true });
    } catch (_) {
      el.focus();
    }
  }
  function focusCatTab(key) {
    focusEl(document.querySelector('[data-vadm-cat="' + key + '"]'));
  }
  function focusPeriodTab(period) {
    focusEl(document.querySelector('[data-vadm-period="' + period + '"]'));
  }
  function focusByData(attr, value) {
    focusEl(document.querySelector("[" + attr + '="' + value + '"]'));
  }
  function focusReasonsTitle() {
    focusEl(document.getElementById("vadm-reasons-title"));
  }
  function focusReasonCard(id) {
    const el = document.getElementById("vadm-reason-" + id);
    if (el) focusEl(el);
    else focusReasonsTitle();
  }
  function focusAddInput() {
    const el = document.getElementById("vadm-add-input");
    if (el instanceof HTMLInputElement && !el.disabled) focusEl(el);
  }
  function updateAddErrorDom(message) {
    const errEl = document.getElementById("vadm-add-error");
    const input = document.getElementById("vadm-add-input");
    if (errEl) {
      errEl.textContent = message;
      errEl.hidden = !message;
    }
    if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
  }
  function applyAddBusyDom(busy) {
    const input = document.getElementById("vadm-add-input");
    const btn = document.getElementById("vadm-add-submit");
    if (input instanceof HTMLInputElement) input.disabled = busy;
    if (btn instanceof HTMLButtonElement) {
      btn.disabled = busy;
      setButtonLabel(btn, busy ? "正在新增…" : "新增候选人");
      btn.setAttribute("aria-busy", busy ? "true" : "false");
    }
  }
  async function submitAdd() {
    const round = state.round;
    if (state.view !== "ready" || !round || state.addBusy || state.loadingPeriod) return;
    if (!canAdd(round)) return;
    const key = state.category;
    const raw = state.addInputs[key] || "";
    const v = validateCandidateName(raw);
    if (v.error) {
      state.addErrors[key] = v.error;
      updateAddErrorDom(v.error);
      focusAddInput();
      return;
    }
    state.addBusy = true;
    state.addErrors[key] = "";
    updateAddErrorDom("");
    applyAddBusyDom(true);
    let res;
    try {
      res = await rpc("honor_vote_admin_add_candidate", { p_period: state.period, p_category: key, p_name: v.name }, true);
    } catch (e) {
      state.addBusy = false;
      if (handleActionAuth(e)) return;
      const msg = errText(e);
      state.addErrors[key] = msg;
      updateAddErrorDom(msg);
      applyAddBusyDom(false);
      focusAddInput();
      return;
    }
    state.addBusy = false;
    state.addInputs[key] = "";
    state.addErrors[key] = "";
    const addedName = res && typeof res.name === "string" && res.name ? res.name : v.name;
    toast("已新增候选人「" + addedName + "」");
    await refreshRoundAfterAction(() => {
      focusAddInput();
    });
  }
  function openRenameDialog(c, trigger) {
    const round = state.round;
    if (!round || !isEditable(round)) return;
    const catKey = state.category;
    const published = round.mode === "published";
    const inputRef = { el: null };
    let busy = false;
    openDialog({
      title: "修改名字",
      trigger,
      selectInitial: true,
      initialFocus: () => inputRef.el,
      build(ctx) {
        ctx.body.appendChild(h("p", { class: "vadm-dialog-lead" }, [
          document.createTextNode("当前名字："),
          h("strong", { text: c.name })
        ]));
        const input = h("input", {
          class: "vv-input",
          value: c.name,
          attrs: { id: "vadm-rename-input", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "输入新名字（1～20 字）" }
        });
        inputRef.el = input;
        ctx.body.appendChild(h("div", { class: "vv-field vadm-dialog-field" }, [
          h("label", { class: "vv-label", attrs: { for: "vadm-rename-input" }, text: "新名字（1～20 字）" }),
          input
        ]));
        if (published) {
          ctx.body.appendChild(h("p", { class: "vv-note vadm-dialog-note" }, [
            icon("info"),
            h("span", { text: "发布后改名保存立即生效，原有票数保留。" })
          ]));
        }
        const cancel = makeButton({ label: "取消", onClick: () => ctx.close(true) });
        const confirm = makeButton({ label: "保存", variant: "primary", icon: "check", onClick: () => {
          void save();
        } });
        ctx.actions.appendChild(cancel);
        ctx.actions.appendChild(confirm);
        async function save() {
          if (busy) return;
          const v = validateCandidateName(input.value);
          if (v.error) {
            ctx.setError(v.error);
            focusEl(input);
            return;
          }
          busy = true;
          ctx.setError("");
          ctx.setBusy(true);
          setButtonLabel(confirm, "正在保存…");
          try {
            const res = await rpc("honor_vote_admin_rename_candidate", {
              p_period: state.period,
              p_category: catKey,
              p_id: c.id,
              p_name: v.name
            }, true);
            busy = false;
            ctx.close(false);
            const nm = res && typeof res.name === "string" && res.name ? res.name : v.name;
            toast("已改名为「" + nm + "」");
            await refreshRoundAfterAction(() => focusCatTab(catKey));
          } catch (e) {
            busy = false;
            ctx.setBusy(false);
            setButtonLabel(confirm, "保存");
            if (handleActionAuth(e)) return;
            ctx.setError(errText(e));
            focusEl(input);
          }
        }
        input.addEventListener("input", () => {
          if (!ctx.busy) ctx.setError("");
        });
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            void save();
          }
        });
      }
    });
  }
  function openDeleteDialog(c, trigger) {
    const round = state.round;
    if (!round || !isEditable(round)) return;
    const catKey = state.category;
    const published = round.mode === "published";
    const votes = published ? Number(c.votes) || 0 : 0;
    const normalLabel = published ? "确认删除" : "确认移除";
    const busyLabel = published ? "正在删除…" : "正在移除…";
    const cancelRef = { el: null };
    let busy = false;
    openDialog({
      title: "删除候选人",
      trigger,
      initialFocus: () => cancelRef.el,
      build(ctx) {
        ctx.body.appendChild(h("p", { class: "vadm-dialog-lead" }, [
          document.createTextNode("候选人："),
          h("strong", { text: c.name })
        ]));
        if (published) {
          ctx.body.appendChild(h("p", { class: "vadm-dialog-warn" }, [
            "该候选人目前有 ",
            h("strong", { text: String(votes) }),
            " 票，删除后这些票和写给 TA 的理由会作废，不可恢复；其他候选人的票不变。"
          ]));
        } else {
          ctx.body.appendChild(h("p", { class: "vadm-dialog-warn vadm-dialog-warn--soft" }, [
            "当前仍在投票发布前：删除只会从名单移除「",
            h("strong", { text: c.name }),
            "」，不会影响已发布内容。"
          ]));
        }
        const cancel = makeButton({ label: "取消", onClick: () => ctx.close(true) });
        cancelRef.el = cancel;
        const confirm = makeButton({ label: normalLabel, variant: "danger", icon: "trash", onClick: () => {
          void run();
        } });
        ctx.actions.appendChild(cancel);
        ctx.actions.appendChild(confirm);
        async function run() {
          if (busy) return;
          busy = true;
          ctx.setError("");
          ctx.setBusy(true);
          setButtonLabel(confirm, busyLabel);
          try {
            const res = await rpc("honor_vote_admin_delete_candidate", {
              p_period: state.period,
              p_category: catKey,
              p_id: c.id
            }, true);
            busy = false;
            ctx.close(false);
            if (published) {
              const n = res && typeof res.voided_votes === "number" ? res.voided_votes : votes;
              toast(n > 0 ? "已删除「" + c.name + "」，作废 " + n + " 票" : "已删除「" + c.name + "」");
            } else {
              toast("已从名单移除「" + c.name + "」");
            }
            await refreshRoundAfterAction(() => focusCatTab(catKey));
          } catch (e) {
            busy = false;
            ctx.setBusy(false);
            setButtonLabel(confirm, normalLabel);
            if (handleActionAuth(e)) return;
            ctx.setError(errText(e));
          }
        }
      }
    });
  }
  function openMergeDialog(a, trigger) {
    const round = state.round;
    if (!round || !isEditable(round)) return;
    const catKey = state.category;
    const cat = orderedCategories(round).find((c) => c.key === catKey);
    if (!cat) return;
    const published = round.mode === "published";
    const others = cat.candidates.filter((c) => c.id !== a.id);
    if (!others.length) return;
    const ui = { bId: null, keepWhich: "A", busy: false };
    const searchRef = { el: null };
    const votesText = (c) => published ? (Number(c.votes) || 0) + " 票" : "";
    const aName = a.name;
    openDialog({
      title: "合并候选人",
      trigger,
      initialFocus: () => searchRef.el,
      build(ctx) {
        const noteText = published ? "合并后只保留所选的名字。保留项的票数与另一项的票数合并；同一张票同时投过两项时只算保留项一票；写给被合并项的理由归到保留项供审核；原两项的名字不能与其他第三项重名。" : "仅整理名单：合并后只保留所选的名字，另一项从名单移除；此时尚未发布投票，不涉及票数。";
        ctx.body.appendChild(h("p", { class: "vv-note vadm-dialog-note" + (published ? " vv-note--warn" : "") }, [
          icon("info"),
          h("span", { text: noteText })
        ]));
        const aBox = h("div", { class: "vadm-merge-a" }, [
          h("span", { class: "vadm-merge-tag", text: "当前项 A" }),
          h("span", { class: "vadm-merge-name", text: aName }),
          published ? h("span", { class: "vadm-merge-votes", text: votesText(a) }) : null
        ]);
        ctx.body.appendChild(aBox);
        const searchId = "vadm-merge-search";
        const search = h("input", {
          attrs: { id: searchId, type: "text", autocomplete: "off", spellcheck: "false", placeholder: "搜索同项目的其他候选人", "aria-controls": "vadm-merge-list" }
        });
        searchRef.el = search;
        const searchWrap = h("div", { class: "vadm-merge-searchwrap" }, [icon("search"), search]);
        ctx.body.appendChild(h("div", { class: "vv-field vadm-merge-field" }, [
          h("label", { class: "vv-label", attrs: { for: searchId }, text: "与同项目的哪一项合并？" }),
          searchWrap
        ]));
        const entries = [];
        const list = h("div", { class: "vadm-merge-list", attrs: { id: "vadm-merge-list", role: "radiogroup", "aria-label": "选择要并入的另一位候选人" } });
        for (const o of others) {
          const radio = h("input", { attrs: { type: "radio", name: "vadm-merge-b", value: String(o.id) } });
          const nameEl = h("span", { class: "vadm-merge-optname", text: o.name });
          const votesEl = published ? h("span", { class: "vadm-merge-optvotes", text: votesText(o) }) : null;
          const label = h("label", { class: "vv-check vadm-merge-opt" }, [radio, nameEl, votesEl]);
          radio.addEventListener("change", () => {
            if (!radio.checked) return;
            ui.bId = o.id;
            ui.keepWhich = "A";
            ctx.setError("");
            renderKeep();
            updateSummary();
          });
          entries.push({ cand: o, label, lower: o.name.toLowerCase() });
          list.appendChild(label);
        }
        const noneEl = h("p", { class: "vadm-merge-none", text: "没有匹配的候选人", attrs: { hidden: true } });
        ctx.body.appendChild(h("div", { class: "vadm-merge-listwrap" }, [list, noneEl]));
        search.addEventListener("input", () => {
          if (!ctx.busy) ctx.setError("");
          const q = search.value.trim().toLowerCase();
          let shown = 0;
          for (const e of entries) {
            const hit = !q || e.lower.indexOf(q) >= 0;
            e.label.hidden = !hit;
            if (hit) shown++;
          }
          noneEl.hidden = shown > 0;
        });
        const keepWrap = h("div", { class: "vadm-merge-keep" });
        const summaryEl = h("p", { class: "vadm-merge-summary", attrs: { "aria-live": "polite" } });
        ctx.body.appendChild(keepWrap);
        ctx.body.appendChild(summaryEl);
        function currentChoice() {
          if (ui.bId === null) return null;
          const b = others.find((o) => o.id === ui.bId);
          if (!b) return null;
          if (ui.keepWhich === "B") return { keep: b, drop: a, keepName: b.name };
          return { keep: a, drop: b, keepName: a.name };
        }
        function renderKeep() {
          clearEl(keepWrap);
          if (ui.bId === null) {
            keepWrap.appendChild(h("p", { class: "vadm-merge-keep-hint", text: "选择另一项后，在这里决定保留哪个名字。" }));
            return;
          }
          const b = others.find((o) => o.id === ui.bId);
          if (!b) return;
          keepWrap.appendChild(h("div", { class: "vv-label vadm-merge-keep-label", text: "保留哪个名字？" }));
          const group = h("div", { class: "vadm-merge-keepopts", attrs: { role: "radiogroup", "aria-label": "选择要保留的名字" } });
          const mk = (which, cand, roleText) => {
            const radio = h("input", { attrs: { type: "radio", name: "vadm-merge-keep", value: which }, checked: ui.keepWhich === which });
            radio.addEventListener("change", () => {
              if (!radio.checked) return;
              ui.keepWhich = which;
              ctx.setError("");
              updateSummary();
            });
            return h("label", { class: "vadm-keep-opt vv-check" }, [
              radio,
              h("span", { class: "vadm-keep-opt-main" }, [
                h("span", { class: "vadm-keep-opt-name", text: cand.name }),
                h("span", { class: "vadm-keep-opt-role", text: roleText })
              ]),
              published ? h("span", { class: "vadm-merge-optvotes", text: votesText(cand) }) : null
            ]);
          };
          group.appendChild(mk("A", a, "保留当前项的名字"));
          group.appendChild(mk("B", b, "保留另一项的名字"));
          keepWrap.appendChild(group);
        }
        function updateSummary() {
          clearEl(summaryEl);
          const choice = currentChoice();
          if (!choice) return;
          summaryEl.appendChild(document.createTextNode("确认后保留名字「"));
          summaryEl.appendChild(h("strong", { text: choice.keepName }));
          summaryEl.appendChild(document.createTextNode("」，「" + choice.drop.name + "」并入其中。"));
        }
        renderKeep();
        const cancel = makeButton({ label: "取消", onClick: () => ctx.close(true) });
        const confirm = makeButton({ label: "确认合并", variant: "danger", icon: "merge", onClick: () => {
          void run();
        } });
        ctx.actions.appendChild(cancel);
        ctx.actions.appendChild(confirm);
        async function run() {
          if (ui.busy) return;
          const choice = currentChoice();
          if (!choice) {
            ctx.setError("请先选择要合并的另一位候选人");
            focusEl(search);
            return;
          }
          ui.busy = true;
          ctx.setError("");
          ctx.setBusy(true);
          setButtonLabel(confirm, "正在合并…");
          try {
            const res = await rpc("honor_vote_admin_merge_candidates", {
              p_period: state.period,
              p_category: catKey,
              p_keep_id: choice.keep.id,
              p_drop_id: choice.drop.id,
              p_keep_name: choice.keepName
            }, true);
            ui.busy = false;
            ctx.close(false);
            const finalName = res && typeof res.final_name === "string" && res.final_name ? res.final_name : choice.keepName;
            toast("已合并，保留名字「" + finalName + "」");
            await refreshRoundAfterAction(() => focusCatTab(catKey));
          } catch (e) {
            ui.busy = false;
            ctx.setBusy(false);
            setButtonLabel(confirm, "确认合并");
            if (handleActionAuth(e)) return;
            ctx.setError(errText(e));
          }
        }
      }
    });
  }
  function applyPublishErrors(errors) {
    for (const m of CATEGORY_META) {
      const row = document.querySelector('[data-vadm-pubrow="' + m.key + '"]');
      if (!row) continue;
      const errEl = row.querySelector(".vadm-pub-err");
      const input = row.querySelector(".vadm-step-input");
      const msg = errors[m.key] || "";
      if (errEl) {
        errEl.textContent = msg;
        errEl.hidden = !msg;
      }
      if (input) input.setAttribute("aria-invalid", msg ? "true" : "false");
    }
  }
  function clearPublishRowError(key) {
    state.pubErrors[key] = "";
    const row = document.querySelector('[data-vadm-pubrow="' + key + '"]');
    if (!row) return;
    const errEl = row.querySelector(".vadm-pub-err");
    const input = row.querySelector(".vadm-step-input");
    if (errEl) {
      errEl.textContent = "";
      errEl.hidden = true;
    }
    if (input) input.setAttribute("aria-invalid", "false");
  }
  function openPublishDialog(settings, trigger) {
    const round = state.round;
    if (!round || round.mode !== "draft") return;
    const cats = orderedCategories(round);
    const period = state.period;
    const cancelRef = { el: null };
    let busy = false;
    openDialog({
      title: "发布投票",
      trigger,
      initialFocus: () => cancelRef.el,
      build(ctx) {
        ctx.body.appendChild(h("p", { class: "vadm-dialog-lead" }, [
          document.createTextNode("期次："),
          h("strong", { text: fmtPeriod(period) })
        ]));
        const list = h("ul", { class: "vadm-pub-summary" });
        for (const m of CATEGORY_META) {
          const cat = cats.find((c) => c.key === m.key);
          const count = cat ? cat.candidates.length : 0;
          list.appendChild(h("li", { class: "vadm-pub-summary-row" }, [
            h("span", { class: "vadm-pub-summary-name", text: m.name }),
            h("span", { class: "vadm-pub-summary-cnt", text: "候选人 " + count + " 人" }),
            h("span", { class: "vadm-pub-summary-pick" }, [
              document.createTextNode("每人最多选 "),
              h("strong", { text: String(settings[m.key]) }),
              document.createTextNode(" 人")
            ])
          ]));
        }
        ctx.body.appendChild(list);
        const box = h("div", { class: "vadm-dialog-warn vadm-dialog-warn--publish" });
        box.appendChild(h("p", { class: "vadm-dialog-warn-title", text: "发布后不可撤回，也不能再改可投人数：" }));
        const consequences = [
          "整轮三个项目现在同时开始，发布后立刻对所有人可见可投，72 小时后自动结束。",
          "发布后不能再新增候选人，也不能修改可投人数。",
          "发布后仍可改名、删除或合并候选人，保存后立即生效。"
        ];
        const ul = h("ul", { class: "vadm-dialog-list" });
        for (const t of consequences) ul.appendChild(h("li", { text: t }));
        box.appendChild(ul);
        ctx.body.appendChild(box);
        const cancel = makeButton({ label: "取消", onClick: () => ctx.close(true) });
        cancelRef.el = cancel;
        const confirm = makeButton({ label: "确认发布", variant: "primary", icon: "send", onClick: () => {
          void run();
        } });
        ctx.actions.appendChild(cancel);
        ctx.actions.appendChild(confirm);
        async function run() {
          if (busy) return;
          busy = true;
          ctx.setError("");
          ctx.setBusy(true);
          setButtonLabel(confirm, "正在发布…");
          try {
            await rpc("honor_vote_admin_publish", {
              p_period: period,
              p_settings: { leader: settings.leader, healer: settings.healer, buddy: settings.buddy }
            }, true);
            busy = false;
            ctx.close(false);
            toast("投票已发布，三个项目现在开始投票");
            await bootstrap({ keepPeriod: period, fresh: true });
          } catch (e) {
            busy = false;
            ctx.setBusy(false);
            setButtonLabel(confirm, "确认发布");
            if (handleActionAuth(e)) return;
            ctx.setError(errText(e));
          }
        }
      }
    });
  }
  function reasonTargetsText(r) {
    const targets = Array.isArray(r.targets) ? r.targets : [];
    const names = targets.map((t) => t && typeof t.name === "string" ? t.name : "").filter((n) => n !== "");
    if (r.scope === "candidate") {
      return "写给：" + (names.length ? names.join("、") : "已不存在的候选人");
    }
    return "整票总理由 · 该票投给：" + (names.length ? names.join("、") : "无有效候选（票已作废）");
  }
  function authorDisplay(r) {
    const raw = typeof r.author_name === "string" ? r.author_name : "";
    return raw.trim() ? raw : "（未填昵称）";
  }
  function openEditReasonDialog(r, trigger) {
    const initial = typeof r.effective_text === "string" ? r.effective_text : typeof r.edited_text === "string" && r.edited_text !== null ? r.edited_text : r.original_text || "";
    const refs = { ta: null, count: null };
    let busy = false;
    openDialog({
      title: "修改理由",
      trigger,
      initialFocus: () => refs.ta,
      build(ctx) {
        ctx.body.appendChild(h("p", { class: "vadm-dialog-lead vadm-edit-owner", text: (r.category_name || projectName(r.category)) + " · " + reasonTargetsText(r) }));
        const ta = h("textarea", {
          class: "vv-textarea vadm-edit-textarea",
          value: initial,
          attrs: { id: "vadm-edit-textarea", rows: "4", spellcheck: "false", placeholder: "最多 100 字，可换行", "aria-describedby": "vadm-edit-count" }
        });
        refs.ta = ta;
        const countEl = h("span", { class: "vv-count", text: "0 / 100 字", attrs: { id: "vadm-edit-count" } });
        refs.count = countEl;
        ctx.body.appendChild(h("div", { class: "vv-field vadm-dialog-field" }, [
          h("label", { class: "vv-label", attrs: { for: "vadm-edit-textarea" }, text: "最终版理由（最多 100 字）" }),
          ta,
          h("div", { class: "vadm-edit-countrow" }, [
            h("span", { class: "vv-help", text: "保留换行，首尾空白保存时去掉" }),
            countEl
          ])
        ]));
        ctx.body.appendChild(h("p", { class: "vv-note vadm-dialog-note" }, [
          icon("info"),
          h("span", { text: "保留原文和修改记录；保存后立即成为最终版（上荣誉榜与导出都用它）；不改变匿名选择和票数。空白不能保存，不想展示请使用隐藏。" })
        ]));
        const updateCount = () => {
          const n = cpLength(normalizeReasonRaw(ta.value));
          if (refs.count) {
            refs.count.textContent = String(n) + " / 100 字";
            refs.count.classList.toggle("is-over", n > 100);
          }
          ta.setAttribute("aria-invalid", n > 100 ? "true" : "false");
        };
        updateCount();
        ta.addEventListener("input", () => {
          updateCount();
          if (!ctx.busy) ctx.setError("");
        });
        const cancel = makeButton({ label: "取消", onClick: () => ctx.close(true) });
        const confirm = makeButton({ label: "保存修改", variant: "primary", icon: "check", onClick: () => {
          void save();
        } });
        ctx.actions.appendChild(cancel);
        ctx.actions.appendChild(confirm);
        async function save() {
          if (busy) return;
          const v = validateReasonInput(ta.value);
          updateCount();
          if (v.error) {
            ctx.setError(v.error);
            focusEl(ta);
            return;
          }
          busy = true;
          ctx.setError("");
          ctx.setBusy(true);
          setButtonLabel(confirm, "正在保存…");
          try {
            await rpc("honor_vote_admin_edit_reason", {
              p_reason_id: r.id,
              p_text: v.text
            }, true);
            busy = false;
            ctx.close(false);
            toast("理由已保存");
            await refreshRoundAfterAction(() => focusReasonCard(r.id));
          } catch (e) {
            busy = false;
            ctx.setBusy(false);
            setButtonLabel(confirm, "保存修改");
            if (handleActionAuth(e)) return;
            ctx.setError(errText(e));
            focusEl(ta);
          }
        }
        ta.addEventListener("keydown", (ev) => {
          const ke = ev;
          if (ke.key === "Enter" && (ke.ctrlKey || ke.metaKey)) {
            ev.preventDefault();
            void save();
          }
        });
      },
      selectInitial: false
    });
  }
  function openHideReasonDialog(r, trigger) {
    const cancelRef = { el: null };
    let busy = false;
    openDialog({
      title: "隐藏这条理由",
      trigger,
      initialFocus: () => cancelRef.el,
      build(ctx) {
        ctx.body.appendChild(h("p", { class: "vadm-dialog-lead" }, [
          document.createTextNode("归属："),
          h("strong", { text: (r.category_name || projectName(r.category)) + " · " + reasonTargetsText(r) })
        ]));
        ctx.body.appendChild(h("p", { class: "vadm-dialog-warn vadm-dialog-warn--soft" }, [
          "隐藏后不会随结果导出/上荣誉榜，票数和排行不变；可随时恢复。"
        ]));
        const cancel = makeButton({ label: "取消", onClick: () => ctx.close(true) });
        cancelRef.el = cancel;
        const confirm = makeButton({ label: "隐藏", variant: "danger", icon: "eyeOff", onClick: () => {
          void run();
        } });
        ctx.actions.appendChild(cancel);
        ctx.actions.appendChild(confirm);
        async function run() {
          if (busy) return;
          busy = true;
          ctx.setError("");
          ctx.setBusy(true);
          setButtonLabel(confirm, "正在隐藏…");
          try {
            await rpc("honor_vote_admin_hide_reason", { p_reason_id: r.id, p_hidden: true }, true);
            busy = false;
            ctx.close(false);
            toast("已隐藏，不会导出到荣誉榜");
            await refreshRoundAfterAction(() => focusReasonCard(r.id));
          } catch (e) {
            busy = false;
            ctx.setBusy(false);
            setButtonLabel(confirm, "隐藏");
            if (handleActionAuth(e)) return;
            ctx.setError(errText(e));
          }
        }
      }
    });
  }
  async function restoreReason(r, btn) {
    if (state.view !== "ready" || !state.round || state.round.mode !== "published") return;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    setButtonLabel(btn, "正在恢复…");
    try {
      await rpc("honor_vote_admin_hide_reason", { p_reason_id: r.id, p_hidden: false }, true);
      toast("已恢复显示");
      await refreshRoundAfterAction(() => focusReasonCard(r.id));
    } catch (e) {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      setButtonLabel(btn, "恢复显示");
      if (handleActionAuth(e)) return;
      toast("恢复显示失败：" + errText(e), true);
    }
  }
  function triggerDownload(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      try {
        a.remove();
      } catch (_) {
      }
      try {
        URL.revokeObjectURL(url);
      } catch (_) {
      }
    }, 1e3);
  }
  async function doExport(kind, jsonBtn, csvBtn) {
    const round = state.round;
    if (!round || state.view !== "ready" || state.exporting) return;
    if (!canExportNow(round)) return;
    const period = state.period;
    state.exporting = kind;
    jsonBtn.disabled = true;
    csvBtn.disabled = true;
    const active = kind === "json" ? jsonBtn : csvBtn;
    active.setAttribute("aria-busy", "true");
    setButtonLabel(active, "正在导出…");
    try {
      const data = await rpc("honor_vote_admin_export", { p_period: period }, true);
      if (!data || typeof data !== "object" || !Array.isArray(data.categories)) {
        throw new Error("导出数据格式不正确，请稍后再试");
      }
      const stem = safeFileStem(period);
      if (kind === "json") {
        const text = JSON.stringify(data, null, 2);
        triggerDownload("honor-vote-" + stem + ".json", new Blob([text], { type: "application/json;charset=utf-8" }));
        toast("已导出 JSON");
      } else {
        const text = buildCsvText(data);
        triggerDownload("honor-vote-" + stem + ".csv", new Blob([text], { type: "text/csv;charset=utf-8" }));
        toast("已导出 CSV");
      }
    } catch (e) {
      if (handleActionAuth(e)) return;
      toast("导出失败：" + errText(e), true);
    } finally {
      if (state.exporting === kind) {
        state.exporting = null;
        if (jsonBtn.isConnected) {
          jsonBtn.disabled = false;
          csvBtn.disabled = false;
          jsonBtn.setAttribute("aria-busy", "false");
          csvBtn.setAttribute("aria-busy", "false");
          setButtonLabel(jsonBtn, "导出 JSON");
          setButtonLabel(csvBtn, "导出 CSV");
        }
      }
    }
  }
  function renderHero() {
    const periodEl = document.getElementById("vadm-hero-period");
    const statusEl = document.getElementById("vadm-hero-status");
    const timesEl = document.getElementById("vadm-hero-times");
    if (!periodEl || !statusEl || !timesEl) return;
    clearEl(statusEl);
    clearEl(timesEl);
    timesEl.hidden = true;
    periodEl.hidden = true;
    periodEl.textContent = "";
    statusEl.hidden = false;
    if (state.view === "ready" && state.round) {
      const round = state.round;
      periodEl.hidden = false;
      periodEl.textContent = fmtPeriod(state.round.period || state.period);
      statusEl.appendChild(h("b", { class: "vadm-phase", text: phaseOf(round) }));
      const items = heroTimes(round);
      for (const it of items) {
        const span = h("span", { class: "vadm-hero-time" });
        span.appendChild(document.createTextNode(it.label + (it.value ? " " : "")));
        if (it.value) span.appendChild(h("time", { text: it.value }));
        if (it.suffix) span.appendChild(document.createTextNode(it.suffix));
        timesEl.appendChild(span);
      }
      if (items.some((it) => !!it.value)) timesEl.appendChild(h("span", { class: "vadm-hero-tz", text: "· 北京时间" }));
      timesEl.hidden = items.length === 0;
      return;
    }
    if (state.view === "loading" || state.view === "ready" && state.loadingPeriod) {
      if (state.period) {
        periodEl.hidden = false;
        periodEl.textContent = fmtPeriod(state.period);
      }
      statusEl.appendChild(h("b", { text: "正在读取…" }));
      return;
    }
    statusEl.hidden = true;
  }
  function buildLoginCard() {
    const expired = state.loginReason !== "off";
    const card = h("section", { class: "vv-card vadm-gate", attrs: { id: "vadm-login-card", "aria-labelledby": "vadm-gate-title" } });
    card.appendChild(h("div", { class: "vadm-gate-icon", attrs: { "aria-hidden": "true" } }, [icon("lock")]));
    card.appendChild(h("h2", { class: "vv-section-title vadm-gate-title", text: "仅供刀个刀使用", attrs: { id: "vadm-gate-title" } }));
    card.appendChild(h("p", {
      class: "vadm-gate-text",
      text: expired ? "登录状态已失效，请用右上角导航重新登录刀个刀账号；登录后自动显示管理后台。" : "请用右上角导航登录刀个刀账号；登录后自动显示管理后台。"
    }));
    return card;
  }
  function buildForbiddenCard() {
    const card = h("section", { class: "vv-card vadm-gate", attrs: { id: "vadm-forbidden-card", "aria-labelledby": "vadm-gate-title" } });
    card.appendChild(h("div", { class: "vadm-gate-icon", attrs: { "aria-hidden": "true" } }, [icon("shield")]));
    card.appendChild(h("h2", { class: "vv-section-title vadm-gate-title", text: "无权限访问", attrs: { id: "vadm-gate-title" } }));
    card.appendChild(h("p", { class: "vadm-gate-text", text: "管理后台仅刀个刀可用，当前登录账号没有权限。" }));
    card.appendChild(h("p", { class: "vadm-gate-sub", text: "如需切换账号，请使用右上角导航。" }));
    return card;
  }
  function buildErrorCard() {
    const card = h("section", { class: "vv-card vadm-gate vadm-gate--error", attrs: { id: "vadm-error-card", "aria-labelledby": "vadm-gate-title", role: "alert" } });
    card.appendChild(h("div", { class: "vadm-gate-icon", attrs: { "aria-hidden": "true" } }, [icon("alert")]));
    card.appendChild(h("h2", { class: "vv-section-title vadm-gate-title", text: "暂时无法读取后台数据", attrs: { id: "vadm-gate-title" } }));
    card.appendChild(h("p", { class: "vadm-gate-text", text: state.errorMsg }));
    const retry = makeButton({
      label: "重试",
      variant: "primary",
      icon: "retry",
      onClick: () => {
        void bootstrap(state.period ? { keepPeriod: state.period } : {});
      }
    });
    card.appendChild(h("div", { class: "vadm-gate-actions" }, [retry]));
    return card;
  }
  function buildEmptyPeriods() {
    const card = h("section", { class: "vv-card vadm-gate", attrs: { id: "vadm-empty-card" } });
    card.appendChild(h("div", { class: "vadm-gate-icon", attrs: { "aria-hidden": "true" } }, [icon("inbox")]));
    card.appendChild(h("h2", { class: "vv-section-title vadm-gate-title", text: "暂无可管理的期次" }));
    return card;
  }
  function buildPeriodBar() {
    const ov = state.overview;
    const periods = ov && Array.isArray(ov.periods) ? ov.periods : [];
    const locked = state.loadingPeriod;
    const group = h("div", { class: "vadm-period-tabs", attrs: { role: "group", "aria-label": "选择期次" } });
    for (const p of periods) {
      const active = p.period === state.period;
      const title = p.period + (periodStateText(p.state) ? " · " + periodStateText(p.state) : "");
      const b = h("button", {
        class: "vv-tab vadm-period-tab" + (active ? " is-active" : ""),
        text: p.period,
        attrs: {
          type: "button",
          "aria-pressed": active ? "true" : "false",
          "data-vadm-period": p.period,
          disabled: locked,
          title
        }
      });
      b.addEventListener("click", () => {
        void selectPeriod(p.period, true, true);
      });
      group.appendChild(b);
    }
    return h("nav", { class: "vadm-periodbar", attrs: { "aria-label": "期次" } }, [group]);
  }
  function buildMetrics(cat) {
    const wrap = h("div", { class: "vadm-metrics", attrs: { "aria-label": "当前项目投票数据", role: "group" } });
    const add = (label, value, unit) => {
      wrap.appendChild(h("div", { class: "vadm-metric" }, [
        h("span", { class: "vadm-metric-k", text: label }),
        h("span", { class: "vadm-metric-line" }, [
          h("b", { class: "vadm-metric-v", text: value }),
          unit ? h("span", { class: "vadm-metric-u", text: unit }) : null
        ])
      ]));
    };
    const picks = cat.max_picks === null || cat.max_picks === void 0 ? null : Number(cat.max_picks);
    add("每人最多可选", picks === null || !isFinite(picks) ? "—" : String(picks), picks === null || !isFinite(picks) ? "" : "人");
    add("已投票", String(Number(cat.ballots_count) || 0), "张");
    add("总票数", String(Number(cat.total_votes) || 0), "票");
    add("候选人", String(cat.candidates.length), "人");
    return wrap;
  }
  function buildAddForm() {
    const key = state.category;
    const err = state.addErrors[key] || "";
    const input = h("input", {
      class: "vv-input vadm-add-input",
      value: state.addInputs[key] || "",
      attrs: {
        id: "vadm-add-input",
        type: "text",
        autocomplete: "off",
        spellcheck: "false",
        placeholder: "输入昵称（1～20 字）",
        "aria-label": "新增候选人昵称",
        "aria-describedby": "vadm-add-error",
        "aria-invalid": err ? "true" : "false",
        disabled: state.addBusy
      }
    });
    const errEl = h("p", { class: "vv-error vadm-add-error", text: err, attrs: { id: "vadm-add-error", role: "alert", hidden: !err } });
    const submit = makeButton({ label: state.addBusy ? "正在新增…" : "新增候选人", variant: "primary", icon: "plus", type: "submit", id: "vadm-add-submit" });
    if (state.addBusy) submit.disabled = true;
    const form = h("form", { class: "vadm-add", attrs: { novalidate: true } }, [
      h("div", { class: "vv-input-row vadm-add-row" }, [input, submit]),
      errEl
    ]);
    input.addEventListener("input", () => {
      state.addInputs[key] = input.value;
      if (state.addErrors[key]) {
        state.addErrors[key] = "";
        errEl.textContent = "";
        errEl.hidden = true;
        input.setAttribute("aria-invalid", "false");
      }
    });
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      void submitAdd();
    });
    return form;
  }
  function buildReadonlyNote(round) {
    const text = round.mode === "upcoming" ? "提名尚未开始，当前名单只读；提名截止后才能整理名单。" : "提名进行中，当前名单只读；提名截止后才能整理名单。";
    return h("div", { class: "vv-note vadm-readonly-note" }, [icon("info"), h("span", { text })]);
  }
  function buildCandidateList(cat, round, editable) {
    const published = round.mode === "published";
    const list = Array.isArray(cat.candidates) ? cat.candidates.slice() : [];
    if (!list.length) {
      let text = "名单里还没有候选人";
      if (round.mode === "upcoming") text = "提名尚未开始，暂无提名";
      else if (round.mode === "nominating") text = "还没有收到提名";
      else if (round.mode === "draft") text = canAdd(round) ? "名单还是空的，在上方输入昵称新增第一位候选人" : "名单里还没有候选人";
      else if (published) text = "暂无候选人";
      return h("div", { class: "vv-empty vadm-empty" }, [icon("inbox"), h("p", { text })]);
    }
    if (published) list.sort((x, y) => (Number(y.votes) || 0) - (Number(x.votes) || 0));
    const ul = h("ul", { class: "vadm-cands", attrs: { "aria-label": projectName(cat.key) + "候选人" } });
    let prevVotes = null;
    let prevRank = 0;
    list.forEach((c, idx) => {
      const votes = Number(c.votes) || 0;
      let rank = 0;
      if (published) {
        rank = prevVotes !== null && votes === prevVotes ? prevRank : idx + 1;
        prevVotes = votes;
        prevRank = rank;
      }
      const li = h("li", { class: "vadm-cand" + (published ? " is-published" : "") });
      const main = h("div", { class: "vadm-cand-main" });
      if (published) {
        main.appendChild(h("span", { class: "vadm-cand-rank", text: String(rank), attrs: { "aria-label": "第 " + rank + " 名" } }));
      } else {
        main.appendChild(h("span", { class: "vadm-cand-idx", text: String(idx + 1), attrs: { "aria-hidden": "true" } }));
      }
      main.appendChild(h("span", { class: "vadm-cand-name", text: c.name }));
      if (published) {
        main.appendChild(h("span", { class: "vadm-cand-votes" }, [h("b", { text: String(votes) }), h("small", { text: "票" })]));
      }
      li.appendChild(main);
      if (editable) {
        const actions = h("div", { class: "vadm-cand-actions" });
        actions.appendChild(makeButton({
          label: "改名",
          icon: "edit",
          small: true,
          extraClass: "vadm-act",
          onClick: (ev) => openRenameDialog(c, ev.currentTarget)
        }));
        const mergeBtn = makeButton({
          label: "合并",
          icon: "merge",
          small: true,
          extraClass: "vadm-act",
          onClick: (ev) => openMergeDialog(c, ev.currentTarget)
        });
        if (cat.candidates.length < 2) {
          mergeBtn.disabled = true;
          mergeBtn.setAttribute("title", "同项目没有其他候选人可合并");
        }
        actions.appendChild(mergeBtn);
        actions.appendChild(makeButton({
          label: "删除",
          icon: "trash",
          small: true,
          variant: "danger",
          extraClass: "vadm-act",
          onClick: (ev) => openDeleteDialog(c, ev.currentTarget)
        }));
        li.appendChild(actions);
      }
      ul.appendChild(li);
    });
    return ul;
  }
  function buildRoster() {
    const round = state.round;
    if (!round) return h("div");
    const cats = orderedCategories(round);
    const editable = isEditable(round);
    const addable = canAdd(round);
    const published = round.mode === "published";
    const section = h("section", { class: "vv-card vadm-roster", attrs: { "aria-labelledby": "vadm-roster-title" } });
    section.appendChild(h("div", { class: "vadm-card-head" }, [
      h("h2", { class: "vv-section-title", text: "候选人名单", attrs: { id: "vadm-roster-title", tabindex: "-1" } })
    ]));
    const tabs = h("div", { class: "vv-tabs vadm-cat-tabs", attrs: { role: "tablist", "aria-label": "项目" } });
    const selectCategory = (key, focusAfter) => {
      if (state.addBusy || state.exporting) return;
      if (state.category === key) {
        if (focusAfter) focusCatTab(key);
        return;
      }
      state.category = key;
      render();
      if (focusAfter) focusCatTab(key);
    };
    CATEGORY_META.forEach((m, i) => {
      const active = m.key === state.category;
      const tab = h("button", {
        class: "vv-tab vadm-cat-tab" + (active ? " is-active" : ""),
        text: m.name,
        attrs: {
          type: "button",
          role: "tab",
          id: "vadm-cat-tab-" + m.key,
          "aria-controls": "vadm-cat-panel",
          "aria-selected": active ? "true" : "false",
          tabindex: active ? "0" : "-1",
          "data-vadm-cat": m.key
        }
      });
      tab.addEventListener("click", () => selectCategory(m.key, false));
      tab.addEventListener("keydown", (ev) => {
        const ke = ev;
        const k = ke.key;
        if (k !== "ArrowRight" && k !== "ArrowLeft" && k !== "Home" && k !== "End") return;
        ev.preventDefault();
        let ni = i;
        if (k === "ArrowRight") ni = (i + 1) % CATEGORY_META.length;
        else if (k === "ArrowLeft") ni = (i - 1 + CATEGORY_META.length) % CATEGORY_META.length;
        else if (k === "Home") ni = 0;
        else if (k === "End") ni = CATEGORY_META.length - 1;
        selectCategory(CATEGORY_META[ni].key, true);
      });
      tabs.appendChild(tab);
    });
    section.appendChild(tabs);
    const cat = cats.find((c) => c.key === state.category) || cats[0];
    const panel = h("div", {
      class: "vadm-cat-panel",
      attrs: { id: "vadm-cat-panel", role: "tabpanel", "aria-labelledby": "vadm-cat-tab-" + state.category }
    });
    if (published) {
      panel.appendChild(buildMetrics(cat));
      const hint = round.is_open ? editable ? "投票进行中：改名、删除、合并保存后立即生效。" : "投票进行中。" : editable ? "投票已结束：以下为最终票数，仍可审核理由并导出结果。" : "投票已结束：以下为最终票数。";
      panel.appendChild(h("p", { class: "vadm-inline-hint" }, [icon("info"), h("span", { text: hint })]));
    } else {
      const label = round.mode === "draft" ? "候选名单" : "已收到提名";
      const unit = round.mode === "draft" ? " 人" : " 条";
      panel.appendChild(h("p", { class: "vadm-summary" }, [
        document.createTextNode(label + " "),
        h("b", { text: String(cat.candidates.length) }),
        document.createTextNode(unit)
      ]));
    }
    if (round.mode === "upcoming" || round.mode === "nominating") {
      panel.appendChild(buildReadonlyNote(round));
    }
    if (addable) panel.appendChild(buildAddForm());
    panel.appendChild(buildCandidateList(cat, round, editable));
    section.appendChild(panel);
    return section;
  }
  function buildPublishCard() {
    const round = state.round;
    if (!round || round.mode !== "draft") return null;
    const cats = orderedCategories(round);
    const section = h("section", { class: "vv-card vadm-publish", attrs: { "aria-labelledby": "vadm-publish-title" } });
    section.appendChild(h("div", { class: "vadm-card-head" }, [
      h("h2", { class: "vv-section-title", text: "发布投票", attrs: { id: "vadm-publish-title" } })
    ]));
    section.appendChild(h("p", { class: "vv-help vadm-publish-help", text: "分别设置三个项目每人最多可选人数；发布后不可更改。" }));
    const rows = h("div", { class: "vadm-pub-rows" });
    for (const m of CATEGORY_META) {
      const key = m.key;
      const cat = cats.find((c) => c.key === key);
      const count = cat ? cat.candidates.length : 0;
      const empty = count < 1;
      const err = state.pubErrors[key] || "";
      const input = h("input", {
        class: "vadm-step-input",
        value: empty ? "1" : state.picks[key] || "1",
        attrs: {
          id: "vadm-pick-" + key,
          type: "number",
          inputmode: "numeric",
          min: "1",
          max: String(Math.max(1, count)),
          step: "1",
          "aria-label": m.name + "每人最多可选人数",
          "aria-describedby": "vadm-pub-err-" + key,
          "aria-invalid": err ? "true" : "false",
          disabled: empty
        }
      });
      const minus = h("button", { class: "vadm-step", attrs: { type: "button", "aria-label": "减少" + m.name + "可投人数", "data-vadm-step": "minus" } }, [icon("minus")]);
      const plus = h("button", { class: "vadm-step", attrs: { type: "button", "aria-label": "增加" + m.name + "可投人数", "data-vadm-step": "plus" } }, [icon("plus")]);
      const syncStep = () => {
        if (empty) {
          minus.disabled = true;
          plus.disabled = true;
          return;
        }
        const raw = String(state.picks[key] === void 0 ? "" : state.picks[key]).trim();
        const n = /^[0-9]+$/.test(raw) ? parseInt(raw, 10) : 1;
        minus.disabled = n <= 1;
        plus.disabled = n >= count;
      };
      minus.addEventListener("click", () => {
        if (empty) return;
        const raw = String(state.picks[key] === void 0 ? "" : state.picks[key]).trim();
        const n = /^[0-9]+$/.test(raw) ? parseInt(raw, 10) : 1;
        const next = Math.min(count, Math.max(1, (isFinite(n) ? n : 1) - 1));
        state.picks[key] = String(next);
        input.value = String(next);
        clearPublishRowError(key);
        syncStep();
      });
      plus.addEventListener("click", () => {
        if (empty) return;
        const raw = String(state.picks[key] === void 0 ? "" : state.picks[key]).trim();
        const n = /^[0-9]+$/.test(raw) ? parseInt(raw, 10) : 1;
        const next = Math.min(count, Math.max(1, (isFinite(n) ? n : 1) + 1));
        state.picks[key] = String(next);
        input.value = String(next);
        clearPublishRowError(key);
        syncStep();
      });
      input.addEventListener("input", () => {
        state.picks[key] = input.value;
        clearPublishRowError(key);
        syncStep();
      });
      syncStep();
      const info = h("div", { class: "vadm-pub-info" }, [
        h("span", { class: "vadm-pub-name", text: m.name }),
        h("span", { class: "vadm-pub-count" + (empty ? " is-empty" : ""), text: empty ? "还没有候选人，需先新增" : "候选人 " + count + " 人" })
      ]);
      const stepper = h("div", { class: "vadm-stepper", attrs: { role: "group", "aria-label": m.name + "每人最多可选人数" } }, [
        minus,
        input,
        plus,
        h("span", { class: "vadm-step-unit", text: "人" })
      ]);
      const errEl = h("p", { class: "vv-error vadm-pub-err", text: err, attrs: { id: "vadm-pub-err-" + key, role: "alert", hidden: !err } });
      rows.appendChild(h("div", { class: "vadm-pub-row" + (empty ? " is-empty-cat" : ""), attrs: { "data-vadm-pubrow": key } }, [
        h("div", { class: "vadm-pub-line" }, [info, stepper]),
        errEl
      ]));
    }
    section.appendChild(rows);
    const publishBtn = makeButton({
      label: "发布投票",
      variant: "primary",
      icon: "send",
      id: "vadm-publish-btn",
      onClick: (ev) => {
        const cur = state.round;
        if (!cur || cur.mode !== "draft" || state.addBusy || state.exporting) return;
        const v = validatePublishInputs(cur, state.picks);
        if (!v.ok) {
          state.pubErrors = v.errors;
          applyPublishErrors(v.errors);
          if (v.first) {
            const row = document.querySelector('[data-vadm-pubrow="' + v.first + '"]');
            const input = row ? row.querySelector(".vadm-step-input") : null;
            const errEl = row ? row.querySelector(".vadm-pub-err") : null;
            if (input && !input.disabled) focusEl(input);
            else if (errEl) {
              errEl.setAttribute("tabindex", "-1");
              focusEl(errEl);
            }
          }
          return;
        }
        state.pubErrors = v.errors;
        applyPublishErrors(v.errors);
        openPublishDialog(v.settings, ev.currentTarget);
      }
    });
    section.appendChild(h("div", { class: "vadm-publish-foot" }, [
      h("p", { class: "vv-help", text: "发布后不能再新增候选人、不能改可投人数。" }),
      publishBtn
    ]));
    return section;
  }
  function buildReasonCard(r) {
    const author = authorDisplay(r);
    const anon = r.is_anonymous === true;
    const hidden = r.is_hidden === true;
    const li = h("li", { class: "vadm-reason" + (hidden ? " is-hidden" : ""), attrs: { id: "vadm-reason-" + r.id, tabindex: "-1" } });
    const top = h("div", { class: "vadm-reason-top" }, [
      h("span", { class: "vadm-reason-cat", text: r.category_name || projectName(r.category) }),
      h("span", { class: "vadm-reason-owner", text: reasonTargetsText(r) })
    ]);
    li.appendChild(top);
    if (hidden) {
      li.appendChild(h("p", { class: "vadm-flag-hidden" }, [icon("eyeOff"), h("span", { text: "已隐藏 · 不导出到荣誉榜" })]));
    }
    const voter = h("div", { class: "vadm-reason-voter" });
    voter.appendChild(h("div", { class: "vadm-voter-line" }, [
      h("span", { class: "vadm-voter-kind", text: r.voter_kind === "guest" ? "游客" : "登录用户" }),
      h("span", { class: "vadm-voter-sep", text: "·", attrs: { "aria-hidden": "true" } }),
      h("span", { class: "vadm-voter-name" }, [document.createTextNode("署名："), h("span", { class: "vadm-voter-value", text: author })])
    ]));
    voter.appendChild(h("p", {
      class: "vadm-voter-anon" + (anon ? " is-anon" : ""),
      text: anon ? "已匿名：上荣誉榜不显示署名；后台仍可见上方署名" : "不匿名：上荣誉榜显示署名「" + author + "」"
    }));
    li.appendChild(voter);
    const texts = h("div", { class: "vadm-reason-texts" });
    const original = typeof r.original_text === "string" ? r.original_text : "";
    const effective = typeof r.effective_text === "string" ? r.effective_text : r.is_edited && typeof r.edited_text === "string" && r.edited_text !== null ? r.edited_text : original;
    if (r.is_edited || effective !== original) {
      texts.appendChild(h("div", { class: "vadm-text-block is-final" }, [
        h("div", { class: "vadm-text-label", text: r.is_edited ? "已修改 · 上荣誉榜用此版" : "最终版 · 上荣誉榜用此版" }),
        h("p", { class: "vadm-reason-text", text: effective })
      ]));
      texts.appendChild(h("div", { class: "vadm-text-block is-original" }, [
        h("div", { class: "vadm-text-label vadm-text-label--muted", text: "原文 · 永久保留" }),
        h("p", { class: "vadm-reason-text", text: original })
      ]));
    } else {
      texts.appendChild(h("div", { class: "vadm-text-block" }, [
        h("p", { class: "vadm-reason-text", text: effective })
      ]));
    }
    li.appendChild(texts);
    const history2 = Array.isArray(r.history) ? r.history : [];
    if (history2.length > 0) {
      const details = h("details", { class: "vadm-history" });
      details.appendChild(h("summary", { text: "修改记录（" + history2.length + "）" }));
      const ol = h("ol", { class: "vadm-history-list" });
      history2.forEach((item, i) => {
        const li2 = h("li", { class: "vadm-history-item" });
        li2.appendChild(h("div", { class: "vadm-history-head" }, [
          h("span", { class: "vadm-history-no", text: "第 " + (i + 1) + " 次修改" }),
          h("time", { class: "vadm-history-time", text: fmtBeijing(item.edited_at) + "（北京时间）" })
        ]));
        li2.appendChild(h("div", { class: "vadm-history-pair" }, [
          h("div", { class: "vadm-history-side" }, [
            h("span", { class: "vadm-history-tag", text: "修改前" }),
            h("p", { class: "vadm-history-text", text: item.before_text || "" })
          ]),
          h("div", { class: "vadm-history-side" }, [
            h("span", { class: "vadm-history-tag is-after", text: "修改后" }),
            h("p", { class: "vadm-history-text", text: item.after_text || "" })
          ])
        ]));
        ol.appendChild(li2);
      });
      details.appendChild(ol);
      li.appendChild(details);
    }
    const actions = h("div", { class: "vadm-reason-actions" });
    actions.appendChild(makeButton({
      label: "修改理由",
      icon: "edit",
      small: true,
      extraClass: "vadm-reason-act",
      onClick: (ev) => openEditReasonDialog(r, ev.currentTarget)
    }));
    if (hidden) {
      const restoreBtn = makeButton({
        label: "恢复显示",
        icon: "eye",
        small: true,
        variant: "outline",
        extraClass: "vadm-reason-act",
        onClick: () => {
          void restoreReason(r, restoreBtn);
        }
      });
      actions.appendChild(restoreBtn);
    } else {
      actions.appendChild(makeButton({
        label: "隐藏",
        icon: "eyeOff",
        small: true,
        variant: "danger",
        extraClass: "vadm-reason-act",
        onClick: (ev) => openHideReasonDialog(r, ev.currentTarget)
      }));
    }
    li.appendChild(actions);
    return li;
  }
  function buildReasonsBoard() {
    const round = state.round;
    if (!round) return h("div");
    const all = Array.isArray(round.reasons) ? round.reasons : [];
    const hiddenTotal = all.filter((r) => r.is_hidden === true).length;
    const filtered = all.filter((r) => {
      if (state.reasonCategory !== "all" && r.category !== state.reasonCategory) return false;
      if (state.reasonStatus === "visible" && r.is_hidden === true) return false;
      if (state.reasonStatus === "hidden" && r.is_hidden !== true) return false;
      return true;
    });
    const isFiltered = state.reasonCategory !== "all" || state.reasonStatus !== "all";
    const countText = (isFiltered ? "显示 " + filtered.length + " / 共 " + all.length + " 条" : "共 " + all.length + " 条") + " · 已隐藏 " + hiddenTotal + " 条";
    const section = h("section", { class: "vv-card vadm-reasons", attrs: { id: "vadm-reasons", "aria-labelledby": "vadm-reasons-title" } });
    section.appendChild(h("div", { class: "vadm-card-head vadm-reasons-head" }, [
      h("h2", { class: "vv-section-title", text: "理由审核", attrs: { id: "vadm-reasons-title", tabindex: "-1" } }),
      h("p", { class: "vadm-reasons-count", text: countText, attrs: { id: "vadm-reasons-count" } })
    ]));
    const filters = h("div", { class: "vadm-filters" });
    const catGroup = h("div", { class: "vadm-filter-group", attrs: { role: "group", "aria-label": "按项目筛选理由" } });
    catGroup.appendChild(h("span", { class: "vadm-filter-label", text: "项目", attrs: { "aria-hidden": "true" } }));
    const catOpts = [{ value: "all", label: "全部" }];
    for (const m of CATEGORY_META) catOpts.push({ value: m.key, label: m.name });
    for (const o of catOpts) {
      const active = state.reasonCategory === o.value;
      const b = h("button", {
        class: "vv-tab vadm-filter-tab" + (active ? " is-active" : ""),
        text: o.label,
        attrs: { type: "button", "aria-pressed": active ? "true" : "false", "data-vadm-rfilter": "cat:" + o.value }
      });
      b.addEventListener("click", () => {
        if (state.reasonCategory === o.value) return;
        state.reasonCategory = o.value;
        render();
        focusByData("data-vadm-rfilter", "cat:" + o.value);
      });
      catGroup.appendChild(b);
    }
    const statusGroup = h("div", { class: "vadm-filter-group", attrs: { role: "group", "aria-label": "按状态筛选理由" } });
    statusGroup.appendChild(h("span", { class: "vadm-filter-label", text: "状态", attrs: { "aria-hidden": "true" } }));
    const statusOpts = [
      { value: "all", label: "全部" },
      { value: "visible", label: "未隐藏" },
      { value: "hidden", label: "已隐藏" }
    ];
    for (const o of statusOpts) {
      const active = state.reasonStatus === o.value;
      const b = h("button", {
        class: "vv-tab vadm-filter-tab" + (active ? " is-active" : ""),
        text: o.label,
        attrs: { type: "button", "aria-pressed": active ? "true" : "false", "data-vadm-rfilter": "status:" + o.value }
      });
      b.addEventListener("click", () => {
        if (state.reasonStatus === o.value) return;
        state.reasonStatus = o.value;
        render();
        focusByData("data-vadm-rfilter", "status:" + o.value);
      });
      statusGroup.appendChild(b);
    }
    filters.appendChild(h("div", { class: "vadm-filter-row" }, [catGroup, statusGroup]));
    section.appendChild(filters);
    if (!all.length) {
      section.appendChild(h("div", { class: "vv-empty vadm-reasons-empty" }, [icon("inbox"), h("p", { text: "还没有人写理由" })]));
    } else if (!filtered.length) {
      section.appendChild(h("div", { class: "vv-empty vadm-reasons-empty" }, [icon("info"), h("p", { text: "没有符合筛选条件的理由" })]));
    } else {
      const ul = h("ul", { class: "vadm-reason-list", attrs: { id: "vadm-reason-list" } });
      for (const r of filtered) ul.appendChild(buildReasonCard(r));
      section.appendChild(ul);
    }
    return section;
  }
  function buildExportCard() {
    const round = state.round;
    const section = h("section", { class: "vv-card vadm-export", attrs: { "aria-labelledby": "vadm-export-title" } });
    if (!round) return section;
    const exportable = canExportNow(round);
    const busy = state.exporting !== null;
    section.appendChild(h("div", { class: "vadm-card-head" }, [
      h("h2", { class: "vv-section-title", text: "结果导出", attrs: { id: "vadm-export-title" } })
    ]));
    section.appendChild(h("p", {
      class: "vadm-export-note",
      text: "仅导出未隐藏的理由，文字取修改后的最终版；匿名理由不带署名（JSON 中 author 为 null，CSV 署名为空）。"
    }));
    const actions = h("div", { class: "vadm-export-actions" });
    let jsonBtn;
    let csvBtn;
    jsonBtn = makeButton({
      label: state.exporting === "json" ? "正在导出…" : "导出 JSON",
      icon: "download",
      variant: "primary",
      id: "vadm-export-json",
      attrs: { "aria-busy": state.exporting === "json" ? "true" : "false" },
      onClick: () => {
        void doExport("json", jsonBtn, csvBtn);
      }
    });
    csvBtn = makeButton({
      label: state.exporting === "csv" ? "正在导出…" : "导出 CSV",
      icon: "download",
      variant: "outline",
      id: "vadm-export-csv",
      attrs: { "aria-busy": state.exporting === "csv" ? "true" : "false" },
      onClick: () => {
        void doExport("csv", jsonBtn, csvBtn);
      }
    });
    jsonBtn.disabled = !exportable || busy;
    csvBtn.disabled = !exportable || busy;
    actions.appendChild(jsonBtn);
    actions.appendChild(csvBtn);
    if (!exportable) {
      actions.appendChild(h("span", { class: "vadm-export-wait", attrs: { id: "vadm-export-wait" } }, [icon("info"), h("span", { text: "投票结束后可导出" })]));
    }
    section.appendChild(actions);
    return section;
  }
  function renderMain() {
    const main = document.getElementById("vadm-main");
    if (!main) return;
    clearEl(main);
    if (state.view === "loading") {
      main.appendChild(h("div", { class: "vv-loading", text: "正在读取后台数据…", attrs: { role: "status" } }));
      return;
    }
    if (state.view === "login") {
      main.appendChild(buildLoginCard());
      return;
    }
    if (state.view === "forbidden") {
      main.appendChild(buildForbiddenCard());
      return;
    }
    if (state.view === "error") {
      main.appendChild(buildErrorCard());
      return;
    }
    if (!state.period || !state.round) {
      if (state.loadingPeriod && state.period) {
        const stack2 = h("div", { class: "vadm-stack" });
        if (state.overview) stack2.appendChild(buildPeriodBar());
        stack2.appendChild(h("div", { class: "vv-loading", text: "正在读取名单…", attrs: { role: "status" } }));
        main.appendChild(stack2);
        return;
      }
      main.appendChild(buildEmptyPeriods());
      return;
    }
    const round = state.round;
    const stack = h("div", { class: "vadm-stack" });
    if (state.overview) stack.appendChild(buildPeriodBar());
    stack.appendChild(buildRoster());
    if (round.mode === "draft") {
      const pub = buildPublishCard();
      if (pub) stack.appendChild(pub);
    }
    if (round.mode === "published") {
      stack.appendChild(buildReasonsBoard());
      stack.appendChild(buildExportCard());
    }
    main.appendChild(stack);
  }
  function render() {
    renderHero();
    renderMain();
  }
  function boot() {
    window.addEventListener("popstate", onPopState);
    try {
      const A = authApi();
      if (A && typeof A.onChange === "function") A.onChange(handleAuthChange);
    } catch (_) {
    }
    render();
    void bootstrap({ fresh: true });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
