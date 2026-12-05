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
  var linkBase = local ? 'https://miaojunhuai.github.io/xsbhxh/' : (root || './');

  var ICONS = {
    apply: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>',
    tools: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
    rules: '<path d="M9 3 3 5v16l6-2 6 2 6-2V3l-6 2-6-2Z"/><path d="M9 3v16"/><path d="M15 5v16"/>',
    about: '<circle cx="12" cy="12" r="9"/><path d="M12 16.5v-4.5"/><path d="M12 8h.01"/>',
    account: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'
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
        '<a href="' + linkBase + 'account/index.html" class="xsb-auth" aria-label="账号">' +
          '<span class="xsb-auth-ico" aria-hidden="true">' + svg(ICONS.account) + '</span>' +
          '<span class="xsb-auth-txt">登录</span>' +
        '</a>' +
      '</div>' +
    '</header>';

  // 用挂载点自己的 outerHTML 换掉：脚本在挂载点后面同步执行，后面解析的内容不会受影响
  mount.outerHTML = navHtml;
  document.documentElement.classList.add('has-site-nav');

  var navEl = document.getElementById('xsbNav');
  var linksEl = navEl.querySelector('.xsb-links');
  var navLinks = Array.prototype.slice.call(linksEl.querySelectorAll('a'));

  /* ===== 右上角登录入口：只负责「点亮图标 / 换文字」 ===== */
  var authBound = false;

  function initAuth() {
    var A = window.XSB_AUTH;
    if (!A || authBound) return !!A;
    authBound = true;

    var btn = navEl.querySelector('.xsb-auth');
    var txt = navEl.querySelector('.xsb-auth-txt');

    function paint() {
      var on = A.state() === 'on';
      if (txt) txt.textContent = on ? '已登录' : '登录';
      if (btn) btn.classList.toggle('is-on', on);
    }

    paint();
    // 续期成功 / 退出登录时重新画一次（save 和 clear 都会触发）
    A.onChange(paint);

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
