/* 琉璃 · 折叠置顶行底板的墨色
 * ------------------------------------------------------------------
 * renderer/pin-row-glass.js 只管认行、加底板；这里只管「字和箭头该用深色还是浅色」。
 * 两个落笔点分别取样：
 *   · 壁纸在该点的真实像素（#app::before / #app 的 background-image，或宿主壁纸）；
 *   · 该点上方、行以外各层的底色（会话面板的亚克力就在这一层里）；
 *   · 最后压上底板自己的填充 —— 这才是文字真正落笔的颜色。
 * 深/浅两档前景色（和聊天菜单同一对）按「所有采样点里最差的那个对比度」比较，
 * 取更优的一档；两档都低于 4.5 也照样写更优的那一档，并把数值报出去，
 * 不做无法兑现的保证。
 *
 * 这里是估算：色散、噪声、折射、外部合成层以及命中测试拿不到的平台层都不在
 * 计算里。所以它只负责「选哪一档」，最终对比度以渲染像素为准（离线对照脚本）。
 */
(() => {
  'use strict';
  const INK_DARK = [27, 32, 39];
  const INK_LIGHT = [243, 246, 250];
  const MIN_CONTRAST = 4.5;
  // 选密度时留一点余量：真实渲染还有噪声、色彩滤镜和抗锯齿，估算值贴着 4.5 不够稳。
  const TARGET_CONTRAST = 4.6;
  const MAX_FILL = 0.5;
  const FILL_STEPS = [1, 1.3, 1.7, 2.1, 2.6, 3.2, 3.8];
  const ANCHORS = [0.25, 0.75];

  function rgba(value) {
    if (!/^rgba?\(/.test(value || '')) return null;
    const parts = String(value).match(/[\d.]+/g)?.map(Number);
    return parts && parts.length >= 3 ? [parts[0], parts[1], parts[2], parts[3] ?? 1] : null;
  }

  function luminance(rgb) {
    const lin = channel => {
      const c = channel / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  }

  function ratio(fg, bg) {
    if (!fg || !bg) return 0;
    const a = luminance(fg);
    const b = luminance(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  const images = new Map();

  function paintRect(node, css) {
    const box = node.getBoundingClientRect();
    const size = String(css.backgroundSize || '').trim();
    const position = String(css.backgroundPosition || '').trim() || 'center';
    return { node, box, size, position };
  }

  function urlOf(value) {
    const match = /url\((['"]?)(.*?)\1\)/.exec(value || '');
    return match ? match[2] : '';
  }

  function layerOf(node) {
    if (!node || node.nodeType !== 1) return null;
    const before = getComputedStyle(node, '::before');
    if (urlOf(before.backgroundImage)) return { node, css: before };
    const own = getComputedStyle(node);
    if (urlOf(own.backgroundImage)) return { node, css: own };
    return null;
  }

  function imageFor(url) {
    let entry = images.get(url);
    if (entry) return entry;
    entry = { ready: false, error: false, image: null, canvas: null };
    images.set(url, entry);
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      entry.ready = true;
    };
    image.onerror = () => {
      entry.error = true;
    };
    image.src = url;
    entry.image = image;
    return entry;
  }

  function sourceImage() {
    const candidates = [document.getElementById('app'), document.body, document.documentElement];
    for (const node of candidates) {
      const layer = layerOf(node);
      if (!layer) continue;
      const url = urlOf(layer.css.backgroundImage);
      const entry = imageFor(url);
      if (!entry.error) return { entry, ...paintRect(layer.node, layer.css) };
    }
    const host = window.LiuliHost?.wallpaper;
    if (typeof host === 'string' && host) {
      const entry = imageFor(host);
      if (!entry.error) {
        return { node: null, entry, box: { left: 0, top: 0, width: innerWidth, height: innerHeight },
          size: 'cover', position: 'center' };
      }
    }
    return null;
  }

  /* background-size / background-position 到像素的映射：够用就好 —— 覆盖主题写出的
   * cover / px 两类，百分比按元素比例换算，关键字按居中处理。 */
  function sourcePixel(source, x, y) {
    const { entry, box } = source;
    if (!entry?.ready || !box.width || !box.height) return null;
    const natural = [entry.image.naturalWidth, entry.image.naturalHeight];
    if (!natural[0] || !natural[1]) return null;
    const size = source.size.split(/\s+/)[0];
    let scale;
    if (size === 'cover') scale = Math.max(box.width / natural[0], box.height / natural[1]);
    else if (size === 'contain') scale = Math.min(box.width / natural[0], box.height / natural[1]);
    else {
      const px = parseFloat(size);
      scale = Number.isFinite(px) && px > 0 ? px / natural[0] : 1;
    }
    const paint = [natural[0] * scale, natural[1] * scale];
    const offset = [0, 0];
    for (const [axis, token] of source.position.split(/\s+/).slice(0, 2).entries()) {
      if (/%$/.test(token)) offset[axis] = ((paint[axis] - box[axis ? 'height' : 'width']) * parseFloat(token)) / 100;
      else if (/px$/.test(token)) offset[axis] = parseFloat(token);
      else offset[axis] = (paint[axis] - box[axis ? 'height' : 'width']) / 2;
    }
    const local = [(x - box.left) - offset[0], (y - box.top) - offset[1]];
    const uv = [local[0] / paint[0], local[1] / paint[1]];
    if (uv.some(v => v < 0 || v >= 1)) return null;
    if (!entry.canvas) {
      const factor = Math.min(1, 192 / Math.max(natural[0], natural[1]));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(natural[0] * factor));
      canvas.height = Math.max(1, Math.round(natural[1] * factor));
      try {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(entry.image, 0, 0, canvas.width, canvas.height);
        entry.pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        entry.canvas = canvas;
      } catch (e) {
        entry.error = true;
        return null;
      }
    }
    const px = entry.pixels;
    if (!px) return null;
    const index = 4 * (Math.floor(uv[1] * entry.canvas.height) * entry.canvas.width + Math.floor(uv[0] * entry.canvas.width));
    return [px[index], px[index + 1], px[index + 2], px[index + 3] / 255];
  }

  function backdropAt(row, x, y, source, layers) {
    // 壁纸还没解码完时不给答案：这时合成只能拿到 #app 的底色，深色主题会选错字色。
    if (source && !source.entry.ready) return null;
    const stack = document.elementsFromPoint(x, y) || [];
    const start = stack.findIndex(node => row.contains(node));
    if (start === -1) return null;
    let rgb = [0, 0, 0];
    let remaining = 1;
    let sampled = false;
    const composite = paint => {
      if (!paint || paint[3] <= 0) return;
      rgb = rgb.map((c, i) => c + paint[i] * paint[3] * remaining);
      remaining *= 1 - paint[3];
      sampled = true;
    };
    // 壁纸画在 #app::before 上，命中测试拿不到伪元素；而 #app 自己的底色在暗色
    // 主题里是纯黑（亮色是纯白），先合成它就会把壁纸整层盖掉（实测底板被算成
    // rgb(4,5,7)，于是深色主题在亮壁纸上选了浅色字）。所以走到壁纸宿主时，
    // 用该点的壁纸像素代替它的底色，继续往下合成。
    let wallpaperUsed = false;
    for (let i = start + 1; i < stack.length && remaining > 0.004; i++) {
      const node = stack[i];
      if (row.contains(node)) continue;
      if (source && node === source.node) {
        const pixel = sourcePixel(source, x, y);
        if (pixel) {
          composite(pixel);
          wallpaperUsed = true;
        } else {
          composite(rgba(getComputedStyle(node).backgroundColor));
        }
        continue;
      }
      let paint = layers.get(node);
      if (paint === undefined) {
        paint = rgba(getComputedStyle(node).backgroundColor);
        layers.set(node, paint);
      }
      composite(paint);
    }
    if (!wallpaperUsed && remaining > 0.004 && source) {
      const pixel = sourcePixel(source, x, y);
      if (pixel) composite(pixel);
    }
    return sampled ? rgb.map(v => Math.max(0, Math.min(255, v))) : null;
  }

  function pick(painted) {
    if (!painted.length) return null;
    const dark = Math.min(...painted.map(bg => ratio(INK_DARK, bg)));
    const light = Math.min(...painted.map(bg => ratio(INK_LIGHT, bg)));
    const ink = dark >= light ? INK_DARK : INK_LIGHT;
    return {
      ink: ink.join(', '),
      contrast: Number(Math.max(dark, light).toFixed(2)),
      painted: painted.map(rgb => rgb.map(Math.round))
    };
  }

  function anchorsOf(node) {
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return [];
    return ANCHORS.map(t => [box.left + box.width * t, box.top + box.height / 2]);
  }

  function sync(fallback) {
    const out = [];
    const rows = document.querySelectorAll('.recent-contact [data-liuli-fold-row="1"]');
    if (!rows.length) return out;
    const source = sourceImage();
    const layers = new WeakMap();
    const body = getComputedStyle(document.body);
    const acrylic = rgba('rgb(' + (body.getPropertyValue('--ll-acrylic') || '').trim() + ')') ||
      [220, 226, 234];
    const baseFill = parseFloat(body.getPropertyValue('--ll-glass-fill')) || 0.143;
    for (const row of rows) {
      const surface = row.querySelector(':scope > .liuli-fold-row-surface');
      const label = row.querySelector('[data-liuli-fold-label="1"]');
      const arrow = row.querySelector('.liuli-fold-row__arrow');
      if (!surface || !label) continue;
      // 先把「底板背后」量出来，密度再按对比度往上走：面板填充起步，最多到
      // MAX_FILL。底板上限只是不让它变成实心色块，颜色仍是面板那一组亚克力。
      const backdrops = node => anchorsOf(node)
        .map(([x, y]) => backdropAt(row, x, y, source, layers))
        .filter(Boolean);
      const textBackdrops = backdrops(label);
      const arrowBackdrops = arrow ? backdrops(arrow) : [];
      if (!textBackdrops.length) {
        row.style.removeProperty('--ll-fold-ink-rgb');
        row.style.removeProperty('--ll-fold-arrow-ink-rgb');
        out.push({ skipped: 'no-backdrop' });
        continue;
      }
      let chosen = null;
      for (const step of FILL_STEPS) {
        const fill = Math.min(MAX_FILL, baseFill * step);
        const plateOf = list => list.map(backdrop =>
          backdrop.map((v, i) => acrylic[i] * fill + v * (1 - fill)));
        const text = pick(plateOf(textBackdrops));
        const icon = arrowBackdrops.length ? pick(plateOf(arrowBackdrops)) : null;
        const worst = Math.min(
          text ? text.contrast : 0,
          icon ? icon.contrast : Number.POSITIVE_INFINITY
        );
        chosen = { fill, text, icon, worst };
        if (worst >= TARGET_CONTRAST) break;
      }
      const { fill, text, icon } = chosen;
      row.style.setProperty('--ll-fold-fill', fill.toFixed(3));
      const plate = acrylic.map(v => Math.round(v));
      if (text) row.style.setProperty('--ll-fold-ink-rgb', text.ink);
      else row.style.removeProperty('--ll-fold-ink-rgb');
      if (icon) row.style.setProperty('--ll-fold-arrow-ink-rgb', icon.ink);
      else row.style.removeProperty('--ll-fold-arrow-ink-rgb');
      out.push({
        backdrops: textBackdrops.map(rgb => rgb.map(Math.round)),
        arrowBackdrops: arrowBackdrops.map(rgb => rgb.map(Math.round)),
        text: text && { ink: text.ink, contrast: text.contrast, painted: text.painted },
        arrow: icon && { ink: icon.ink, contrast: icon.contrast, painted: icon.painted },
        fill,
        baseFill,
        plate,
        ok: !!(text && text.contrast >= MIN_CONTRAST && (!icon || icon.contrast >= MIN_CONTRAST))
      });
    }
    return out;
  }

  // 离线对照/排查用：暴露内部采样，生产代码不调用。
  const api = {
    sync, ratio, luminance, rgba, pick, INK_DARK, INK_LIGHT, MIN_CONTRAST,
    debug: { sourceImage, sourcePixel, backdropAt }
  };
  if (typeof window !== 'undefined') {
    window.LiuliFoldRowInk = api;
    if (typeof module === 'object' && module.exports) module.exports = api;
    return;
  }
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
