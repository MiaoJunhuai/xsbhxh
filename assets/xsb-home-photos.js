/* 由 前端本地测试区/src/entries/home-photos.ts 构建生成（npm run build:ts），不要手改；改源码后重新构建。 */
"use strict";
(() => {
  // src/entries/home-photos.ts
  var CLOSE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  function initPhotoPreload() {
    const win = document.querySelector(".about-photos");
    if (!win) return;
    const imgs = Array.from(win.querySelectorAll('img[loading="lazy"]'));
    if (!imgs.length) return;
    const preload = () => {
      for (const img of imgs) img.loading = "eager";
    };
    if (!("IntersectionObserver" in window)) {
      preload();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          preload();
          io.disconnect();
        }
      },
      { rootMargin: "800px 0px" }
    );
    io.observe(win);
  }
  function initKeyboardNavMode() {
    const root = document.documentElement;
    document.addEventListener("keydown", function(e) {
      if (e.key === "Tab") root.classList.add("xsb-kbd-nav");
    }, true);
    document.addEventListener("pointerdown", function() {
      root.classList.remove("xsb-kbd-nav");
    }, true);
  }
  function initHomePhotos() {
    const links = Array.from(document.querySelectorAll("a[data-lightbox]"));
    if (!links.length) return;
    const box = document.createElement("div");
    box.className = "lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "查看大图");
    box.innerHTML = '<button type="button" class="lightbox-close" aria-label="关闭">' + CLOSE_ICON + '</button><div class="lightbox-stage"></div>';
    document.body.appendChild(box);
    const stage = box.querySelector(".lightbox-stage");
    const closeBtn = box.querySelector(".lightbox-close");
    if (!stage || !closeBtn) return;
    const stageEl = stage;
    const closeEl = closeBtn;
    let lastFocus = null;
    let loadToken = 0;
    function open(link) {
      const token = ++loadToken;
      const thumb = link.querySelector("img");
      const fullSrc = link.getAttribute("href") || "";
      const cycleSrc = link.getAttribute("data-lightbox-cycle") || "";
      const placeholder = thumb ? thumb.currentSrc || thumb.src : "";
      const alt = thumb ? thumb.alt : "";
      if (cycleSrc) {
        const frame = document.createElement("div");
        frame.className = "lightbox-cycle";
        const base = document.createElement("img");
        base.className = "photo-state-a";
        base.alt = alt;
        base.src = fullSrc || placeholder;
        const wish = document.createElement("img");
        wish.className = "photo-state-b";
        wish.alt = "";
        wish.setAttribute("aria-hidden", "true");
        wish.src = cycleSrc;
        frame.appendChild(base);
        frame.appendChild(wish);
        stageEl.textContent = "";
        stageEl.appendChild(frame);
      } else {
        const next = document.createElement("img");
        next.alt = alt;
        if (placeholder) next.src = placeholder;
        stageEl.textContent = "";
        stageEl.appendChild(next);
        const full = new Image();
        full.onload = function() {
          if (token !== loadToken) return;
          if (next.src !== full.src) next.src = full.src;
        };
        full.src = fullSrc;
      }
      box.classList.add("is-open");
      document.body.style.overflow = "hidden";
      lastFocus = link;
      void box.offsetWidth;
      closeEl.focus();
    }
    function close() {
      loadToken++;
      box.classList.remove("is-open");
      document.body.style.overflow = "";
      if (lastFocus) lastFocus.focus({ preventScroll: true });
    }
    links.forEach(function(a) {
      a.addEventListener("click", function(e) {
        e.preventDefault();
        open(a);
      });
    });
    box.addEventListener("click", function(e) {
      if (e.target === box) close();
    });
    closeEl.addEventListener("click", close);
    document.addEventListener("keydown", function(e) {
      if (e.key === "Escape" && box.classList.contains("is-open")) close();
    });
  }
  initKeyboardNavMode();
  initPhotoPreload();
  initHomePhotos();
})();
