'use strict';

/* 折叠条底板 vs 右键菜单浮层：材质逐项比对 + 暗线规则级检查。
 *
 * 页一（并排对照）：同一个夹具里放折叠条与 .q-context-menu，两边的材质都来自
 *   assets/layout.css:896-906 那一串变量；脚本只读计算值并比对，不改任何样式。
 * 页二（暗线）：只摆「折叠条（圆角 0、背景透明、两条 1px inset 内线）+ 底板」，
 *   不带主题其它层，用两份截图量行上下 10px 带里还有几行暗线。
 *
 * 用法：node dev/fold-row-material-browser.cjs <playwright> <chromium> <outDir>
 */

const fs = require('node:fs');
const path = require('node:path');
const png = require('./png-read.cjs');

const root = path.resolve(__dirname, '..');
const pwPath = process.argv[2];
const chromiumPath = process.argv[3];
const outDir = path.resolve(root, process.argv[4] || 'out/fold-row-material');
fs.mkdirSync(outDir, { recursive: true });

const { chromium } = require(pwPath);
const css = name => fs.readFileSync(path.join(root, 'assets', name), 'utf8');
const js = name => fs.readFileSync(path.join(root, 'renderer', name), 'utf8');

// 顺序照 index.html：基础 → 材质 → 浮层 → 折叠条。
const THEME_CSS = ['liuli.css', 'liquid-glass.css', 'layout.css', 'pin-row-glass.css'].map(css).join('\n');
// index.js 写进 body 的那几个变量（设置里的不透明度 / 模糊折算出来的），真实值域见 renderer/index.js:1832。
const FLOAT_VARS = {
  '--ll-float-bg': 'rgba(31, 47, 49, 0.62)',
  '--ll-menu-bg': 'rgba(31, 47, 49, 0.62)',
  '--ll-float-blur': 'blur(28px) saturate(1.6)',
  '--ll-float-shadow': '0 8px 28px rgba(0, 0, 0, 0.28)',
  '--ll-radius': '14px',
  '--ll-glass-blur': 'saturate(1.6) blur(4.7px)',
  '--ll-glass-fill': '0.143'
};

const ITEMS = Array.from({ length: 8 }, (_, i) =>
  `<div class="recent-contact-item" role="option">
     <div class="avatar"><span>${i + 1}</span></div>
     <div class="item-main"><div class="item-title"><span class="nick">会话 ${i + 1}</span></div>
       <div class="item-sub"><span class="preview">后面那一行透出来的预览文字 ${i + 1}</span></div></div>
     <div class="secondary-info"><span class="time">12:0${i % 10}</span></div>
   </div>`).join('');

const BAR = (state) => {
  const expanded = state === 'expanded';
  const text = expanded ? '折叠置顶聊天' : '28个置顶聊天';
  return `<div class="pin-collapse-bar recent-contact-list__pin-bar" id="foldBar" role="button" tabindex="0"
       aria-label="${text}" aria-expanded="${expanded}">
    <span class="pin-collapse-bar__stuck-bg" aria-hidden="true"></span>
    <div class="pin-collapse-bar__icon"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" fill="none"/></svg></div>
    <div class="pin-collapse-bar__text text-ellipsis">${text}</div>
    <div class="pin-collapse-bar__arrow"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4z"/></svg></div>
  </div>`;
};

const MENU = `<div class="q-context-menu" id="refMenu">
    <div class="q-context-menu-item"><span class="q-context-menu-item__text">取消置顶</span></div>
    <div class="q-context-menu-item"><span class="q-context-menu-item__text">复制群号</span></div>
    <div class="q-context-menu-item"><span class="q-context-menu-item__text">标记已读</span></div>
  </div>`;

function fixture(state) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>fold-row-material</title></head>
<body data-liuli-dark="1">
<div id="app"><div class="global-container"><div class="container-content">
  <div class="recent-contact">
    <div class="contact-top-bar"><span>消息</span></div>
    <div class="list-toggler">
      <div class="q-scroll-view recent-contact-list" id="scroller">
        <div class="viewport-list"><div class="viewport-list__inner">
          <div class="viewport-list__placeholder" style="height:0px"></div>
          ${ITEMS}
        </div></div>
      </div>
      ${BAR(state)}
    </div>
  </div>
  <div class="right-sidebar"><div class="group-box"><span>群资料</span></div></div>
</div></div>${MENU}</div>
</body></html>`;
}

const FIXTURE_CSS = `
  html, body { margin: 0; height: 100%; background: transparent; }
  #app { position: relative; width: 100%; height: 100%; overflow: hidden; }
  #app::before { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, #2a8fa0 0%, #1f7686 55%, #17616f 100%); }
  .global-container, .container-content { display: flex; height: 100%; }
  .recent-contact { width: 320px; height: 100%; display: flex; flex-direction: column; box-sizing: border-box; }
  .contact-top-bar { height: 34px; display: flex; align-items: center; padding: 0 12px; font: 13px/1 system-ui; }
  .list-toggler { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .q-scroll-view { flex: 1; min-height: 0; overflow-y: auto; }
  .recent-contact-item { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 10px; font: 13px/1.4 system-ui; }
  .recent-contact-item .avatar { width: 34px; height: 34px; border-radius: 50%; background: rgba(127,127,127,.28); display: flex; align-items: center; justify-content: center; }
  .item-main { flex: 1; min-width: 0; }
  .item-sub .preview { opacity: .72; }
  /* 真机探针读到的折叠条：240×36 级别、圆角 0、背景透明、两条 1px inset 内线。 */
  .pin-collapse-bar { flex: none; position: relative; display: flex; align-items: center; justify-content: center;
    gap: 6px; height: 36px; margin: 0 4px; font: 12px/1 system-ui; cursor: pointer;
    border-radius: 0; background: rgba(0, 0, 0, 0);
    box-shadow: inset 0 1px 0 rgb(63, 72, 74), inset 0 -1px 0 rgb(63, 72, 74); }
  .pin-collapse-bar__stuck-bg { position: absolute; inset: 0; background: rgba(0, 0, 0, 0); }
  .pin-collapse-bar__icon, .pin-collapse-bar__arrow { width: 12px; height: 12px; display: flex; }
  .pin-collapse-bar__icon svg, .pin-collapse-bar__arrow svg { width: 12px; height: 12px; }
  .pin-collapse-bar__arrow svg path { fill: currentColor; }
  .pin-collapse-bar__text { max-width: 60%; }
  .right-sidebar { width: 220px; height: 100%; box-sizing: border-box; }
  .group-box { width: 100%; height: 300px; padding: 12px; box-sizing: border-box; font: 13px/1 system-ui; }
  /* 右键菜单放到会话面板右侧，两张玻璃同框。 */
  #refMenu { position: fixed; left: 360px; top: 240px; width: 190px; padding: 6px; box-sizing: border-box;
    font: 13px/1 system-ui; }
  .q-context-menu-item { padding: 8px 10px; border-radius: 8px; }
`;

async function boot(page, state) {
  await page.setContent(fixture(state));
  await page.addStyleTag({ content: FIXTURE_CSS });
  await page.addStyleTag({ content: THEME_CSS });
  // 夹具把同一组变量写到 * 与 ::before 上，保证折叠条与菜单浮层拿到完全相同的值；
  // 真机里这些变量由 renderer/index.js 写在 body 上，两个元素都在同一棵子树里。
  await page.addStyleTag({
    content: '*, ::before, ::after { ' + Object.entries(FLOAT_VARS).map(([k, v]) => k + ': ' + v + ';').join(' ') + ' }'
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
  for (let i = 0; i < 12; i += 1) {
    const done = await page.evaluate(() => {
      window.LiuliFoldRowInk.sync();
      const row = document.querySelector('[data-liuli-fold-row="1"]');
      return !!row && !!row.style.getPropertyValue('--ll-fold-ink-rgb');
    });
    if (done) break;
    await page.waitForTimeout(100);
  }
}

const readMaterial = (page, selector, pseudo) => page.evaluate(([sel, ps]) => {
  const node = document.querySelector(sel);
  if (!node) return null;
  const cs = getComputedStyle(node, ps || null);
  return {
    backgroundColor: cs.backgroundColor,
    backgroundImage: cs.backgroundImage,
    backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter,
    border: cs.border,
    borderRadius: cs.borderTopLeftRadius,
    boxShadow: cs.boxShadow,
    color: cs.color
  };
}, [selector, pseudo]);

function contrast(a, b) {
  const lin = c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const lum = p => 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]);
  const x = lum(a);
  const y = lum(b);
  return Number(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2));
}

async function materialCheck(browser, report) {
  const page = await browser.newPage({ viewport: { width: 900, height: 620 }, deviceScaleFactor: 1 });
  await boot(page, 'collapsed');
  await page.waitForTimeout(200);

  const plate = await readMaterial(page, '.liuli-fold-row-surface');
  const menuBefore = await readMaterial(page, '#refMenu', '::before');
  const menuSelf = await readMaterial(page, '#refMenu');
  const shotPath = path.join(outDir, 'material-side-by-side.png');
  await page.screenshot({ path: shotPath });
  const image = png.decode(fs.readFileSync(shotPath));

  // 字色对比度：按渲染像素估——取文字矩形里亮度最靠边的一尾当墨色，中位数当底板。
  const labelBox = await page.evaluate(() => {
    const t = document.querySelector('.pin-collapse-bar__text').getBoundingClientRect();
    return { x: t.left, y: t.top, w: t.width, h: t.height };
  });
  const pixels = [];
  for (let y = Math.round(labelBox.y); y < Math.round(labelBox.y + labelBox.h); y += 1) {
    for (let x = Math.round(labelBox.x); x < Math.round(labelBox.x + labelBox.w); x += 1) {
      const p = png.pixel(image, x, y);
      pixels.push([p[0], p[1], p[2]]);
    }
  }
  const lumOf = p => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
  pixels.sort((a, b) => lumOf(a) - lumOf(b));
  const median = pixels[Math.floor(pixels.length / 2)];
  const tail = Math.max(1, Math.round(pixels.length * 0.12));
  const darkest = pixels.slice(0, tail).reduce((acc, p) => [acc[0] + p[0] / tail, acc[1] + p[1] / tail, acc[2] + p[2] / tail], [0, 0, 0]).map(Math.round);
  const brightest = pixels.slice(-tail).reduce((acc, p) => [acc[0] + p[0] / tail, acc[1] + p[1] / tail, acc[2] + p[2] / tail], [0, 0, 0]).map(Math.round);
  const pick = contrast(darkest, median) >= contrast(brightest, median) ? darkest : brightest;

  report.material = {
    plate,
    menuBefore,
    menuSelf,
    same: {
      backgroundImage: plate.backgroundImage === menuBefore.backgroundImage,
      backdropFilter: plate.backdropFilter === menuBefore.backdropFilter,
      backgroundAlpha: (plate.backgroundColor.match(/[\d.]+/g) || []).slice(-1)[0]
        === (menuBefore.backgroundColor.match(/[\d.]+/g) || []).slice(-1)[0],
      border: plate.border === menuBefore.border
    },
    ink: { text: await page.evaluate(() => getComputedStyle(document.querySelector('[data-liuli-fold-row="1"]')).color) },
    contrast: { plate: median, ink: pick, ratio: contrast(pick, median) },
    shot: shotPath
  };
  await page.close();
}

/* 暗线规则级检查：只有折叠条与底板，没有主题其它层。 */
async function darkLineCheck(browser, report) {
  const page = await browser.newPage({ viewport: { width: 420, height: 200 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body>
    <div class="recent-contact" style="width:320px;height:150px;margin:20px">
      <div class="pin-collapse-bar" id="foldBar" data-liuli-fold-row="1" role="button" tabindex="0" aria-expanded="false">
        <div class="liuli-fold-row-surface" style="position:absolute;inset:0;border-radius:14px;background:rgba(226,234,238,0.9);overflow:hidden"></div>
      </div>
    </div></body></html>`);
  await page.addStyleTag({
    content: `body{margin:0;background:linear-gradient(180deg,#2a8fa0,#17616f)}
      .pin-collapse-bar{position:relative;display:flex;height:36px;border-radius:0;background:rgba(0,0,0,0);
        box-shadow: inset 0 1px 0 rgb(63,72,74), inset 0 -1px 0 rgb(63,72,74);}
      body[data-fixed] .pin-collapse-bar{box-shadow:none;} `
  });
  const shot = async tag => {
    const p = path.join(outDir, 'darkline-' + tag + '.png');
    await page.screenshot({ path: p });
    return png.decode(fs.readFileSync(p));
  };
  const withLines = await shot('qq');
  await page.evaluate(() => { document.body.setAttribute('data-fixed', '1'); });
  await page.waitForTimeout(120);
  const withoutLines = await shot('fixed');

  const box = await page.evaluate(() => {
    const b = document.getElementById('foldBar').getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  });
  const audit = image => {
    const top = Math.round(box.y);
    const bottom = Math.round(box.y + box.h);
    // 只量圆角两端：中间那 1px 线被 0.9 不透明的底板盖住了，圆角三角形里才是原色。
    const left = Math.round(box.x);
    const right = Math.round(box.x + box.w);
    const cornerX = [];
    for (let x = left + 1; x <= left + 13; x += 1) cornerX.push(x);
    for (let x = right - 13; x <= right - 1; x += 1) cornerX.push(x);
    const x0 = cornerX[0];
    const x1 = cornerX[cornerX.length - 1];
    const rowMedian = y => {
      const v = [];
      for (const x of cornerX) {
        const p = png.pixel(image, x, y);
        v.push((p[0] + p[1] + p[2]) / 3);
      }
      v.sort((a, b) => a - b);
      return v[Math.floor(v.length / 2)];
    };
    const rows = [];
    for (let y = top - 2; y <= top + 2; y += 1) rows.push(y);
    for (let y = bottom - 2; y <= bottom + 2; y += 1) rows.push(y);
    let dark = 0;
    let maxDrop = 0;
    for (const y of rows) {
      const drop = Math.min(rowMedian(y - 6), rowMedian(y + 6)) - rowMedian(y);
      if (drop > maxDrop) maxDrop = drop;
      if (drop >= 14) dark += 1;
    }
    return { darkRows: dark, maxDrop: Number(maxDrop.toFixed(1)) };
  };
  const diffCount = (() => {
    let n = 0;
    for (let y = 0; y < withLines.height; y += 1) {
      for (let x = 0; x < withLines.width; x += 1) {
        const a = png.pixel(withLines, x, y);
        const b = png.pixel(withoutLines, x, y);
        if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 6) n += 1;
      }
    }
    return n;
  })();
  report.darkLine = {
    qq: audit(withLines),
    fixed: audit(withoutLines),
    diffPixels: diffCount
  };
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    executablePath: chromiumPath,
    args: ['--force-color-profile=srgb', '--disable-lcd-text', '--hide-scrollbars']
  });
  const report = { errors: [] };
  const pagesErrors = [];
  const listener = e => pagesErrors.push(String(e));
  chromium.on ? null : null;
  await materialCheck(browser, report);
  await darkLineCheck(browser, report);
  report.errors = pagesErrors;
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch(error => {
  console.error(error);
  process.exit(1);
});
