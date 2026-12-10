/* ============================================================
 * 琉璃 · 液态玻璃（Liquid Glass）
 * ------------------------------------------------------------
 * 效果来源：Kyant0/AndroidLiquidGlass 的 Backdrop 库（Apache-2.0）
 *   https://github.com/Kyant0/AndroidLiquidGlass
 *   https://kyant.gitbook.io/backdrop
 * Backdrop 用 AGSL runtime shader 在 Skia 里做手机/桌面/Web 端渲染；
 * QQNT 主题是 DOM + Chromium，没有 runtime shader，这里按源码逐行复刻：
 *
 *   Lens.kt / Shaders.kt:
 *     sd    = sdRoundedRect(centered, halfSize, radius)
 *     d     = circleMap(1 - (-sd) / refractionHeight) * refractionAmount
 *     grad  = normalize(gradSdRoundedRect(centered, halfSize, gradRadius))
 *     coord = coord + d * grad
 *
 *   CSS 版：
 *     backdrop-filter: <原有色滤镜/模糊> url(#liuli-glass-N)
 *     filter = feImage(SDF 位移贴图) + feDisplacementMap(scale = 2 * amount)
 *     贴图 R/G 通道编码 grad 方向，负位移 = 向内采样（不会采到元素外的透明区）。
 *
 *   顺序照参考库文档：color filter ⇒ blur ⇒ lens（先饱和、再模糊、最后折射）。
 *   早年把 url(#lens) 放在 blur 前面，是因为当时玻璃直接用 18px 材质模糊，位移会
 *   被糊掉；现在玻璃只吃 ~4.7px 模糊（材质模糊 ×0.26），按参考库顺序边缘是
 *   「把已经柔和的背板弯折」，比「先扭清晰背板再糊掉」更接近 iOS。
 *
 * 边缘高光（Highlight.Default）逐像素复刻 DefaultHighlightShaderString：
 *   intensity = pow(|dot(gradSd, (cos angle, sin angle))|, falloff)
 *   只画在轮廓内侧 ringWidth 宽的环带上，白色 + plus-lighter（CSS 里 opacity = 0.5），
 *   样式见 assets/liquid-glass.css。
 *
 * 色散（chromaticAberration）与 depthEffect 也已复刻：
 *   - depthEffect：grad = normalize(gradSd + normalize(centered))，贴图里直接算进梯度；
 *   - 色散：SVG 没有逐通道的 feDisplacementMap，这里用 feColorMatrix 把
 *     SourceGraphic 拆成 R/G/B 三层，各用不同 scale 的 feDisplacementMap，
 *     再用 feBlend screen 叠回去。R 层位移量略大于 B 层，边缘就会出现
 *     参考库里那种细微的彩色镶边（参考库是 7 次采样，这里是 3 通道近似）。
 * ============================================================ */
(function () {
  'use strict';
  if (window.LiuliGlass) return;

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';

  var CONFIG = {
    enabled: false,
    strength: 44, // Backdrop lens(): refractionAmount，单位 px
    edge: 28, // Backdrop lens(): refractionHeight，单位 px
    dispersion: 0.55, // 色散强度 0..1（Backdrop 的 chromaticAberration），0 关闭
    depthEffect: true, // Backdrop lens(depthEffect)：给边缘折射叠加向心的厚度项
    highlight: true,
    highlightAngle: 45, // HighlightStyle.Default(angle)：高光法线方向，度
    highlightFalloff: 1, // HighlightStyle.Default(falloff)：pow 指数，越大越集中在对角
    ringWidth: 1, // 高光环宽度（轮廓内侧），px；Backdrop 是 stroke 2×ceil(0.5dp) 裁进形状
    maxMapDim: 512, // 位移贴图最长边；越大越精细、越慢
    maxHighlightDim: 1024, // 高光贴图最长边
    minSize: 20, // 小于 20px 的玻璃（小按钮等）不做透镜
    scanDelay: 140,
    bootDelays: [0, 240, 800, 1600, 3200]
  };

  // 承载层：和 liuli.css 的「唯一允许挂玻璃的容器」保持一致
  var CARRIER_SELECTOR = [
    '.ll-glass-layer',
    '.container-sidebar',
    '.recent-contact',
    '.right-sidebar',
    '.group-box',
    'body[data-hash^="#/notice/view/"] .notice',
    '.user-profile-card:not(.topbar-profile)',
    '.fs-panel'
  ].join(', ');
  // 弹层：浮在内容之上、背后是壁纸，折射最显眼。除了右键菜单/对话框，
  // 还覆盖主题 layout.css 里统一用 --ll-float-bg 上材质的那些浮层（菜单、表情面板、
  // 资料卡、悬浮卡、搜索面板等）。.q-dialog 是铺满窗口的透明外壳，不在此列。
  var POPUP_SELECTOR = [
    '.q-context-menu',
    '.q-context-sub-menu__container',
    '.q-menu',
    '.q-dialog-main',
    '.q-popup__main',
    '.q-popup__modal',
    '.form-modal',
    '.q-pulldown-menu-wrapper',
    '.pulldown-menu',
    '.menu-stickers-panel',
    // 2026-12-10 12:0x 真机采样：表情回应行 .menu-stickers（242×38，position:relative）
    // 与表情选择面板（.expression-panel 内承载材质的那一层）已经和侧栏面板同一套
    // fill + blur，但没有 .liuli-glass-highlight 这一圈高光描边——它们以前不在引擎
    // 的浮层清单里。只把「真的带 backdrop-filter 的那一层」收进来：引擎本身会跳过
    // bf:none 与 static 的元素，嵌套层（layout.css:2001 已把内层材质清掉）不会拿两次。
    '.menu-stickers',
    '.expression-panel > *',
    '.expression-panel-inner',
    '.sticker-panel',
    '.handoff-menu',
    '.q-float-card:not(.bar-more-menu)',
    '.bar-more-menu-inner',
    '.panel-container',
    '.buddy-profile',
    '.group-profile-card',
    '.group-member-card',
    '.mini-buddy',
    '.editor-at-panel',
    '.bot-panel-wrapper',
    // 上游 .16 把 liuli.css 的弹层选择器从 [class*='popover'] 收窄成这三个类名，
    // 玻璃引擎跟着收窄，避免给没有材质背板的元素建滤镜。
    '.q-popover',
    '.el-popover',
    '.driver-popover'
  ].join(', ');
  // 右键菜单比较特殊：主题把材质/模糊画在 ::before 上（父级带 backdrop-filter
  // 会让 position:fixed 的子菜单错位），所以引擎只写 --ll-glass-lens-filter，
  // 由 liquid-glass.css 套到伪元素上；元素本身不设置 inline backdrop-filter。
  var PSEUDO_POPUP_SELECTOR =
    '.q-context-menu:not(.is-pure), .q-context-menu.is-pure:has(> .q-context-menu-item)';
  var TARGET_SELECTOR = CARRIER_SELECTOR + ', ' + POPUP_SELECTOR;
  var HELP_SUBMENU_SELECTOR =
    'body > .q-context-menu.more-menu > .q-context-sub-menu > .q-context-sub-menu__container';

  var els = new Map(); // element -> record
  var filters = new Map(); // key -> { id, key, el, w, h, refs }
  var filterSeq = 0;
  var helpAnchorSeq = 0;
  var svg = null;
  var ro = null;
  var mo = null;
  var scanTimer = 0;
  var scanQueued = false;
  var appliedSig = '';
  var stats = {
    elements: 0,
    filters: 0,
    maps: 0,
    skipped: 0,
    lastMs: 0,
    supported: false
  };

  // ── Backdrop Shaders.kt 的 JS 复刻 ─────────────────────────
  // radiusAt: radii = [topLeft, topRight, bottomRight, bottomLeft]
  function radiusAt(x, y, radii) {
    if (x >= 0 && y <= 0) return radii[1];
    if (x >= 0) return radii[2];
    if (y <= 0) return radii[0];
    return radii[3];
  }

  function sdRoundedRect(cx, cy, hx, hy, radius) {
    var qx = Math.abs(cx) - (hx - radius);
    var qy = Math.abs(cy) - (hy - radius);
    var ox = Math.max(qx, 0);
    var oy = Math.max(qy, 0);
    var outside = Math.sqrt(ox * ox + oy * oy) - radius;
    var inside = Math.min(Math.max(qx, qy), 0);
    return outside + inside;
  }

  function gradSdRoundedRect(cx, cy, hx, hy, radius) {
    var qx = Math.abs(cx) - (hx - radius);
    var qy = Math.abs(cy) - (hy - radius);
    var sx = cx < 0 ? -1 : cx > 0 ? 1 : 0;
    var sy = cy < 0 ? -1 : cy > 0 ? 1 : 0;
    if (qx >= 0 || qy >= 0) {
      var mx = Math.max(qx, 0);
      var my = Math.max(qy, 0);
      var len = Math.sqrt(mx * mx + my * my);
      if (len < 1e-6) return [0, 0];
      return [(sx * mx) / len, (sy * my) / len];
    }
    var gradX = qx >= qy ? 1 : 0; // step(qy, qx)
    return [sx * gradX, sy * (1 - gradX)];
  }

  function circleMap(x) {
    return 1 - Math.sqrt(Math.max(0, 1 - x * x));
  }

  function readRadii(el, w, h) {
    var cs;
    try {
      cs = getComputedStyle(el);
    } catch (e) {
      return [0, 0, 0, 0];
    }
    function val(name) {
      var raw = String(cs.getPropertyValue(name) || '0').trim();
      if (!raw) return 0;
      if (raw.charAt(raw.length - 1) === '%') {
        return (parseFloat(raw) / 100) * Math.min(w, h);
      }
      var n = parseFloat(raw);
      return isFinite(n) ? n : 0;
    }
    var maxR = Math.min(w, h) / 2;
    var radii = [
      val('border-top-left-radius'),
      val('border-top-right-radius'),
      val('border-bottom-right-radius'),
      val('border-bottom-left-radius')
    ];
    for (var i = 0; i < 4; i++) {
      radii[i] = Math.max(0, Math.min(radii[i], maxR));
    }
    return radii;
  }

  // ── 位移贴图 ───────────────────────────────────────────────
  // 逐像素复刻 RoundedRectRefractionShaderString，输出 PNG dataURL。
  function buildMap(w, h, radii, edge, strength, depthEffect) {
    var edgePx = Math.max(1, Math.min(edge, Math.min(w, h) / 2));
    var amount = Math.max(1, Math.min(strength, Math.min(w, h) / 2));
    var scale = Math.min(1, CONFIG.maxMapDim / Math.max(w, h));
    var mw = Math.max(2, Math.ceil(w * scale));
    var mh = Math.max(2, Math.ceil(h * scale));
    var hx = w / 2;
    var hy = h / 2;
    var sx = w / mw;
    var sy = h / mh;
    var canvas = document.createElement('canvas');
    canvas.width = mw;
    canvas.height = mh;
    var ctx = canvas.getContext('2d');
    var img = ctx.createImageData(mw, mh);
    var data = img.data;
    var gradMin = Math.min(hx, hy);
    for (var py = 0; py < mh; py++) {
      var cy = (py + 0.5) * sy - hy;
      for (var px = 0; px < mw; px++) {
        var cx = (px + 0.5) * sx - hx;
        var o = (py * mw + px) * 4;
        var radius = radiusAt(cx, cy, radii);
        var sd = sdRoundedRect(cx, cy, hx, hy, radius);
        var depth = -sd;
        if (depth > 0 && depth < edgePx) {
          var u = 1 - depth / edgePx;
          var d = circleMap(u) * -amount;
          var gradRadius = Math.min(radius * 1.5, gradMin);
          var g = gradSdRoundedRect(cx, cy, hx, hy, gradRadius);
          if (depthEffect) {
            // Backdrop: grad = normalize(gradSd + depthEffect * normalize(centered))
            var nx = hx > 0 ? cx / hx : 0;
            var ny = hy > 0 ? cy / hy : 0;
            var nl = Math.sqrt(nx * nx + ny * ny);
            if (nl > 1e-6) {
              var gx = g[0] + nx / nl;
              var gy = g[1] + ny / nl;
              var gl = Math.sqrt(gx * gx + gy * gy);
              if (gl > 1e-6) g = [gx / gl, gy / gl];
            }
          }
          data[o] = Math.round(128 + ((d * g[0]) / (2 * amount)) * 255);
          data[o + 1] = Math.round(128 + ((d * g[1]) / (2 * amount)) * 255);
        } else {
          data[o] = 128; // 中性：不位移
          data[o + 1] = 128;
        }
        data[o + 2] = 128;
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      url: canvas.toDataURL('image/png'),
      amount: amount,
      edgePx: edgePx,
      mw: mw,
      mh: mh
    };
  }

  // ── 高光贴图 ───────────────────────────────────────────────
  // 逐像素复刻 DefaultHighlightShaderString：
  //   grad      = gradSdRoundedRect(centered, halfSize, min(radius * 1.5, min(hx, hy)))
  //   normal    = (cos angle, sin angle)
  //   intensity = pow(|dot(grad, normal)|, falloff)
  // Backdrop 把这个 shader 当描边画笔（stroke 2×ceil(width)，裁进形状），所以只有
  // 轮廓内侧 ringWidth 宽的环带出高光；这里直接把环带烘进 alpha 通道，
  // 四条直边 ≈0.707、左上与右下角 1.0、右上与左下角 0。
  var highlightMaps = new Map(); // key -> { key, url, refs }

  function highlightKey(w, h, radii, angle, falloff, ringWidth, dpr) {
    var r = radii
      .map(function (v) {
        return Math.round(v * 10) / 10;
      })
      .join(',');
    return (
      Math.ceil(w) +
      'x' +
      Math.ceil(h) +
      '|' +
      r +
      '|' +
      Math.round(angle) +
      '|' +
      Math.round(falloff * 20) +
      '|' +
      Math.round(ringWidth * 10) +
      '|' +
      Math.round(dpr * 100)
    );
  }

  function buildHighlightMap(w, h, radii, angle, falloff, ringWidth, dpr) {
    var scale = Math.min(Math.max(1, dpr), 2);
    scale = Math.min(scale, CONFIG.maxHighlightDim / Math.max(w, h));
    if (!(scale > 0)) scale = 1;
    var mw = Math.max(2, Math.ceil(w * scale));
    var mh = Math.max(2, Math.ceil(h * scale));
    var hx = w / 2;
    var hy = h / 2;
    var sx = w / mw;
    var sy = h / mh;
    var gradMin = Math.min(hx, hy);
    var rad = (angle * Math.PI) / 180;
    var nx = Math.cos(rad);
    var ny = Math.sin(rad);
    var canvas = document.createElement('canvas');
    canvas.width = mw;
    canvas.height = mh;
    var ctx = canvas.getContext('2d');
    var img = ctx.createImageData(mw, mh);
    var data = img.data;
    for (var py = 0; py < mh; py++) {
      var cy = (py + 0.5) * sy - hy;
      for (var px = 0; px < mw; px++) {
        var cx = (px + 0.5) * sx - hx;
        var o = (py * mw + px) * 4;
        var radius = radiusAt(cx, cy, radii);
        var sd = sdRoundedRect(cx, cy, hx, hy, radius);
        // 外沿由元素的 border-radius 裁掉，这里只做 ±0.5px 抗锯齿；
        // 内沿在 ringWidth 处收口，中间是完整的 1px 亮带。
        var outer = Math.max(0, Math.min(1, 0.5 - sd));
        var inner = Math.max(0, Math.min(1, ringWidth + 0.5 + sd));
        var cover = outer * inner;
        if (cover <= 0) continue;
        var gradRadius = Math.min(radius * 1.5, gradMin);
        var g = gradSdRoundedRect(cx, cy, hx, hy, gradRadius);
        var d = Math.abs(g[0] * nx + g[1] * ny);
        var intensity = falloff === 1 ? d : Math.pow(d, falloff);
        data[o] = 255;
        data[o + 1] = 255;
        data[o + 2] = 255;
        data[o + 3] = Math.round(255 * intensity * cover);
      }
    }
    ctx.putImageData(img, 0, 0);
    return { url: canvas.toDataURL('image/png'), mw: mw, mh: mh };
  }

  function currentDpr() {
    try {
      return Number(window.devicePixelRatio) || 1;
    } catch (e) {
      return 1;
    }
  }

  function obtainHighlightMap(w, h, radii) {
    var key = highlightKey(
      w,
      h,
      radii,
      CONFIG.highlightAngle,
      CONFIG.highlightFalloff,
      CONFIG.ringWidth,
      currentDpr()
    );
    var rec = highlightMaps.get(key);
    if (rec) {
      rec.refs++;
      return rec;
    }
    var map = buildHighlightMap(
      w,
      h,
      radii,
      CONFIG.highlightAngle,
      CONFIG.highlightFalloff,
      CONFIG.ringWidth,
      currentDpr()
    );
    rec = { key: key, url: map.url, refs: 1 };
    highlightMaps.set(key, rec);
    return rec;
  }

  function releaseHighlightMap(key) {
    if (!key) return;
    var rec = highlightMaps.get(key);
    if (!rec) return;
    rec.refs--;
    if (rec.refs <= 0) highlightMaps.delete(key);
  }

  // ── SVG filter 容器 ────────────────────────────────────────
  function ensureSvg() {
    if (svg && svg.isConnected) return svg;
    svg = document.getElementById('liuli-glass-defs');
    if (svg) return svg;
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('id', 'liuli-glass-defs');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none;';
    var defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);
    (document.body || document.documentElement).appendChild(svg);
    return svg;
  }

  function filterKey(w, h, radii, edge, strength, dispersion, depthEffect) {
    var r = radii
      .map(function (v) {
        return Math.round(v * 10) / 10;
      })
      .join(',');
    return (
      Math.ceil(w) +
      'x' +
      Math.ceil(h) +
      '|' +
      r +
      '|' +
      Math.round(edge) +
      '|' +
      Math.round(strength) +
      '|' +
      Math.round(dispersion * 20) +
      '|' +
      (depthEffect ? 'd' : 'n')
    );
  }

  // feColorMatrix：只保留一个颜色通道、alpha 原样保留
  var CHANNEL_MATRIX = {
    r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
    b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'
  };

  function createFilter(key, w, h, radii, edge, strength, dispersion, depthEffect) {
    var root = ensureSvg();
    var defs = root.firstChild;
    var fw = Math.ceil(w);
    var fh = Math.ceil(h);
    var map = buildMap(fw, fh, radii, edge, strength, depthEffect);
    var id = 'liuli-glass-' + ++filterSeq;
    var filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', String(fw));
    filter.setAttribute('height', String(fh));
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    function mk(tag, attrs) {
      var el = document.createElementNS(SVG_NS, tag);
      if (attrs) {
        for (var k in attrs) el.setAttribute(k, String(attrs[k]));
      }
      return el;
    }
    var feImage = mk('feImage', {
      x: 0,
      y: 0,
      width: fw,
      height: fh,
      preserveAspectRatio: 'none',
      result: 'map',
      href: map.url
    });
    feImage.setAttributeNS(XLINK_NS, 'xlink:href', map.url);
    filter.appendChild(feImage);

    var amount = map.amount;
    // 色散：R 通道位移多 delta、B 通道少 delta；delta 随色散强度线性放大。
    // 参考库在边缘附近最强（chromaticAberration * (cx*cy)/(hx*hy)），这里取
    // 0.62 倍 amount 的上限，让 0.4~0.5 在 ~5px 模糊下也能看到彩边。
    var disp = Math.max(0, Math.min(1, dispersion));
    var delta = amount * disp * 0.62;
    if (disp >= 0.03 && delta >= 0.25) {
      var scales = {
        r: 2 * (amount + delta),
        g: 2 * amount,
        b: 2 * Math.max(1, amount - delta)
      };
      ['r', 'g', 'b'].forEach(function (ch) {
        filter.appendChild(
          mk('feColorMatrix', {
            in: 'SourceGraphic',
            type: 'matrix',
            values: CHANNEL_MATRIX[ch],
            result: ch + '0'
          })
        );
        filter.appendChild(
          mk('feDisplacementMap', {
            in: ch + '0',
            in2: 'map',
            scale: scales[ch],
            xChannelSelector: 'R',
            yChannelSelector: 'G',
            result: ch + '1'
          })
        );
      });
      filter.appendChild(mk('feBlend', { in: 'r1', in2: 'g1', mode: 'screen', result: 'rg' }));
      filter.appendChild(mk('feBlend', { in: 'rg', in2: 'b1', mode: 'screen' }));
    } else {
      filter.appendChild(
        mk('feDisplacementMap', {
          in: 'SourceGraphic',
          in2: 'map',
          scale: String(2 * amount),
          xChannelSelector: 'R',
          yChannelSelector: 'G'
        })
      );
    }
    defs.appendChild(filter);
    var rec = { id: id, key: key, el: filter, w: fw, h: fh, refs: 1 };
    filters.set(key, rec);
    stats.maps++;
    return rec;
  }

  function releaseFilter(key) {
    var f = filters.get(key);
    if (!f) return;
    f.refs--;
    if (f.refs <= 0) {
      try {
        f.el.remove();
      } catch (e) {}
      filters.delete(key);
    }
  }

  function releaseAllFilters() {
    filters.forEach(function (f) {
      try {
        f.el.remove();
      } catch (e) {}
    });
    filters.clear();
  }

  // ── 高光层 / 内阴影层 ─────────────────────────────────────
  function applyHighlight(rec, cs) {
    if (!CONFIG.highlight) {
      removeHighlight(rec);
      return;
    }
    var el = rec.el;
    if (rec.overlay && rec.overlay.isConnected) {
      if (rec.overlay.parentElement !== el) el.appendChild(rec.overlay);
      ensureDepth(rec, el);
    } else {
      // 绝对定位的高光层需要元素自己是定位上下文；static 元素不冒险改布局，跳过。
      if (cs.position === 'static') {
        stats.skipped++;
        return;
      }
      var ov = document.createElement('div');
      ov.className = 'liuli-glass-highlight';
      ov.setAttribute('aria-hidden', 'true');
      el.appendChild(ov);
      rec.overlay = ov;
      ensureDepth(rec, el);
    }
    // 尺寸、圆角、角度、falloff、dpr 任一变化就换一张贴图（key 里都带着）
    var key = highlightKey(
      rec.w,
      rec.h,
      rec.radii,
      CONFIG.highlightAngle,
      CONFIG.highlightFalloff,
      CONFIG.ringWidth,
      currentDpr()
    );
    if (rec.highlightKey !== key) {
      var map = obtainHighlightMap(rec.w, rec.h, rec.radii);
      releaseHighlightMap(rec.highlightKey);
      rec.highlightKey = map.key;
      rec.overlay.style.backgroundImage = 'url("' + map.url + '")';
    }
  }

  // 内阴影层（Backdrop InnerShadow.Default）：顶部内侧一条柔和暗带，
  // 参数在 assets/liquid-glass.css。
  function ensureDepth(rec, el) {
    if (rec.depth && rec.depth.isConnected) {
      if (rec.depth.parentElement !== el) el.appendChild(rec.depth);
      return;
    }
    var dp = document.createElement('div');
    dp.className = 'liuli-glass-depth';
    dp.setAttribute('aria-hidden', 'true');
    el.appendChild(dp);
    rec.depth = dp;
  }

  function removeHighlight(rec) {
    if (rec.overlay) {
      try {
        rec.overlay.remove();
      } catch (e) {}
      rec.overlay = null;
    }
    releaseHighlightMap(rec.highlightKey);
    rec.highlightKey = '';
    if (rec.depth) {
      try {
        rec.depth.remove();
      } catch (e) {}
      rec.depth = null;
    }
  }

  // ── 应用 / 撤销 ────────────────────────────────────────────
  function isCarrier(el) {
    try {
      return el.matches(CARRIER_SELECTOR);
    } catch (e) {
      return false;
    }
  }

  function isPopup(el) {
    try {
      return el.matches(POPUP_SELECTOR);
    } catch (e) {
      return false;
    }
  }

  function isPseudoPopup(el) {
    try {
      return el.matches(PSEUDO_POPUP_SELECTOR);
    } catch (e) {
      return false;
    }
  }

  function restoreInline(rec) {
    var el = rec.el;
    try {
      if (rec.inline) el.style.setProperty('backdrop-filter', rec.inline, rec.inlinePrio);
      else el.style.removeProperty('backdrop-filter');
      if (rec.inlineW) el.style.setProperty('-webkit-backdrop-filter', rec.inlineW, rec.inlineWPrio);
      else el.style.removeProperty('-webkit-backdrop-filter');
      el.style.removeProperty('--ll-glass-lens-filter');
    } catch (e) {}
  }

  function syncHelpPlate(rec, filter) {
    var el = rec.el;
    var current = rec.helpPlate;
    if (current) {
      current.node.style.setProperty('--ll-glass-lens-filter', filter);
      current.update();
      return;
    }
    var menu = el.parentElement && el.parentElement.parentElement;
    if (!menu || menu.parentElement !== document.body || !menu.matches('.q-context-menu.more-menu')) return;
    var node = document.createElement('div');
    node.className = 'liuli-help-glass-plate';
    node.setAttribute('aria-hidden', 'true');
    var anchor = '--ll-help-glass-' + ++helpAnchorSeq;
    var previousAnchor = el.style.getPropertyValue('anchor-name');
    var previousPriority = el.style.getPropertyPriority('anchor-name');
    el.style.setProperty('anchor-name', '--ll-help-submenu, ' + anchor);
    node.style.setProperty('position-anchor', anchor);
    node.style.setProperty('--ll-glass-lens-filter', filter);
    var frame = 0;
    var observer;
    var sourceAnimation;
    var plateAnimation;
    function update() {
      if (!el.isConnected || !menu.isConnected || !menu.contains(el)) {
        dropElement(el);
        return;
      }
      var bounds = menu.getBoundingClientRect();
      var item = el.getBoundingClientRect();
      var left = bounds.left + menu.clientLeft;
      var top = bounds.top + menu.clientTop;
      var inset = [top - item.top, item.right - left - menu.clientWidth,
        item.bottom - top - menu.clientHeight, left - item.left];
      node.style.clipPath = 'inset(' + inset.map(function (value) {
        return Math.max(0, value) + 'px';
      }).join(' ') + ')';
      var style = getComputedStyle(el);
      node.style.opacity = style.opacity;
      node.style.visibility = style.visibility;
      var animations = el.getAnimations();
      var entrance = animations.find(function (anim) {
        return anim.animationName === 'liuli-pop-in' && anim.startTime != null;
      });
      if (entrance !== sourceAnimation) {
        if (plateAnimation) plateAnimation.cancel();
        plateAnimation = null;
        sourceAnimation = entrance;
        if (entrance) {
          var effect = entrance.effect;
          var opacity = effect.getKeyframes().map(function (keyframe) {
            return { opacity: keyframe.opacity, offset: keyframe.computedOffset, easing: keyframe.easing };
          });
          plateAnimation = node.animate(opacity, effect.getTiming());
          plateAnimation.startTime = entrance.startTime;
        }
      }
      if (!frame && animations.some(function (anim) {
        return anim.pending || anim.playState === 'running';
      })) frame = requestAnimationFrame(function () {
        frame = 0;
        update();
      });
    }
    function onAnimation(event) {
      if (event.target === el) update();
    }
    rec.helpPlate = {
      node: node,
      update: update,
      dispose: function () {
        if (frame) cancelAnimationFrame(frame);
        if (plateAnimation) plateAnimation.cancel();
        if (observer) observer.disconnect();
        menu.removeEventListener('scroll', update, true);
        el.removeEventListener('animationstart', onAnimation);
        el.removeEventListener('animationend', onAnimation);
        el.removeEventListener('animationcancel', onAnimation);
        if (previousAnchor) el.style.setProperty('anchor-name', previousAnchor, previousPriority);
        else el.style.removeProperty('anchor-name');
        node.remove();
      }
    };
    menu.after(node);
    update();
    menu.addEventListener('scroll', update, {capture: true, passive: true});
    el.addEventListener('animationstart', onAnimation);
    el.addEventListener('animationend', onAnimation);
    el.addEventListener('animationcancel', onAnimation);
    if (window.ResizeObserver) {
      observer = new ResizeObserver(update);
      observer.observe(menu);
      observer.observe(el);
    }
  }

  function dropElement(el) {
    var rec = els.get(el);
    if (!rec) return;
    els.delete(el);
    if (rec.helpPlate) rec.helpPlate.dispose();
    if (ro) {
      try {
        ro.unobserve(el);
      } catch (e) {}
    }
    removeHighlight(rec);
    if (rec.filterKey) releaseFilter(rec.filterKey);
    restoreInline(rec);
    try {
      el.removeAttribute('data-liuli-glass-lens');
    } catch (e) {}
    try {
      el.style.removeProperty('--ll-glass-lens-filter');
    } catch (e) {}
    try {
      el.classList.remove('liuli-glass-lens');
    } catch (e) {}
    updateStats();
  }

  function dropAllElements() {
    var list = [];
    els.forEach(function (rec) {
      list.push(rec.el);
    });
    for (var i = 0; i < list.length; i++) dropElement(list[i]);
    els.clear();
  }

  function baseBackdrop(el, computed) {
    if (isCarrier(el)) return 'var(--ll-material-blur)';
    var base = String(computed || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!base || base === 'none') return '';
    // 去掉上一次自己加进去的 url(#...)，避免重复叠加
    base = base.replace(/url\([^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
    return base;
  }

  function applyElement(el) {
    if (!CONFIG.enabled) return;
    if (!el.isConnected) {
      dropElement(el);
      return;
    }
    var cs;
    try {
      cs = getComputedStyle(el);
    } catch (e) {
      return;
    }
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    var bf = cs.backdropFilter || cs.webkitBackdropFilter || '';
    var carrier = isCarrier(el);
    var popup = isPopup(el);
    // 视口背板独立绘制。容器只保留高光，不能再装一个内联滤镜。
    var helpPlate = cs.getPropertyValue('--ll-help-viewport-plate').trim() === '1';
    var pseudo = isPseudoPopup(el) || helpPlate;
    if ((!bf || bf === 'none') && !pseudo) {
      // 没有 backdrop-filter 就没有可折射的背板；右键菜单是例外——材质和模糊
      // 画在 ::before 上，走伪元素路径。
      return;
    }
    var parent = el.parentElement;
    // 玻璃叠玻璃只处理最外层；但表情回应行（.menu-stickers）虽然是操作菜单 root 的
    // 子孙，它自己是独立一块圆角玻璃（比菜单还宽），必须单独拿一层高光描边，
    // 否则它就只有 fill + blur、没有面板那一圈环带 —— 真机截图里就是「透明底」。
    var nestedGlass = false;
    try {
      // 「更多」菜单里弹出的「帮助」二级菜单也是自己一块圆角玻璃：它是 more-menu 的子孙，
      // 之前同样被这条守卫跳过，所以只有 fill + blur、没有面板那圈环带（真机截图：比主菜单浅）。
      nestedGlass = el.matches('.menu-stickers, .menu-stickers-wrapper, .q-context-sub-menu__container');
    } catch (e) {}
    if (parent && !nestedGlass) {
      try {
        var glassParent = parent.closest(TARGET_SELECTOR);
        if (glassParent && els.has(glassParent)) return; // 玻璃叠玻璃：只处理最外层
      } catch (e) {}
    }
    var rect = el.getBoundingClientRect();
    var w = rect.width;
    var h = rect.height;
    if (!(w >= CONFIG.minSize && h >= CONFIG.minSize)) return;
    var radii = readRadii(el, w, h);
    var key = filterKey(w, h, radii, CONFIG.edge, CONFIG.strength, CONFIG.dispersion, CONFIG.depthEffect);
    var rec = els.get(el);
    var f = filters.get(key);
    var newRef = !rec || rec.filterKey !== key;
    if (!f) {
      f = createFilter(
        key,
        w,
        h,
        radii,
        CONFIG.edge,
        CONFIG.strength,
        CONFIG.dispersion,
        CONFIG.depthEffect
      );
    } else if (newRef) {
      f.refs++;
    }
    if (rec && rec.filterKey && rec.filterKey !== key) releaseFilter(rec.filterKey);
    if (!rec) {
      rec = {
        el: el,
        inline: el.style.getPropertyValue('backdrop-filter'),
        inlinePrio: el.style.getPropertyPriority('backdrop-filter'),
        inlineW: el.style.getPropertyValue('-webkit-backdrop-filter'),
        inlineWPrio: el.style.getPropertyPriority('-webkit-backdrop-filter'),
        filterKey: '',
        w: 0,
        h: 0,
        popup: popup,
        pseudo: pseudo,
        overlay: null,
        highlightKey: '',
        depth: null
      };
      els.set(el, rec);
      if (ro) {
        try {
          ro.observe(el);
        } catch (e) {}
      }
    }
    var composed;
    if (pseudo) {
      // 右键菜单：不碰元素自身的 backdrop-filter（会破坏 fixed 子菜单定位），
      // 只写自定义属性，由 liquid-glass.css 把它套到 ::before 上。
      // 2026-12-10 11:1x：基线从 --ll-glass-popup-blur（8.7px）改成面板那一档
      // --ll-glass-blur（4.7px）——菜单要与侧栏面板完全一致，折射只是附加在同一个模糊上。
      var popupBase = 'var(--ll-glass-blur, var(--ll-material-blur))';
      composed = popupBase + ' url(#' + f.id + ')';
      try {
        el.style.setProperty('--ll-glass-lens-filter', composed);
        el.dataset.liuliGlassLens = '1';
        el.classList.add('liuli-glass-lens');
      } catch (e) {
        releaseFilter(key);
        return;
      }
    } else {
      var base = carrier ? 'var(--ll-glass-blur, var(--ll-material-blur))' : baseBackdrop(el, bf);
      // 顺序照参考库文档：color filter ⇒ blur ⇒ lens。位移作用在已经模糊过的背板上，
      // 边缘是「把柔和背板弯折」，比「先扭清晰背板再糊掉」更接近 iOS。
      // 早年的「必须先折射后模糊」是 18px 材质模糊下的结论（lab2/run5），现在玻璃
      // 只吃 ~4.7px 模糊（材质模糊 ×0.26），前提已经不成立。
      composed = base ? base + ' url(#' + f.id + ')' : 'url(#' + f.id + ')';
      try {
        el.style.setProperty('backdrop-filter', composed, 'important');
        el.style.setProperty('-webkit-backdrop-filter', composed, 'important');
        el.dataset.liuliGlassLens = '1';
        el.classList.add('liuli-glass-lens');
      } catch (e) {
        releaseFilter(key);
        return;
      }
    }
    if (helpPlate) syncHelpPlate(rec, composed);
    else if (rec.helpPlate) {
      rec.helpPlate.dispose();
      rec.helpPlate = null;
    }
    rec.filterKey = key;
    rec.w = w;
    rec.h = h;
    rec.radii = radii;
    applyHighlight(rec, cs);
    updateStats();
  }

  // ── 扫描 ───────────────────────────────────────────────────
  function scan() {
    scanQueued = false;
    if (!CONFIG.enabled) return;
    var t0 = 0;
    try {
      t0 = performance.now();
    } catch (e) {}
    var list;
    try {
      list = document.querySelectorAll(TARGET_SELECTOR);
    } catch (e) {
      return;
    }
    for (var i = 0; i < list.length; i++) applyElement(list[i]);
    // 清理已经从 DOM 移除的元素
    var dead = [];
    els.forEach(function (rec) {
      if (!rec.el.isConnected) dead.push(rec.el);
    });
    for (var j = 0; j < dead.length; j++) dropElement(dead[j]);
    try {
      stats.lastMs = Math.round(performance.now() - t0);
    } catch (e) {}
    updateStats();
  }

  function scheduleScan(delay) {
    if (!CONFIG.enabled) return;
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = 0;
      if (!CONFIG.enabled) return;
      if (scanQueued) return;
      scanQueued = true;
      try {
        if (window.requestAnimationFrame) {
          window.requestAnimationFrame(function () {
            if (!scanQueued) return;
            scan();
          });
        } else {
          scan();
        }
      } catch (e) {
        scan();
      }
    }, typeof delay === 'number' ? delay : CONFIG.scanDelay);
  }

  function updateStats() {
    stats.elements = els.size;
    stats.filters = filters.size;
    window.__liuliGlassStats = {
      elements: stats.elements,
      filters: stats.filters,
      maps: stats.maps,
      skipped: stats.skipped,
      lastMs: stats.lastMs,
      supported: stats.supported,
      config: {
        enabled: CONFIG.enabled,
        strength: CONFIG.strength,
        edge: CONFIG.edge,
        dispersion: CONFIG.dispersion,
        depthEffect: CONFIG.depthEffect,
        highlight: CONFIG.highlight,
        highlightAngle: CONFIG.highlightAngle,
        highlightFalloff: CONFIG.highlightFalloff,
        ringWidth: CONFIG.ringWidth
      }
    };
  }

  function installObservers() {
    if (!ro && window.ResizeObserver) {
      ro = new ResizeObserver(function (entries) {
        if (!CONFIG.enabled) return;
        var changed = false;
        for (var i = 0; i < entries.length; i++) {
          var rec = els.get(entries[i].target);
          if (!rec) continue;
          var r = entries[i].target.getBoundingClientRect();
          if (Math.abs(r.width - rec.w) > 0.5 || Math.abs(r.height - rec.h) > 0.5) {
            changed = true;
            break;
          }
        }
        if (changed) scheduleScan(80);
      });
    }
    if (!mo && window.MutationObserver) {
      mo = new MutationObserver(function (mutations) {
        if (!CONFIG.enabled) return;
        // Mount the decorative plate in the same turn as the native submenu, before the
        // general scan delay, so its fade can start on the native animation timeline.
        mutations.forEach(function (mutation) {
          if (mutation.type !== 'childList') return;
          mutation.addedNodes.forEach(function (node) {
            if (node.nodeType !== 1) return;
            var submenu = node.matches(HELP_SUBMENU_SELECTOR) ? node : null;
            if (!submenu && node.matches('.q-context-menu.more-menu, .q-context-sub-menu')) {
              submenu = node.querySelector(HELP_SUBMENU_SELECTOR);
            }
            if (submenu) applyElement(submenu);
          });
        });
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          if (m.type === 'childList' && (m.addedNodes.length || m.removedNodes.length)) {
            scheduleScan();
            return;
          }
          if (m.type === 'attributes') {
            scheduleScan();
            return;
          }
        }
      });
      try {
        mo.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          // data-liuli-glass 是主题 applyOverrides 给承载层打的标记：它一改，
          // 说明主题刚重写了这些元素的内联 backdrop-filter，需要重新套一次透镜。
          attributeFilter: ['class', 'data-liuli-glass']
        });
      } catch (e) {}
    }
    if (!window.__liuliGlassRouteHook) {
      window.__liuliGlassRouteHook = true;
      try {
        window.addEventListener('liuli-route', function () {
          scheduleScan(120);
        });
      } catch (e) {}
    }
  }

  // ── 配置 / 生命周期 ────────────────────────────────────────
  function toNumber(value, fallback, min, max) {
    var n = Number(value);
    if (!isFinite(n)) n = fallback;
    return Math.max(min, Math.min(max, n));
  }

  function teardownElements() {
    dropAllElements();
    releaseAllFilters();
    highlightMaps.clear();
    appliedSig = '';
    updateStats();
  }

  function apply(cfg) {
    cfg = cfg || {};
    var dispersion = toNumber(cfg.dispersion, 0, 0, 1);
    var next = {
      enabled: cfg.enabled !== false,
      strength: toNumber(cfg.strength, 40, 0, 96),
      edge: toNumber(cfg.edge, 36, 0, 96),
      // 量化到 0.05，避免拖滑条时每帧重建整条 3 通道滤镜链
      dispersion: Math.round(dispersion * 20) / 20,
      depthEffect: cfg.depthEffect !== false,
      highlight: cfg.highlight !== false,
      highlightAngle: toNumber(cfg.highlightAngle, 45, 0, 360),
      // 量化到 0.05，拖滑条时不每帧重建高光贴图
      highlightFalloff: Math.round(toNumber(cfg.highlightFalloff, 1, 0.1, 8) * 20) / 20,
      ringWidth: toNumber(cfg.ringWidth, 1, 0.5, 4)
    };
    if (next.enabled && (next.strength < 1 || next.edge < 1)) {
      // Backdrop 的 lens() 在 refractionHeight/Amount <= 0 时直接返回，这里同样退化为关闭
      next.enabled = false;
    }
    var sig = JSON.stringify(next);
    var changed = sig !== appliedSig;
    CONFIG.enabled = next.enabled;
    CONFIG.strength = next.strength;
    CONFIG.edge = next.edge;
    CONFIG.dispersion = next.dispersion;
    CONFIG.depthEffect = next.depthEffect;
    CONFIG.highlight = next.highlight;
    CONFIG.highlightAngle = next.highlightAngle;
    CONFIG.highlightFalloff = next.highlightFalloff;
    CONFIG.ringWidth = next.ringWidth;
    appliedSig = sig;
    if (!CONFIG.enabled) {
      if (changed) teardownElements();
      updateStats();
      return;
    }
    installObservers();
    if (changed) {
      teardownElements();
      appliedSig = sig;
      CONFIG.enabled = next.enabled;
      scheduleScan(0);
      for (var i = 0; i < CONFIG.bootDelays.length; i++) {
        (function (delay) {
          setTimeout(function () {
            if (CONFIG.enabled && appliedSig === sig) scheduleScan(0);
          }, delay);
        })(CONFIG.bootDelays[i]);
      }
    }
    updateStats();
  }

  function teardown() {
    CONFIG.enabled = false;
    appliedSig = '';
    teardownElements();
    if (svg && svg.isConnected) {
      try {
        svg.remove();
      } catch (e) {}
    }
    svg = null;
    updateStats();
  }

  function supports() {
    var ok = true;
    try {
      ok =
        (window.CSS && CSS.supports && CSS.supports('backdrop-filter', 'url(#x)')) ||
        (window.CSS && CSS.supports && CSS.supports('-webkit-backdrop-filter', 'url(#x)'));
    } catch (e) {
      ok = false;
    }
    stats.supported = !!ok;
    if (!ok) {
      console.warn('[liuli-glass] 当前 Chromium 不支持 backdrop-filter: url(#filter)，液态玻璃已跳过');
    }
    return !!ok;
  }

  var api = {
    apply: function (cfg) {
      if (!supports()) {
        teardown();
        return false;
      }
      apply(cfg);
      return CONFIG.enabled;
    },
    refresh: function () {
      scheduleScan(0);
    },
    teardown: teardown,
    stats: function () {
      return window.__liuliGlassStats || null;
    },
    // 给外部（选中会话的玻璃药丸等）按固定几何取一张高光环带贴图；用完要 release()
    highlightFor: function (w, h, radii) {
      if (!supports()) return null;
      var map = obtainHighlightMap(w, h, radii || [0, 0, 0, 0]);
      return {
        key: map.key,
        url: map.url,
        release: function () {
          releaseHighlightMap(map.key);
        }
      };
    },
    version: '1.2.0'
  };

  window.LiuliGlass = api;
  updateStats();
})();
