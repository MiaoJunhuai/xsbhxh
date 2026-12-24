/* ============================================================
 * 团长结账工具 · 云账单前端模块｜锦旗制作
 * ------------------------------------------------------------
 * 由原 assets/bill-app.js 按功能拆出（2026-12-25），逻辑未改。
 * 内容：⑩ 锦旗制作——竖幅画布、多元素拖动 / 旋转 / 缩放、文字竖排、
 *       导出图片、保存到锦旗墙（openBanner / saveBanner / exportBanner 等）。
 * 锦旗墙的展示与收纳在 bill-banner-wall.js；共用的小工具、SB、Auth 在 bill-core.js。
 *
 * 约定：bill-*.js 是一组共享全局作用域的普通脚本（不是独立 IIFE，也不是
 * ES Module），由 index.html 按顺序 defer 加载，文件之间可以直接互相调用；
 * 启动入口在最后的 bill-boot.js。顶层新增名字前先确认没有和页面内联脚本
 * 或其他脚本的全局重名（例如页面已有全局 paidKey）。
 * ============================================================ */
'use strict';

/* ============================================================
 * ⑩ 锦旗制作（竖幅画布：多元素拖动 / 旋转 / 缩放 / 保存到锦旗墙）
 * ============================================================ */
const BANNER_THEMES = [
  { key: 'red', name: '红金', bg: 'linear-gradient(135deg,#b91c1c,#7f1d1d)' },
  { key: 'purple', name: '紫金', bg: 'linear-gradient(135deg,#7c3aed,#4c1d95)' },
  { key: 'blue', name: '蓝银', bg: 'linear-gradient(135deg,#1d4ed8,#1e3a8a)' },
  { key: 'green', name: '墨绿', bg: 'linear-gradient(135deg,#047857,#064e3b)' },
  { key: 'pink', name: '粉金', bg: 'linear-gradient(135deg,#be185d,#9d174d)' },
  { key: 'black', name: '黑金', bg: 'linear-gradient(135deg,#334155,#0f172a)' }
];
const BANNER_EMOJIS = ['🏆', '🎉', '👏', '⭐', '🔥', '💪', '😄', '🎮', '🛡️', '⚔️', '✨', '🎁', '❤️', '👍', '🐉', '🌙', '🍀', '🎯', '🎊', '🙌'];
const BANNER_SHAPES = [
  { key: 'classic', name: '经典' },
  { key: 'swallowtail', name: '燕尾' },
  { key: 'shield', name: '盾形' },
  { key: 'wide', name: '横幅' }
];
let bannerState = {
  ownerUid: '', ownerName: '', billId: '',
  theme: 0, shape: 'classic', elements: [], selected: null, seq: 1
};

function bannerTheme() { return BANNER_THEMES[bannerState.theme] || BANNER_THEMES[0]; }
function bannerShape() { return BANNER_SHAPES.find(function (s) { return s.key === bannerState.shape; }) || BANNER_SHAPES[0]; }
function bannerSelectedEl() {
  return bannerState.elements.find(function (e) { return e.id === bannerState.selected; }) || null;
}
function bannerClamp(v, a, b) {
  v = Number(v);
  if (!isFinite(v)) v = a;
  return Math.min(b, Math.max(a, v));
}

/* 竖排外层宽度 = 一列宽（字号 × 行高 1.15）× 换行后的列数。
 * 竖排本身改成逐字块（不走 writing-mode），宽度仍按这个值显式设给外层，
 * 让选中框、拖拽中心和各浏览器显示位置都一致。 */
function bannerVerticalWidth(el) {
  const size = Number(el && el.size) || 20;
  const cols = Math.max(1, String((el && el.content) || '').split('\n').length);
  return (size * 1.15 * cols) + 'px';
}

/* 按字素拆字：带 ZWJ 的 emoji / 组合字符不会被拆成好几格。 */
function bannerGraphemes(line) {
  if (window.Intl && Intl.Segmenter) {
    try {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return Array.from(seg.segment(line), function (s) { return s.segment; });
    } catch (e) {}
  }
  return Array.from(line);
}

/* 竖排：每列一个字块从上往下排，列从右往左。不依赖 Safari 有问题的 writing-mode 宽度计算。
 * 签名相同的重复调用（拖动时）不重建 DOM。 */
function paintBannerText(span, el) {
  if (!span) return;
  const raw = String((el && el.content) || '').slice(0, 40);
  const sig = (el && el.vertical ? 'v' : 'h') + '|' + raw;
  if (span.dataset.bannerTextSig === sig) return;
  span.dataset.bannerTextSig = sig;
  span.textContent = '';
  if (!el || !el.vertical) {
    span.textContent = raw;
    return;
  }
  raw.split('\n').forEach(function (line) {
    const col = document.createElement('span');
    col.className = 'banner-vcol';
    bannerGraphemes(line).forEach(function (ch) {
      const cell = document.createElement('span');
      cell.className = 'banner-vch';
      cell.textContent = ch;
      col.appendChild(cell);
    });
    span.appendChild(col);
  });
}

function renderFlagEls(canvas, elements, opts) {
  opts = opts || {};
  if (!canvas) return;
  canvas.innerHTML = '';
  (elements || []).forEach(function (el, i) {
    const div = document.createElement('div');
    div.className = 'banner-el' + (opts.selected && el.id === opts.selected ? ' is-selected' : '') + (el.vertical ? ' is-v' : '');
    div.dataset.id = el.id;
    div.style.left = bannerClamp(el.x, 2, 98) + '%';
    div.style.top = bannerClamp(el.y, 2, 98) + '%';
    div.style.transform = 'translate(-50%,-50%) rotate(' + (Number(el.rotate) || 0) + 'deg)';
    div.style.zIndex = String(i + 1);
    if (el.vertical) div.style.width = bannerVerticalWidth(el);

    const span = document.createElement('span');
    span.className = 'banner-el-content';
    paintBannerText(span, el);
    span.style.fontSize = (Number(el.size) || 20) + 'px';
    span.style.color = /^#[0-9a-f]{6}$/i.test(el.color || '') ? el.color : '#fef3c7';
    div.appendChild(span);

    if (opts.withHandles && el.id === opts.selected) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'banner-el-del';
      del.dataset.act = 'del';
      del.textContent = '✕';
      const rot = document.createElement('span');
      rot.className = 'banner-el-rotate';
      rot.dataset.act = 'rotate';
      const hd = document.createElement('span');
      hd.className = 'banner-el-handle';
      hd.dataset.act = 'resize';
      div.appendChild(del);
      div.appendChild(rot);
      div.appendChild(hd);
    }
    canvas.appendChild(div);
  });
}

function renderBannerCanvas() {
  renderFlagEls($('bannerCanvas'), bannerState.elements, { selected: bannerState.selected, withHandles: true });
}

function renderBannerInspector() {
  const tools = $('bannerElTools');
  const empty = $('bannerElEmpty');
  if (!tools || !empty) return;
  const el = bannerSelectedEl();
  if (!el) {
    tools.hidden = true;
    empty.hidden = false;
    return;
  }
  tools.hidden = false;
  empty.hidden = true;
  const text = $('bannerElText');
  if (text) {
    text.value = el.content;
    text.disabled = el.type !== 'text';
  }
  if ($('bannerElVertical')) $('bannerElVertical').checked = !!el.vertical;
  if ($('bannerElSize')) $('bannerElSize').value = el.size;
  if ($('bannerElColor')) $('bannerElColor').value = /^#[0-9a-f]{6}$/i.test(el.color || '') ? el.color : '#fef3c7';
  if ($('bannerElRotate')) $('bannerElRotate').value = el.rotate || 0;
}

function bannerUpdateElDom() {
  const el = bannerSelectedEl();
  if (!el) return;
  const canvas = $('bannerCanvas');
  const div = canvas ? canvas.querySelector('.banner-el[data-id="' + el.id + '"]') : null;
  if (!div) return;
  div.style.left = el.x + '%';
  div.style.top = el.y + '%';
  div.style.transform = 'translate(-50%,-50%) rotate(' + (el.rotate || 0) + 'deg)';
  div.classList.toggle('is-v', !!el.vertical);
  if (el.vertical) div.style.width = bannerVerticalWidth(el);
  else div.style.removeProperty('width');
  const sp = div.querySelector('.banner-el-content');
  if (sp) {
    paintBannerText(sp, el);
    sp.style.fontSize = el.size + 'px';
    sp.style.color = el.color || '#fef3c7';
  }
}

function bannerNewEl(type, content) {
  const n = bannerState.elements.length;
  const el = {
    id: 'el' + (bannerState.seq++),
    type: type === 'emoji' ? 'emoji' : 'text',
    content: String(content || '').slice(0, 40),
    x: bannerClamp(50 + ((n % 3) - 1) * 16, 15, 85),
    y: bannerClamp(34 + (n % 4) * 13, 12, 88),
    size: type === 'emoji' ? 40 : 26,
    rotate: 0,
    color: type === 'emoji' ? '#ffffff' : '#fef3c7',
    vertical: false
  };
  bannerState.elements.push(el);
  bannerState.selected = el.id;
  renderBannerCanvas();
  renderBannerInspector();
  return el;
}

function paintBanner() {
  const flag = $('bannerFlag');
  const cloth = $('bannerCloth');
  if (cloth) cloth.style.background = bannerTheme().bg;
  if (flag) {
    BANNER_SHAPES.forEach(function (s) { flag.classList.toggle('shape-' + s.key, s.key === bannerState.shape); });
  }
  renderBannerCanvas();
  renderBannerInspector();
  $$('#bannerSwatches .banner-swatch').forEach(function (b, i) {
    b.classList.toggle('is-on', i === bannerState.theme);
  });
  $$('#bannerShapes .banner-shape').forEach(function (b) {
    b.classList.toggle('is-on', b.dataset.shape === bannerState.shape);
  });
}

function openBanner(opts) {
  opts = opts || {};
  const modal = $('bannerModal');
  if (!modal) return;

  bannerState = {
    ownerUid: opts.ownerUid || '',
    ownerName: opts.ownerName || '',
    billId: opts.billId || '',
    theme: 0,
    shape: 'classic',
    elements: [
      { id: 'el1', type: 'text', content: '旗开得胜', x: 50, y: 43, size: 34, rotate: 0, color: '#fef3c7', vertical: true },
      { id: 'el2', type: 'text', content: '赠 ' + (opts.ownerName || '团长'), x: 50, y: 86, size: 15, rotate: 0, color: '#fde68a', vertical: false }
    ],
    selected: 'el1',
    seq: 3
  };

  const sw = $('bannerSwatches');
  if (sw && !sw.dataset.ready) {
    sw.innerHTML = BANNER_THEMES.map(function (t, i) {
      return '<button type="button" class="banner-swatch" data-theme="' + i + '" title="' + t.name +
        '" style="background:' + t.bg + '"></button>';
    }).join('');
    sw.dataset.ready = '1';
  }

  const em = $('bannerEmojis');
  if (em && !em.dataset.ready) {
    em.innerHTML = BANNER_EMOJIS.map(function (e) {
      return '<button type="button" data-emoji="' + e + '">' + e + '</button>';
    }).join('');
    em.dataset.ready = '1';
  }

  const shapes = $('bannerShapes');
  if (shapes && !shapes.dataset.ready) {
    shapes.innerHTML = BANNER_SHAPES.map(function (s) {
      return '<button type="button" class="banner-shape" data-shape="' + s.key + '" title="' + s.name + '">' +
        '<i class="bs-icon bs-' + s.key + '" aria-hidden="true"></i>' + s.name + '</button>';
    }).join('');
    shapes.dataset.ready = '1';
  }

  if ($('bannerTitleInput')) $('bannerTitleInput').value = '赠 ' + (opts.ownerName || '团长') + ' 锦旗';
  // 不能给自己送锦旗（这个是硬规则，没有测试开关）
  const isSelf = Auth.isOn() && String(Auth.uid()) === String(opts.ownerUid);
  const selfBlocked = isSelf;
  // 赠送人：只能从这张账单的名单里选（团长已经排除在外），送过的人不再出现在列表里
  const giver = $('bannerGiver');
  const giftMembers = Array.isArray(opts.members) ? opts.members.slice() : [];
  let takenGivers = [];
  function paintGiverList() {
    if (!giver) return;
    const seen = {};
    const items = giftMembers.filter(function (m) {
      const nm = String(m.name || '').trim();
      if (!nm || seen[nm.toLowerCase()]) return false;
      if (takenGivers.some(function (t) { return String(t).trim().toLowerCase() === nm.toLowerCase(); })) return false;
      seen[nm.toLowerCase()] = true;
      return true;
    }).map(function (m) {
      const nm = String(m.name || '').trim();
      return {
        value: nm,
        label: nm,
        meta: (m.team ? '第 ' + m.team + ' 队' : '') + (m.job ? ' · ' + m.job : '')
      };
    });
    delete giver.dataset.id;
    giver.value = '';
    bannerState.noGiver = false;
    if (!items.length) {
      giver.disabled = true;
      giver.placeholder = giftMembers.length ? '名单里的人都已经送过锦旗了' : '这张账单没有可选的赠送人';
      bannerState.noGiver = true;
      return;
    }
    giver.disabled = !!isSelf;
    mountSearchSelect({
      input: giver,
      panel: $('bannerGiverPanel'),
      list: $('bannerGiverList'),
      items: items,
      value: items[0].value,
      empty: '名单里没有这个名字'
    });
  }
  paintGiverList();
  // 不能送的时候按钮照样能点，点了给一句明确的提示 —— 灰着点不动最容易被当成 Bug
  const blocked = !bannerState.ownerUid ? 'noBill'
    : (!Auth.isOn() ? 'login'
      : (selfBlocked ? 'self' : ''));
  bannerState.blocked = blocked;
  if ($('bannerSave')) {
    const sb = $('bannerSave');
    sb.disabled = false;
    sb.classList.toggle('is-off', !!blocked);
    sb.title = blocked === 'self' ? '不能给自己送锦旗'
      : (blocked === 'login' ? '先登录再送锦旗'
        : (blocked === 'noBill' ? '从账单详情打开才能送' : ''));
  }
  if ($('bannerHint')) {
    $('bannerHint').textContent = bannerState.ownerUid
      ? (!Auth.isOn() ? '登录后才能送锦旗，现在可以先导出图片。'
        : (selfBlocked
          ? '这是你自己的账单，不能给自己送锦旗。'
          : '送出去先进团长的收纳柜，他确认后才会上墙；每个账号每天只能送一面锦旗。'))
      : '从账单详情打开才能送进团长的收纳柜；这里可以先导出图片。';
  }
  if ($('bannerSub')) {
    $('bannerSub').textContent = bannerState.ownerUid
      ? '给 ' + bannerState.ownerName + ' 的锦旗 · 拖动文字/表情，选中后可旋转缩放'
      : '拖动文字/表情，选中后可旋转缩放';
  }

  bindBannerCanvas();
  paintBanner();
  modal.classList.add('is-on');
  modal.setAttribute('aria-hidden', 'false');

  // 这张账单我送过没有 / 哪些赠送人已经用掉：看「送出记录」而不是看锦旗还在不在（团长删了也算送过）
  bannerState.alreadySent = false;
  if (bannerState.ownerUid && bannerState.billId && Auth.isOn()) {
    const bid = bannerState.billId;
    SB.rpc('banner_sent_info', { p_bill_id: bid }).then(function (res) {
      if (bannerState.billId !== bid) return;          // 已经换了一张账单，别串台
      takenGivers = (res && res.givers) || [];
      paintGiverList();                                 // 送过的人从下拉里去掉
      if (!res || !res.sent) return;
      bannerState.alreadySent = true;
      bannerState.blocked = 'sent';
      const save = $('bannerSave');
      if (save) { save.disabled = false; save.classList.add('is-off'); save.title = '这张账单你已经送过锦旗了'; }
      if ($('bannerHint')) {
        $('bannerHint').textContent = '你已经给这张账单送过锦旗了；就算团长把锦旗删了，也不能再送第二面。';
      }
    }).catch(function () {});
  }
}

function closeBanner() {
  const m = $('bannerModal');
  if (!m) return;
  m.classList.remove('is-on');
  m.setAttribute('aria-hidden', 'true');
}

async function saveBanner(btn) {
  // 先把「为什么不能送」说清楚，别让按钮点了没反应
  if (bannerState.blocked === 'noBill') { toast('从账单详情打开才能送锦旗', 'err'); return; }
  if (bannerState.blocked === 'login' || !Auth.isOn()) { toast('先登录再送锦旗', 'err'); openAuth('login'); return; }
  if (bannerState.blocked === 'self') {
    toast('不能给自己送锦旗', 'err');
    return;
  }
  if (bannerState.blocked === 'sent' || bannerState.alreadySent) {
    toast('这面锦旗已经送到团长那里了，不能再改', 'err');
    return;
  }
  const els = bannerState.elements.map(function (e) {
    return {
      type: e.type,
      content: String(e.content || '').slice(0, 40),
      x: Math.round(e.x * 10) / 10,
      y: Math.round(e.y * 10) / 10,
      size: Math.round(e.size),
      rotate: Math.round(e.rotate || 0),
      color: e.color || '#fef3c7',
      vertical: !!e.vertical
    };
  });
  if (!els.length) { toast('先加一点文字或表情', 'err'); return; }
  if (bannerState.noGiver) { toast('这张账单的名单都送过锦旗了', 'err'); return; }
  const giverEl = $('bannerGiver');
  const giverName = giverEl ? String(giverEl.value || '').trim().slice(0, 20) : '';
  if (!giverName) { toast('先选赠送人（只能从账单名单里选）', 'err'); return; }
  if (giverEl && !giverEl.disabled && !giverEl.dataset.id) {
    toast('赠送人要从名单里选一个，不能自己写', 'err');
    return;
  }
  busy(btn, true, '送出中…');
  try {
    await SB.rpc('banner_save', {
      p_leader_uid: bannerState.ownerUid,
      p_bill_id: bannerState.billId || null,
      p_title: (($('bannerTitleInput') && $('bannerTitleInput').value) || '').trim(),
      p_theme: bannerTheme().key,
      p_shape: bannerShape().key,
      p_elements: els,
      p_wall_scale: 1,
      p_giver_name: giverName
    });
    bannerState.alreadySent = true;
    closeBanner();
    toast('已送进团长的收纳柜，他确认后才会挂到墙上');
    if ($('bannerWall')) loadBannerWall();
    // 详情里那颗按钮也跟着变灰（已经送过了）
    const gift = $('bmBannerBtn');
    if (gift) {
      gift.classList.add('bm-banner-off');
      gift.title = '这面锦旗已经送出去了，不能再改';
    }
  } catch (e) {
    toast(e.message || '送出失败', 'err');
  } finally {
    busy(btn, false);
  }
}

async function exportBanner(btn) {
  const flag = $('bannerFlag');
  if (!flag) return;
  busy(btn, true, '生成中…');
  const canvasEl = $('bannerCanvas');
  if (canvasEl) canvasEl.classList.add('is-exporting');
  try {
    // 等锦旗楷体（iOS 兜底 Web 字体）加载完再导出，避免导出的字和屏幕上的两套
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
    const html2canvas = await ensureHtml2Canvas();
    const canvas = await html2canvas(flag, { scale: 2, backgroundColor: null, useCORS: true });
    const a = document.createElement('a');
    a.download = '锦旗_' + (bannerState.ownerName || '团长') + '_' + today() + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    toast('锦旗图片已生成');
  } catch (e) {
    toast('生成失败：' + (e.message || e.name || '未知错误'), 'err');
  } finally {
    if (canvasEl) canvasEl.classList.remove('is-exporting');
    busy(btn, false);
  }
}

let bannerDrag = null;

function bindBannerCanvas() {
  const canvas = $('bannerCanvas');
  if (!canvas || canvas.dataset.bound) return;
  canvas.dataset.bound = '1';

  canvas.addEventListener('pointerdown', function (ev) {
    const div = ev.target.closest('.banner-el');
    if (!div) {
      bannerState.selected = null;
      renderBannerCanvas();
      renderBannerInspector();
      return;
    }
    const id = div.dataset.id;
    const act = ev.target.dataset ? ev.target.dataset.act : '';
    if (act === 'del') {
      bannerState.elements = bannerState.elements.filter(function (x) { return x.id !== id; });
      bannerState.selected = null;
      renderBannerCanvas();
      renderBannerInspector();
      return;
    }
    bannerState.selected = id;
    renderBannerCanvas();
    renderBannerInspector();

    const el = bannerState.elements.find(function (x) { return x.id === id; });
    if (!el) return;
    const r = canvas.getBoundingClientRect();
    bannerDrag = {
      el: el, act: act || 'move',
      startX: ev.clientX, startY: ev.clientY,
      x0: el.x, y0: el.y, size0: el.size, rot0: el.rotate || 0, rect: r
    };
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  });

  canvas.addEventListener('pointermove', function (ev) {
    const d = bannerDrag;
    if (!d) return;
    const dx = ev.clientX - d.startX;
    const dy = ev.clientY - d.startY;
    if (d.act === 'move') {
      d.el.x = bannerClamp(d.x0 + dx / d.rect.width * 100, 3, 97);
      d.el.y = bannerClamp(d.y0 + dy / d.rect.height * 100, 4, 96);
    } else if (d.act === 'resize') {
      d.el.size = Math.round(bannerClamp(d.size0 + dy * 0.6, 10, 72));
      if ($('bannerElSize')) $('bannerElSize').value = d.el.size;
    } else if (d.act === 'rotate') {
      const cx = d.rect.left + d.rect.width * d.el.x / 100;
      const cy = d.rect.top + d.rect.height * d.el.y / 100;
      let ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
      while (ang > 180) ang -= 360;
      while (ang < -180) ang += 360;
      d.el.rotate = Math.round(ang);
      if ($('bannerElRotate')) $('bannerElRotate').value = d.el.rotate;
    }
    bannerUpdateElDom();
    ev.preventDefault();
  });

  const stop = function () {
    if (!bannerDrag) return;
    bannerDrag = null;
    renderBannerInspector();
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
}
