'use strict';

/* 折叠条底板 vs 右键菜单：整叠层比对（计算值）+ 同背景同位置像素比对 + 暗线检查。
 *
 * 页一：一个夹具里同时放折叠条与 .q-context-menu，逐层读计算值（本体 / ::before / ::after / 子项）。
 * 页二、页三：同一张亮青色壁纸、同一个矩形，先只画底板、再只画菜单，逐像素比。
 * 页四（暗线）：只有折叠条与底板，来回切 QQ 那两条 1px inset 内线。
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

const THEME_CSS = ['liuli.css', 'liquid-glass.css', 'layout.css', 'pin-row-glass.css'].map(css).join('\n');
const GLASS_VARS = {
  '--ll-float-bg': 'rgba(31, 47, 49, 0.62)',
  '--ll-menu-bg': 'rgba(31, 47, 49, 0.62)',
  '--ll-float-blur': 'blur(28px) saturate(1.6)',
  '--ll-float-shadow': '0 8px 28px rgba(0, 0, 0, 0.28)',
  '--ll-radius': '14px',
  '--ll-glass-blur': 'saturate(1.6) blur(4.7px)',
  '--ll-glass-fill': '0.143'
};
// 实机那张图是亮青色壁纸压在会话列表上：用同一档亮度，玻璃叠出来的明暗才可比。
const WALLPAPER = 'linear-gradient(180deg, #45cbd8 0%, #33b0c4 45%, #2496ae 100%)';
const BOX = { x: 60, y: 90, w: 240, h: 36 };

const ITEMS = Array.from({ length: 8 }, (_, i) =>
  `<div class="recent-contact-item" role="option"><div class="avatar"><span>${i + 1}</span></div>
     <div class="item-main"><div class="item-title"><span class="nick">会话 ${i + 1}</span></div>
     <div class="item-sub"><span class="preview">后面那一行透出来的预览文字 ${i + 1}</span></div></div>
     <div class="secondary-info"><span class="time">12:0${i % 10}</span></div></div>`).join('');

const BAR = state => {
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

const BASE_CSS = `
  html, body { margin: 0; height: 100%; background: transparent; }
  /* 主题自己的 #app 有底色，壁纸必须画在 ::before 上才看得见（.25/.26 夹具同做法）。 */
  #app { position: fixed; inset: 0; }
  #app::before { content: ''; position: absolute; inset: 0; background-image: ${WALLPAPER}; background-size: cover; }
  #app > * { position: relative; z-index: 1; }
  .recent-contact { width: 320px; height: 100%; display: flex; flex-direction: column; box-sizing: border-box; }
  .contact-top-bar { height: 34px; display: flex; align-items: center; padding: 0 12px; font: 13px/1 system-ui; }
  .list-toggler { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .q-scroll-view { flex: 1; min-height: 0; overflow-y: auto; }
  .recent-contact-item { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 10px; font: 13px/1.4 system-ui; }
  .recent-contact-item .avatar { width: 34px; height: 34px; border-radius: 50%; background: rgba(127,127,127,.28); display: flex; align-items: center; justify-content: center; }
  .item-main { flex: 1; min-width: 0; }
  .item-sub .preview { opacity: .72; }
  /* 真机探针读到的折叠条（.25 导出）：两个类名同一个 div、圆角 0、背景透明、两条 1px inset 内线。 */
  .pin-collapse-bar { flex: none; position: relative; display: flex; align-items: center; justify-content: center;
    gap: 6px; height: 36px; margin: 0 4px; font: 12px/1 system-ui; cursor: pointer;
    border-radius: 0; background: rgba(0, 0, 0, 0);
    box-shadow: inset 0 1px 0 rgb(63, 72, 74), inset 0 -1px 0 rgb(63, 72, 74); }
  .pin-collapse-bar__stuck-bg { position: absolute; inset: 0; background: rgba(0, 0, 0, 0); }
  .pin-collapse-bar__icon, .pin-collapse-bar__arrow { width: 12px; height: 12px; display: flex; }
  .pin-collapse-bar__icon svg, .pin-collapse-bar__arrow svg { width: 12px; height: 12px; }
  .pin-collapse-bar__arrow svg path { fill: currentColor; }
  .pin-collapse-bar__text { max-width: 60%; }
  #refMenu { position: fixed; left: 360px; top: 240px; width: 190px; padding: 6px; box-sizing: border-box; font: 13px/1 system-ui; }
  .q-context-menu-item { padding: 8px 10px; border-radius: 8px; }
`;

async function addTheme(page) {
  await page.addStyleTag({ content: BASE_CSS });
  await page.addStyleTag({ content: THEME_CSS });
  await page.addStyleTag({
    content: '*, ::before, ::after { ' + Object.entries(GLASS_VARS).map(([k, v]) => k + ': ' + v + ';').join(' ') + ' }'
  });
}

async function stackComputed(browser, report) {
  const page = await browser.newPage({ viewport: { width: 900, height: 620 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head>
<body data-liuli-dark="1"><div id="app"><div class="global-container"><div class="container-content">
  <div class="recent-contact"><div class="contact-top-bar"><span>消息</span></div>
    <div class="list-toggler"><div class="q-scroll-view recent-contact-list"><div class="viewport-list">
      <div class="viewport-list__inner">${ITEMS}</div></div></div>${BAR('collapsed')}</div></div>
  <div class="right-sidebar"></div>
</div></div>${MENU}</div></body></html>`);
  await addTheme(page);
  await page.addScriptTag({ content: js('liquid-glass.js') });
  await page.addScriptTag({ content: js('fold-row-ink.js') });
  await page.addScriptTag({ content: js('pin-row-glass.js') });
  await page.evaluate(() => {
    window.LiuliGlass.apply({ enabled: true, strength: 44, edge: 28, dispersion: 0.55, depthEffect: true,
      highlight: true, highlightAngle: 45, highlightFalloff: 1, ringWidth: 1, minSize: 20 });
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
  await page.waitForTimeout(150);

  const read = (sel, pseudo) => page.evaluate(([s, p]) => {
    const node = document.querySelector(s);
    if (!node) return null;
    const cs = getComputedStyle(node, p || null);
    return {
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage,
      backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter,
      borderTopWidth: cs.borderTopWidth,
      borderTopStyle: cs.borderTopStyle,
      borderRadius: cs.borderTopLeftRadius,
      boxShadow: cs.boxShadow,
      opacity: cs.opacity
    };
  }, [sel, pseudo]);

  report.stack = {
    menu: {
      self: await read('#refMenu'),
      before: await read('#refMenu', '::before'),
      item: await read('#refMenu .q-context-menu-item')
    },
    plate: {
      self: await read('.liuli-fold-row-surface'),
      after: await read('.liuli-fold-row-surface', '::after'),
      rim: await read('.liuli-fold-row__rim')
    }
  };
  const shot = path.join(outDir, 'stack-side-by-side.png');
  await page.screenshot({ path: shot });
  report.stackShot = shot;
  await page.close();
}

function meanColor(image, box) {
  let r = 0; let g = 0; let b = 0; let n = 0;
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      const p = png.pixel(image, x, y);
      r += p[0]; g += p[1]; b += p[2]; n += 1;
    }
  }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

async function renderIsolated(browser, kind, file) {
  const page = await browser.newPage({ viewport: { width: 400, height: 220 }, deviceScaleFactor: 1 });
  // 两边都压在同一个「会话面板」上：真机上右键菜单也是浮在会话列表上方，
  // 底板与菜单必须采同一块背板，否则比出来的只是背景差异。
  const panel = `<div class="recent-contact" style="position:fixed;left:${BOX.x}px;top:${BOX.y}px;width:${BOX.w}px;height:${BOX.h}px"></div>`;
  const inner = kind === 'plate'
    ? `<div class="recent-contact" style="position:fixed;left:${BOX.x}px;top:${BOX.y}px;width:${BOX.w}px">
         <div class="pin-collapse-bar" id="foldBar" data-liuli-fold-row="1" role="button" tabindex="0" aria-expanded="false"
              style="position:relative;height:${BOX.h}px;margin:0;border-radius:0;background:rgba(0,0,0,0);box-shadow:none">
           <div class="liuli-fold-row-surface"></div>
           <span class="pin-collapse-bar__text" style="visibility:hidden">28个置顶聊天</span>
         </div>
       </div>`
    : `<div class="q-context-menu" id="refMenu"
            style="position:fixed;left:${BOX.x}px;top:${BOX.y}px;width:${BOX.w}px;height:${BOX.h}px;padding:0;box-sizing:border-box">
         <div class="q-context-menu-item" style="visibility:hidden">x</div>
       </div>`;
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body data-liuli-dark="1"><div id="app"></div>${panel}${inner}</body></html>`);
  await addTheme(page);
  // 引擎对 .recent-contact 也会上透镜，两页都要跑，否则面板底色不同、比出来只是背景差。
  await page.addScriptTag({ content: js('liquid-glass.js') });
  await page.evaluate(() => {
    window.LiuliGlass.apply({ enabled: true, strength: 44, edge: 28, dispersion: 0.55, depthEffect: true,
      highlight: true, highlightAngle: 45, highlightFalloff: 1, ringWidth: 1, minSize: 20 });
    window.LiuliGlass.refresh();
  });
  if (kind === 'plate') {
    await page.addScriptTag({ content: js('fold-row-ink.js') });
    await page.addScriptTag({ content: js('pin-row-glass.js') });
    await page.waitForFunction(() => !!document.querySelector('[data-liuli-fold-row="1"]'), null, { timeout: 20000 });
  }
  await page.waitForTimeout(250);
  const ink = kind === 'plate'
    ? await page.evaluate(() => {
      const row = document.querySelector('[data-liuli-fold-row="1"]');
      return row ? getComputedStyle(row).color : null;
    })
    : null;
  const shot = path.join(outDir, file);
  await page.screenshot({ path: shot });
  const image = png.decode(fs.readFileSync(shot));
  await page.close();
  return { image, ink };
}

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

async function pixelCompare(browser, report) {
  const plateRender = await renderIsolated(browser, 'plate', 'pixel-plate.png');
  const menuRender = await renderIsolated(browser, 'menu', 'pixel-menu.png');
  const plate = plateRender.image;
  const menu = menuRender.image;
  const probe = { x: BOX.x + 4, y: BOX.y + 6, w: BOX.w - 8, h: BOX.h - 12 };
  const pa = meanColor(plate, probe);
  const pm = meanColor(menu, probe);
  let diff = 0;
  let maxChannel = 0;
  let total = 0;
  for (let y = probe.y; y < probe.y + probe.h; y += 1) {
    for (let x = probe.x; x < probe.x + probe.w; x += 1) {
      const a = png.pixel(plate, x, y);
      const b = png.pixel(menu, x, y);
      const d = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
      if (d > maxChannel) maxChannel = d;
      if (d > 8) diff += 1;
      total += 1;
    }
  }
  report.pixels = {
    box: probe,
    plateMean: pa,
    menuMean: pm,
    meanDelta: pa.map((v, i) => v - pm[i]),
    maxChannelDiff: maxChannel,
    diffPixels: diff,
    totalPixels: total,
    plateInk: plateRender.ink,
    contrast: (() => {
      const nums = (plateRender.ink || '').match(/[\d.]+/g);
      if (!nums || nums.length < 3) return null;
      return contrast([Number(nums[0]), Number(nums[1]), Number(nums[2])], pa);
    })()
  };
}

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
      body[data-fixed] .pin-collapse-bar{box-shadow:none;}`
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
    const left = Math.round(box.x);
    const right = Math.round(box.x + box.w);
    const cornerX = [];
    for (let x = left + 1; x <= left + 13; x += 1) cornerX.push(x);
    for (let x = right - 13; x <= right - 1; x += 1) cornerX.push(x);
    const rowMedian = y => {
      const v = cornerX.map(x => {
        const p = png.pixel(image, x, y);
        return (p[0] + p[1] + p[2]) / 3;
      }).sort((a, b) => a - b);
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
  let diffPixels = 0;
  for (let y = 0; y < withLines.height; y += 1) {
    for (let x = 0; x < withLines.width; x += 1) {
      const a = png.pixel(withLines, x, y);
      const b = png.pixel(withoutLines, x, y);
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 6) diffPixels += 1;
    }
  }
  report.darkLine = { qq: audit(withLines), fixed: audit(withoutLines), diffPixels };
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    executablePath: chromiumPath,
    args: ['--force-color-profile=srgb', '--disable-lcd-text', '--hide-scrollbars']
  });
  const report = {};
  await stackComputed(browser, report);
  await pixelCompare(browser, report);
  await darkLineCheck(browser, report);
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch(error => {
  console.error(error);
  process.exit(1);
});
