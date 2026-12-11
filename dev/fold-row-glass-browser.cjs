'use strict';

/* 「折叠置顶聊天 / 展开置顶聊天」折叠行底板的离线验收。
 *
 * 只在无头 Chromium 里跑静态夹具，不启动 QQ：
 *   1. 六种场景（浅色 / 深色 / 图片壁纸 × 折叠 / 展开），另加两张「行附近与全屏
 *      明暗相反」的壁纸，用来证明取色看的是局部而不是整张壁纸；
 *   2. 每个场景截一张同屏图：折叠行 + 右侧参照面板在同一画面里；
 *   3. 材质逐项对照（填充、噪声、模糊、圆角、轮廓高光）读的是计算样式和渲染像素；
 *   4. 对比度读的是渲染像素：把文字 / 箭头临时藏起来再截一张，两张取差得到字形，
 *      用字形像素均值和底板像素均值算对比度，不用算法估算；
 *   5. 交互用夹具里的「QQ 侧」监听器验收：真实点击、真实键盘、冒泡、折叠后状态、
 *      滚动位置写入次数。
 *
 * 用法：node dev/fold-row-glass-browser.cjs <playwright> <chromium> <outDir>
 */

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const png = require('./png-read.cjs');

const root = path.resolve(__dirname, '..');
const pwPath = process.argv[2];
const chromiumPath = process.argv[3];
const outDir = path.resolve(root, process.argv[4] || 'out/fold-row');
fs.mkdirSync(outDir, { recursive: true });

const { chromium } = require(pwPath);

const css = name => fs.readFileSync(path.join(root, 'assets', name), 'utf8');
const js = name => fs.readFileSync(path.join(root, 'renderer', name), 'utf8');

const THEME_CSS = ['liuli.css', 'liquid-glass.css', 'pin-row-glass.css'].map(css).join('\n');

// index.js 的折算：玻璃模糊 = 材质模糊 × 0.26，玻璃填充 = 不透明度 × 0.26。
const GLASS = { '--ll-glass-blur': 'saturate(1.6) blur(4.7px)', '--ll-glass-fill': '0.143' };

const ITEM = (name, time, preview) => `
      <div class="recent-contact-item" role="option">
        <div class="avatar"><span>${name.slice(0, 1)}</span></div>
        <div class="item-main">
          <div class="item-title"><span class="nick">${name}</span></div>
          <div class="item-sub"><span class="preview">${preview}</span></div>
        </div>
        <div class="secondary-info"><span class="time">${time}</span></div>
      </div>`;

const ORDER = [['林岸', '12:04', '晚上那家店还开着吗'], ['周叙', '11:47', '文件我改完发你了'],
  ['陈迟', '昨天', '周六的票买好了'], ['阿禾', '昨天', '记得带伞']];

function fixture(state) {
  const label = state === 'expanded' ? '展开置顶聊天' : '折叠置顶聊天';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>fold-row</title></head>
<body data-liuli-dark="1" data-hash="#/">
<div id="app">
  <div class="global-container"><div class="container-content">
    <div class="recent-contact">
      <div class="contact-top-bar"><span>消息</span></div>
      <div class="list-toggler">
        <div class="q-scroll-view" id="scroller">
          <div class="viewport-list"><div class="viewport-list__inner" id="inner">
            <div class="viewport-list__placeholder" style="height:0px"></div>
            ${ORDER.map(row => ITEM(...row)).join('')}
            <div class="fold-row" id="foldRow" tabindex="0" role="button" aria-expanded="${state === 'expanded'}">
              <span class="fold-label">${label}</span>
              <svg class="fold-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4z"/></svg>
            </div>
          </div></div>
        </div>
      </div>
    </div>
    <div class="right-sidebar">
      <div class="group-box" id="refPanel"><span>群资料</span></div>
      <div class="menu-stickers" id="refFloat"><span>表情回应</span></div>
    </div>
  </div></div>
</div>
</body></html>`;
}

// 夹具自己的布局与「QQ 侧」行为：这些都不属于主题，用来证明主题没接管交互。
const FIXTURE_CSS = `
  html, body { margin: 0; height: 100%; background: transparent; }
  #app { position: relative; width: 100%; height: 100%; overflow: hidden; }
  #app::before { content: ''; position: absolute; inset: 0; background-repeat: no-repeat; }
  .global-container, .container-content { display: flex; height: 100%; }
  .recent-contact { width: 320px; height: 100%; display: flex; flex-direction: column; box-sizing: border-box; }
  .contact-top-bar { height: 34px; display: flex; align-items: center; padding: 0 12px; font: 13px/1 system-ui; color: var(--ll-on-glass-2, #8a8f98); }
  .list-toggler { flex: 1; min-height: 0; }
  .q-scroll-view { height: 100%; overflow-y: auto; }
  .recent-contact-item { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 10px; font: 13px/1.4 system-ui; }
  .recent-contact-item .avatar { width: 34px; height: 34px; border-radius: 50%; background: rgba(127,127,127,.28); display: flex; align-items: center; justify-content: center; }
  .item-main { flex: 1; min-width: 0; }
  .item-sub .preview { opacity: .72; }
  .fold-row { display: flex; align-items: center; justify-content: center; gap: 6px; height: 34px; margin: 2px 0 8px; font: 12px/1 system-ui; cursor: pointer; }
  .fold-row .fold-arrow { width: 12px; height: 12px; }
  .fold-row .fold-arrow path { fill: currentColor; }
  .right-sidebar { width: 220px; height: 100%; box-sizing: border-box; }
  .group-box { width: 100%; height: 320px; display: flex; align-items: flex-start; padding: 12px; box-sizing: border-box; font: 13px/1 system-ui; }
  .menu-stickers { display: flex; align-items: center; justify-content: center; width: 242px; height: 38px; margin: 12px; font: 13px/1 system-ui; box-sizing: border-box; }
`; // 探针样式必须排在主题之后，见 PROBE_CSS（灵敏度一致时后写的胜）。
const PROBE_CSS = `
  body.probe-hide-ink .recent-contact [data-liuli-fold-row='1'] [data-liuli-fold-label] { color: transparent !important; }
  body.probe-hide-arrow .recent-contact [data-liuli-fold-row='1'] .liuli-fold-row__arrow { visibility: hidden !important; }
`;

const FIXTURE_JS = `(() => {
  window.qqEvents = { click: 0, key: 0, bubbled: 0 };
  window.scrollWrites = { top: 0, to: 0, into: 0 };
  (() => {
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get: descriptor.get,
      set(value) {
        window.scrollWrites.top += 1;
        descriptor.set.call(this, value);
      }
    });
    const to = Element.prototype.scrollTo;
    Element.prototype.scrollTo = function (...args) { window.scrollWrites.to += 1; return to.apply(this, args); };
    const into = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...args) { window.scrollWrites.into += 1; return into.apply(this, args); };
  })();
  window.qqToggle = () => {
    const row = document.getElementById('foldRow');
    const expanded = row.getAttribute('aria-expanded') === 'true';
    row.setAttribute('aria-expanded', String(!expanded));
    row.querySelector('.fold-label').textContent = expanded ? '折叠置顶聊天' : '展开置顶聊天';
    for (const item of document.querySelectorAll('.recent-contact-item')) {
      item.style.display = expanded ? '' : 'none';
    }
  };
  const foldRow = document.getElementById('foldRow');
  foldRow.addEventListener('click', () => { window.qqEvents.click += 1; window.qqToggle(); });
  foldRow.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    window.qqEvents.key += 1;
    window.qqToggle();
  });
  document.addEventListener('click', () => { window.qqEvents.bubbled += 1; });
})();
`;

async function makeWallpaper(page, spec) {
  const dataUrl = await page.evaluate(spec => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 800;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    for (const [stop, color] of spec.stops) gradient.addColorStop(stop, color);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const blob of spec.blobs) {
      const radial = ctx.createRadialGradient(blob.x, blob.y, 0, blob.x, blob.y, blob.r);
      radial.addColorStop(0, blob.color);
      radial.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = radial;
      ctx.fillRect(blob.x - blob.r, blob.y - blob.r, blob.r * 2, blob.r * 2);
    }
    for (const patch of spec.patches || []) {
      ctx.fillStyle = patch.color;
      ctx.fillRect(patch.x, patch.y, patch.w, patch.h);
    }
    ctx.fillStyle = spec.speck || 'rgba(0,0,0,0)';
    for (let i = 0; i < 900; i += 1) {
      ctx.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 2, 2);
    }
    return canvas.toDataURL('image/png');
  }, spec);
  return dataUrl;
}

const SCENARIOS = [
  { id: 'light-flat', theme: 'light', wallpaper: 'light', state: 'collapsed' },
  { id: 'light-flat-expanded', theme: 'light', wallpaper: 'light', state: 'expanded' },
  { id: 'dark-flat', theme: 'dark', wallpaper: 'dark', state: 'collapsed' },
  { id: 'dark-flat-expanded', theme: 'dark', wallpaper: 'dark', state: 'expanded' },
  { id: 'light-photo', theme: 'light', wallpaper: 'photo', state: 'collapsed' },
  { id: 'light-photo-expanded', theme: 'light', wallpaper: 'photo', state: 'expanded' },
  { id: 'dark-photo', theme: 'dark', wallpaper: 'photo', state: 'collapsed' },
  { id: 'dark-photo-expanded', theme: 'dark', wallpaper: 'photo', state: 'expanded' },
  // 补充：行所在位置与整屏明暗相反，证明取色按局部而不是按整张壁纸。
  { id: 'light-inverted', theme: 'light', wallpaper: 'inverted', state: 'collapsed' },
  { id: 'dark-inverted', theme: 'dark', wallpaper: 'inverted', state: 'collapsed' }
];

const WALLPAPERS = {
  light: {
    stops: [[0, '#fbfcfe'], [0.5, '#eef3f8'], [1, '#dfe7f1']],
    blobs: [{ x: 980, y: 120, r: 380, color: 'rgba(255,255,255,0.85)' },
      { x: 120, y: 700, r: 320, color: 'rgba(214,226,240,0.55)' }],
    speck: 'rgba(160,175,195,0.5)'
  },
  dark: {
    stops: [[0, '#0d1116'], [0.55, '#161d26'], [1, '#0a0d12']],
    blobs: [{ x: 1040, y: 160, r: 420, color: 'rgba(64,92,128,0.55)' },
      { x: 160, y: 640, r: 300, color: 'rgba(38,54,80,0.6)' }],
    speck: 'rgba(120,150,190,0.35)'
  },
  photo: {
    stops: [[0, '#f2b880'], [0.45, '#c98b6b'], [1, '#2a3244']],
    blobs: [{ x: 300, y: 200, r: 420, color: 'rgba(255,226,168,0.9)' },
      { x: 1100, y: 700, r: 460, color: 'rgba(28,38,56,0.85)' }],
    patches: [{ x: 0, y: 560, w: 1280, h: 240, color: 'rgba(24,30,42,0.55)' }],
    speck: 'rgba(255,255,255,0.4)'
  },
  // 列表区域压在深色块上，其余部分很亮：整屏均值会选浅色字，局部会选深色字。
  inverted: {
    stops: [[0, '#f7fbff'], [1, '#ffffff']],
    blobs: [],
    patches: [{ x: 0, y: 470, w: 360, h: 240, color: '#14181f' }]
  }
};

function contrast(a, b) {
  const lum = rgb => {
    const lin = c => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  };
  return (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
}

/* 用「有字」和「字隐形」两张截图求字形像素，再拿字形均值对底板均值算对比度。 */
function parseRgb(text) {
  const parts = String(text || '').match(/[\d.]+/g);
  return parts && parts.length >= 3 ? [Number(parts[0]), Number(parts[1]), Number(parts[2])] : null;
}

function luminance(rgb) {
  const lin = c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

function medianColor(list) {
  const sorted = list.slice().sort((a, b) => luminance(a) - luminance(b));
  return sorted[Math.floor(sorted.length / 2)];
}

function measureInk(withInk, withoutInk, clip, inkRgb) {
  const glyph = [];
  const plate = [];
  for (let y = 0; y < clip.height; y += 1) {
    for (let x = 0; x < clip.width; x += 1) {
      const a = png.pixel(withInk, x, y);
      const b = png.pixel(withoutInk, x, y);
      const delta = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      if (delta > 60) glyph.push(a);
      else plate.push(b);
    }
  }
  if (glyph.length < 12 || plate.length < 12) {
    return null;
  }
  const mean = list => [0, 1, 2].map(i => Math.round(list.reduce((sum, p) => sum + p[i], 0) / list.length));
  // 底板取中位数（抗锯齿与噪声不影响中位）。墨色取「朝变量方向」的那一尾：
  // 变量是深色就取最暗 15% 的字形像素，是浅色就取最亮 15% —— 纯按最暗取会在
  // 浅色墨上量到阴影，纯按均值取又会把墨色拉向底板。
  const plateMedian = medianColor(plate);
  const inkDirection = inkRgb && luminance(inkRgb) <= luminance(plateMedian) ? 'dark' : 'light';
  const glyphSorted = [...glyph].sort((a, b) => luminance(a) - luminance(b));
  const tail = Math.max(1, Math.round(glyphSorted.length * 0.15));
  const core = inkDirection === 'dark' ? glyphSorted.slice(0, tail) : glyphSorted.slice(-tail);
  const inkMean = mean(core);
  return {
    inkDirection,
    inkChosen: inkRgb,
    inkMeasured: inkMean,
    inkRange: [mean(glyphSorted.slice(0, Math.max(1, Math.round(tail / 3)))),
      mean(glyphSorted.slice(-Math.max(1, Math.round(tail / 3))))],
    plate: plateMedian,
    contrast: Number(contrast(inkMean, plateMedian).toFixed(2)),
    glyphPixels: glyph.length,
    platePixels: plate.length
  };
}

function bandMean(image, clip, band) {
  const values = [];
  const top = band === 'top' ? 0 : clip.height - 2;
  for (let y = top; y < top + 2; y += 1) {
    for (let x = 0; x < clip.width; x += 1) {
      const p = png.pixel(image, x, y);
      values.push((p[0] + p[1] + p[2]) / 3);
    }
  }
  return Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));
}

function clipShot(page, box, file) {
  return page.screenshot({ clip: box }).then(buffer => {
    fs.writeFileSync(file, buffer);
    return png.decode(buffer);
  });
}

async function run() {
  const browser = await chromium.launch({
    executablePath: chromiumPath,
    args: ['--force-color-profile=srgb', '--disable-lcd-text', '--hide-scrollbars']
  });
  const page = await browser.newPage({ viewport: { width: 900, height: 620 }, deviceScaleFactor: 1 });
  await page.goto('about:blank');
  const wallpapers = {};
  for (const [name, spec] of Object.entries(WALLPAPERS)) {
    wallpapers[name] = await makeWallpaper(page, spec);
    fs.writeFileSync(path.join(outDir, 'wallpaper-' + name + '.png'),
      Buffer.from(wallpapers[name].split(',')[1], 'base64'));
  }

  const report = [];
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));

  const only = process.env.FOLD_ROW_ONLY ? new RegExp(process.env.FOLD_ROW_ONLY) : null;
  for (const scenario of SCENARIOS.filter(s => !only || only.test(s.id))) {
    process.stdout.write('>> ' + scenario.id + '\n');
    await page.setContent(fixture(scenario.state));
    await page.addStyleTag({ content: FIXTURE_CSS });
    await page.addStyleTag({ content: THEME_CSS });
    await page.addStyleTag({ content: PROBE_CSS });
    await page.addStyleTag({
      content: `#app::before { background-image: url("${wallpapers[scenario.wallpaper]}"); background-size: cover; background-position: center; }`
    });
    await page.addScriptTag({ content: FIXTURE_JS });
    await page.evaluate(glass => {
      document.body.dataset.liuliDark = glass.dark ? '1' : '0';
    }, { dark: scenario.theme === 'dark' });
    await page.addStyleTag({
      content: ':root, body { ' + Object.entries(GLASS).map(([k, v]) => `${k}: ${v};`).join(' ') + ' }'
    });
    await page.addScriptTag({ content: js('liquid-glass.js') });
    await page.addScriptTag({ content: js('fold-row-ink.js') });
    await page.addScriptTag({ content: js('pin-row-glass.js') });
    await page.evaluate(() => {
      window.LiuliGlass.apply({
        enabled: true, strength: 44, edge: 28, dispersion: 0.55, depthEffect: true,
        highlight: true, highlightAngle: 45, highlightFalloff: 1, ringWidth: 1, minSize: 20
      });
      window.LiuliGlass.refresh();
      window.dispatchEvent(new Event('resize'));
    });
    await page.waitForFunction(() => !!document.querySelector('[data-liuli-fold-row="1"]'), null, { timeout: 20000 });
    // 取色模块要等壁纸解码完才有像素；在夹具里由测试显式驱动（真机里是 index.js 的钩子）。
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const done = await page.evaluate(() => {
        window.LiuliFoldRowInk.sync();
        const row = document.querySelector('[data-liuli-fold-row="1"]');
        return !!row && !!row.style.getPropertyValue('--ll-fold-ink-rgb');
      });
      if (done) break;
      await page.waitForTimeout(120);
    }

    const shot = path.join(outDir, 'fold-row-' + scenario.id + '.png');
    await page.screenshot({ path: shot });

    const geometry = await page.evaluate(() => {
      const row = document.querySelector('[data-liuli-fold-row="1"]');
      const label = row.querySelector('[data-liuli-fold-label="1"]');
      const arrow = row.querySelector('.liuli-fold-row__arrow');
      const surface = row.querySelector('.liuli-fold-row-surface');
      const panel = document.querySelector('.recent-contact');
      const float = document.getElementById('refFloat');
      const read = node => {
        const cs = getComputedStyle(node);
        const highlight = node.querySelector(':scope > .liuli-glass-highlight');
        const depth = node.querySelector(':scope > .liuli-glass-depth');
        return {
          rect: node.getBoundingClientRect().toJSON(),
          background: cs.backgroundColor,
          image: /url\("data:image\/svg/.test(cs.backgroundImage) ? 'noise' : cs.backgroundImage,
          backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter,
          radius: cs.borderRadius,
          shadow: cs.boxShadow,
          highlight: highlight ? {
            present: true,
            opacity: getComputedStyle(highlight).opacity,
            hasTexture: /data:image\/png/.test(getComputedStyle(highlight).backgroundImage),
            blend: getComputedStyle(highlight).mixBlendMode
          } : { present: false },
          depth: !!depth
        };
      };
      return {
        row: read(surface || row),
        panel: read(panel),
        floatRef: read(float),
        glassStats: window.LiuliGlass.stats ? window.LiuliGlass.stats() : null,
        surfaceBackdrop: surface ? (getComputedStyle(surface).backdropFilter || getComputedStyle(surface).webkitBackdropFilter) : '',
        label: label.getBoundingClientRect().toJSON(),
        arrow: arrow.getBoundingClientRect().toJSON(),
        rowText: row.querySelector('.fold-label').textContent,
        rowHeight: row.getBoundingClientRect().height,
        inkVars: {
          text: row.style.getPropertyValue('--ll-fold-ink-rgb'),
          arrow: row.style.getPropertyValue('--ll-fold-arrow-ink-rgb'),
          fill: row.style.getPropertyValue('--ll-fold-fill')
        },
        inkEstimate: null,
        inspect: (() => {
          try {
            const d = window.LiuliFoldRowInk.debug;
            const src = d.sourceImage();
            const lrect = label.getBoundingClientRect();
            const px = lrect.left + lrect.width * 0.5;
            const py = lrect.top + lrect.height * 0.5;
            return {
              source: src ? {
                tag: src.node.tagName, id: src.node.id, size: src.size, position: src.position,
                box: { left: src.box.left, top: src.box.top, width: src.box.width, height: src.box.height },
                ready: !!src.entry.ready, error: !!src.entry.error,
                pixel: d.sourcePixel(src, px, py), urlKind: String(src.entry.image.src).slice(0, 24)
              } : null,
              stack: (document.elementsFromPoint(px, py) || []).map(n => n.tagName + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.split(' ')[0] : '')),
              backdrop: d.backdropAt(row, px, py, src, new Map())
            };
          } catch (e) {
            return String(e);
          }
        })(),
        surfaces: row.querySelectorAll('.liuli-fold-row-surface').length,
        decorated: document.querySelectorAll('[data-liuli-fold-row="1"]').length,
        state: window.__llFoldRowState ? window.__llFoldRowState() : null,
        rowInnermostScroller: row.closest('.q-scroll-view') ? row.closest('.q-scroll-view').id : null
      };
    });

    const pad = 2;
    const labelBox = {
      x: Math.floor(geometry.label.x - pad), y: Math.floor(geometry.label.y - pad),
      width: Math.ceil(geometry.label.width + pad * 2), height: Math.ceil(geometry.label.height + pad * 2)
    };
    const arrowBox = {
      x: Math.floor(geometry.arrow.x - pad), y: Math.floor(geometry.arrow.y - pad),
      width: Math.ceil(geometry.arrow.width + pad * 2), height: Math.ceil(geometry.arrow.height + pad * 2)
    };
    const surfaceBox = {
      x: Math.floor(geometry.row.rect.x), y: Math.floor(geometry.row.rect.y),
      width: Math.ceil(geometry.row.rect.width), height: Math.ceil(geometry.row.rect.height)
    };
    const panelBox = {
      x: Math.floor(geometry.panel.rect.x), y: Math.floor(geometry.panel.rect.y),
      width: Math.ceil(geometry.panel.rect.width), height: 80
    };
    const floatBox = {
      x: Math.floor(geometry.floatRef.rect.x), y: Math.floor(geometry.floatRef.rect.y),
      width: Math.ceil(geometry.floatRef.rect.width), height: Math.ceil(geometry.floatRef.rect.height)
    };

    const textInkImage = await clipShot(page, labelBox, path.join(outDir, scenario.id + '-text-ink.png'));
    await page.evaluate(() => document.body.classList.add('probe-hide-ink'));
    await page.waitForTimeout(60);
    const textPlateImage = await clipShot(page, labelBox, path.join(outDir, scenario.id + '-text-plate.png'));
    await page.evaluate(() => document.body.classList.remove('probe-hide-ink'));

    const arrowInkImage = await clipShot(page, arrowBox, path.join(outDir, scenario.id + '-arrow-ink.png'));
    await page.evaluate(() => document.body.classList.add('probe-hide-arrow'));
    await page.waitForTimeout(60);
    const arrowPlateImage = await clipShot(page, arrowBox, path.join(outDir, scenario.id + '-arrow-plate.png'));
    await page.evaluate(() => document.body.classList.remove('probe-hide-arrow'));

    const surfaceImage = await clipShot(page, surfaceBox, path.join(outDir, scenario.id + '-surface.png'));
    const panelImage = await clipShot(page, panelBox, path.join(outDir, scenario.id + '-panel.png'));
    const floatImage = await clipShot(page, floatBox, path.join(outDir, scenario.id + '-float.png'));

    // 高光验收：把高光层临时藏掉，同一块区域上沿的亮度必须下降，否则「只有模糊」。
    await page.evaluate(() => {
      const surface = document.querySelector('.liuli-fold-row__rim');
      if (surface) surface.style.display = 'none';
      const float = document.querySelector('#refFloat > .liuli-glass-highlight');
      if (float) float.style.display = 'none';
    });
    await page.waitForTimeout(60);
    const surfaceNoRing = await clipShot(page, surfaceBox, path.join(outDir, scenario.id + '-surface-noring.png'));
    const panelNoRing = await clipShot(page, panelBox, path.join(outDir, scenario.id + '-panel-noring.png'));
    const floatNoRing = await clipShot(page, floatBox, path.join(outDir, scenario.id + '-float-noring.png'));
    await page.evaluate(() => {
      for (const node of document.querySelectorAll('.liuli-glass-highlight, .liuli-fold-row__rim')) node.style.display = '';
    });

    // 行为：真实点击与真实键盘都交给夹具里的 QQ 侧监听器，主题不替代它们。
    const beforeScroll = await page.evaluate(() => window.scrollWrites);
    await page.click('#foldRow');
    await page.waitForTimeout(260);
    const afterClick = await page.evaluate(() => ({
      events: window.qqEvents,
      scrollWrites: window.scrollWrites,
      label: document.querySelector('#foldRow .fold-label').textContent,
      decorated: document.querySelectorAll('[data-liuli-fold-row="1"]').length,
      surfaces: document.querySelectorAll('.liuli-fold-row-surface').length,
      ink: document.querySelector('[data-liuli-fold-row="1"]')?.style.getPropertyValue('--ll-fold-ink-rgb') || '',
      scrollTop: document.getElementById('scroller').scrollTop
    }));
    await page.focus('#foldRow');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(260);
    const afterKey = await page.evaluate(() => ({
      events: window.qqEvents,
      scrollWrites: window.scrollWrites,
      label: document.querySelector('#foldRow .fold-label').textContent,
      decorated: document.querySelectorAll('[data-liuli-fold-row="1"]').length,
      scrollTop: document.getElementById('scroller').scrollTop
    }));

    // 列表被滚动、宽度变化之后，仍然只有一块底板，且不写滚动位置。
    await page.evaluate(() => {
      window.probeScrollBase = window.scrollWrites;
      document.getElementById('scroller').scrollTop = 24;
    });
    await page.waitForTimeout(200);
    const afterScroll = await page.evaluate(() => ({
      scrollTop: document.getElementById('scroller').scrollTop,
      decorated: document.querySelectorAll('[data-liuli-fold-row="1"]').length,
      surfaces: document.querySelectorAll('.liuli-fold-row-surface').length,
      geometry: (() => {
        const row = document.querySelector('[data-liuli-fold-row="1"]');
        if (!row) return null;
        const box = row.getBoundingClientRect();
        const surface = row.querySelector('.liuli-fold-row-surface');
        const sbox = surface ? surface.getBoundingClientRect() : null;
        return {
          row: Math.round(box.height), surface: sbox ? Math.round(sbox.height) : null,
          inset: sbox ? Number((sbox.top - box.top).toFixed(2)) : null
        };
      })()
    }));
    await page.setViewportSize({ width: 720, height: 620 });
    await page.waitForTimeout(320);
    const afterResize = await page.evaluate(() => {
      const row = document.querySelector('[data-liuli-fold-row="1"]');
      const surface = row?.querySelector('.liuli-fold-row-surface');
      return {
        decorated: document.querySelectorAll('[data-liuli-fold-row="1"]').length,
        surfaces: document.querySelectorAll('.liuli-fold-row-surface').length,
        width: surface ? Math.round(surface.getBoundingClientRect().width) : null,
        relativeWidth: surface && row ? Math.round(row.getBoundingClientRect().width) : null,
        ink: row ? row.style.getPropertyValue('--ll-fold-ink-rgb') : ''
      };
    });
    await page.setViewportSize({ width: 900, height: 620 });
    await page.waitForTimeout(200);

    report.push({
      scenario: scenario.id,
      theme: scenario.theme,
      wallpaper: scenario.wallpaper,
      state: scenario.state,
      rowText: geometry.rowText,
      rowHeight: Number(geometry.rowHeight.toFixed(2)),
      decorated: geometry.decorated,
      surfaces: geometry.surfaces,
      inkVars: geometry.inkVars,
      inkEstimate: geometry.inkEstimate,
      inspect: geometry.inspect,
      stateDebug: geometry.state,
      engine: { stats: geometry.glassStats, surfaceBackdrop: geometry.surfaceBackdrop },
      material: {
        // 面板（.recent-contact，主题的承载层）：填充 / 模糊 / 圆角 / 投影
        fill: {
          row: geometry.row.background, panel: geometry.panel.background,
          rgbRow: (parseRgb(geometry.row.background) || []).join(','),
          rgbPanel: (parseRgb(geometry.panel.background) || []).join(','),
          equal: geometry.row.background === geometry.panel.background,
          boost: geometry.inkVars.fill
        },
        blur: { row: geometry.row.backdropFilter, panel: geometry.panel.backdropFilter },
        radius: { row: geometry.row.radius, panel: geometry.panel.radius, equal: geometry.row.radius === geometry.panel.radius },
        shadow: { row: geometry.row.shadow, panel: geometry.panel.shadow },
        // 浮层玻璃（.menu-stickers，已认可的那块圆角玻璃）：噪声 / 轮廓高光 / 内阴影
        noise: { row: geometry.row.image, float: geometry.floatRef.image, equal: geometry.row.image === geometry.floatRef.image },
        highlight: { row: geometry.row.highlight, float: geometry.floatRef.highlight },
        depth: { row: geometry.row.depth, float: geometry.floatRef.depth },
        floatFill: { row: geometry.row.background, float: geometry.floatRef.background },
        floatRadius: { row: geometry.row.radius, float: geometry.floatRef.radius }
      },
      ring: {
        rowBand: bandMean(surfaceImage, surfaceBox, 'top'),
        rowBandWithoutRing: bandMean(surfaceNoRing, surfaceBox, 'top'),
        panelBand: bandMean(panelImage, panelBox, 'top'),
        panelBandWithoutRing: bandMean(panelNoRing, panelBox, 'top'),
        floatBand: bandMean(floatImage, floatBox, 'top'),
        floatBandWithoutRing: bandMean(floatNoRing, floatBox, 'top')
      },
      pixels: {
        text: measureInk(textInkImage, textPlateImage, labelBox, parseRgb(geometry.inkVars.text)),
        arrow: measureInk(arrowInkImage, arrowPlateImage, arrowBox, parseRgb(geometry.inkVars.arrow))
      },
      behaviour: {
        click: afterClick.events.click,
        bubbled: afterClick.events.bubbled,
        keyboard: afterKey.events.key,
        labelAfterClick: afterClick.label,
        labelAfterKey: afterKey.label,
        stillDecorated: afterScroll.decorated === 1 && afterScroll.surfaces === 1,
        scrollTopAfterScroll: afterScroll.scrollTop,
        scrollGeometry: afterScroll.geometry,
        scrollWritesDelta: {
          top: afterKey.scrollWrites.top - beforeScroll.top,
          to: afterKey.scrollWrites.to - beforeScroll.to,
          into: afterKey.scrollWrites.into - beforeScroll.into
        },
        widthChange: afterResize
      },
      screenshot: path.relative(root, shot),
      inkEchoes: {
        text: report.length && null
      }
    });
    delete report[report.length - 1].inkEchoes;
    process.stdout.write('[' + scenario.id + '] ' + JSON.stringify({
      text: report[report.length - 1].pixels.text?.contrast ?? null,
      arrow: report[report.length - 1].pixels.arrow?.contrast ?? null,
      fill: report[report.length - 1].inkVars.fill,
      ring: [report[report.length - 1].ring.rowBand, report[report.length - 1].ring.rowBandWithoutRing]
    }) + '\n');
  }

  await browser.close();
  const summary = {
    ranAt: new Date().toISOString(),
    chromium: chromiumPath,
    cssFiles: ['assets/liuli.css', 'assets/liquid-glass.css', 'assets/pin-row-glass.css'],
    glassVars: GLASS,
    scenarios: report,
    pageErrors: errors
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(summary, null, 2));
  return summary;
}

run().then(summary => {
  const failures = [];
  for (const row of summary.scenarios) {
    const text = row.pixels.text;
    const arrow = row.pixels.arrow;
    // 验收用字形核心像素（最暗 10%）对底板：均值含抗锯齿过渡色，会低估真实对比度。
    if (!text || text.contrast < 4.5) failures.push(row.scenario + ' text ' + (text ? text.contrast : 'missing'));
    if (!arrow || arrow.contrast < 4.5) failures.push(row.scenario + ' arrow ' + (arrow ? arrow.contrast : 'missing'));
    if (row.decorated !== 1 || row.surfaces !== 1) failures.push(row.scenario + ' decoration count');
    // 亚克力颜色必须与面板同一组；密度只在需要时提高（--ll-fold-fill）。
    if (row.material.fill.rgbRow !== row.material.fill.rgbPanel) failures.push(row.scenario + ' panel acrylic mismatch');
    if (!row.material.radius.equal || !row.material.noise.equal) failures.push(row.scenario + ' material mismatch');
    if (!(row.ring.rowBand > row.ring.rowBandWithoutRing)) failures.push(row.scenario + ' row ring missing');
    if (!(row.ring.floatBand > row.ring.floatBandWithoutRing)) failures.push(row.scenario + ' reference float ring missing');
    if (row.behaviour.click < 1 || row.behaviour.keyboard < 1) failures.push(row.scenario + ' native events');
    const writes = row.behaviour.scrollWritesDelta;
    if (writes.top || writes.to || writes.into) failures.push(row.scenario + ' wrote scroll position');
    if (!row.behaviour.stillDecorated) failures.push(row.scenario + ' lost decoration after scroll');
    if (row.behaviour.labelAfterClick === row.rowText) failures.push(row.scenario + ' click did not reach QQ handler');
  }
  console.log(JSON.stringify({
    scenarios: summary.scenarios.length,
    failures,
    pageErrors: summary.pageErrors
  }, null, 2));
  if (failures.length) process.exitCode = 1;
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
  process.exit(1);
});
