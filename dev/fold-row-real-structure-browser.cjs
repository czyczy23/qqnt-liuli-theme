'use strict';

/* 置顶折叠条底板的离线验收（真实结构版）。
 *
 * 与 dev/fold-row-glass-browser.cjs 的分工：那个脚本管材质与对比度，这个脚本只回答
 * 「按真实结构认出来的行，底板是不是贴在行上、是不是跟着走、行外有没有暗带」。
 *
 * 结构照本机 QQ 9.9.37-54395 的界面代码里读出来的类名搭：
 *   .recent-contact > .list-toggler > .q-scroll-view.recent-contact-list
 *     > .viewport-list > .viewport-list__inner > .recent-contact-item × N
 *   折叠条 .pin-collapse-bar（tabindex / aria-label / aria-expanded）
 *     > .pin-collapse-bar__stuck-bg（aria-hidden，QQ 自己的背板）
 *     > .pin-collapse-bar__icon / __text / __arrow
 *   外层 .recent-contact-list__pin-bar
 *
 * 两种摆法都要过：
 *   footer：折叠条在滚动容器外面（QQ 现在这样，粘在列表底部，本身不跟滚动）
 *   inline：折叠条在 .viewport-list__inner 里（跟着列表滚）
 * 两种状态都要过：aria-expanded=true（折叠置顶聊天）/ false（N 个置顶聊天）。
 *
 * 用法：node dev/fold-row-real-structure-browser.cjs <playwright> <chromium> <outDir>
 */

const fs = require('node:fs');
const path = require('node:path');
const png = require('./png-read.cjs');

const root = path.resolve(__dirname, '..');
const pwPath = process.argv[2];
const chromiumPath = process.argv[3];
const outDir = path.resolve(root, process.argv[4] || 'out/fold-row-real');
fs.mkdirSync(outDir, { recursive: true });

const { chromium } = require(pwPath);
const css = name => fs.readFileSync(path.join(root, 'assets', name), 'utf8');
const js = name => fs.readFileSync(path.join(root, 'renderer', name), 'utf8');

const THEME_CSS = ['liuli.css', 'liquid-glass.css', 'pin-row-glass.css'].map(css).join('\n');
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

// 20 行 × 56px：滚动容器只有五百多像素高，列表必须比它长，滚动才真的发生。
const NAMES = ['林岸', '周叙', '陈迟', '阿禾', '苏晚', '程也', '柯屿', '温言', '路遥', '易舟'];
const ORDER = Array.from({ length: 20 }, (_, i) => [
  NAMES[i % NAMES.length] + (i >= NAMES.length ? String(i) : ''),
  (i % 12).toString().padStart(2, '0') + ':' + ((i * 7) % 60).toString().padStart(2, '0'),
  '第 ' + (i + 1) + ' 条会话预览文字'
]);

const BAR = (state) => {
  const expanded = state === 'expanded';
  const text = expanded ? '折叠置顶聊天' : '33个置顶聊天';
  // 真机探针：折叠条与 recent-contact-list__pin-bar 是同一个元素，两个类名在同一个
  // div 上；position:sticky / bottom:0 / z-index:100 / border-radius:0 / 背景透明，
  // 两条 1px 内阴影就是那两条黑线。夹具按这个原样搭。
  return `
      <div class="pin-collapse-bar recent-contact-list__pin-bar" id="foldBar" role="button" tabindex="0"
           aria-label="${text}" aria-expanded="${expanded}">
        <span class="pin-collapse-bar__stuck-bg" aria-hidden="true"></span>
        <div class="pin-collapse-bar__icon"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" fill="none"/></svg></div>
        <div class="pin-collapse-bar__text text-ellipsis">${text}</div>
        <div class="pin-collapse-bar__arrow${expanded ? '' : ' pin-collapse-bar__arrow--down'}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4z"/></svg></div>
      </div>`;
};

function fixture(state, layout) {
  const items = ORDER.map(row => ITEM(...row)).join('');
  const bar = BAR(state);
  const inner = layout === 'inline' ? items + bar : items;
  const footer = layout === 'footer' ? bar : '';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>fold-row-real</title></head>
<body data-liuli-dark="1">
<div id="app"><div class="global-container"><div class="container-content">
  <div class="recent-contact">
    <div class="contact-top-bar"><span>消息</span></div>
    <div class="list-toggler">
      <div class="q-scroll-view recent-contact-list" id="scroller">
        <div class="viewport-list"><div class="viewport-list__inner" id="inner">
          <div class="viewport-list__placeholder" style="height:0px"></div>
          ${inner}
        </div></div>
      </div>
      ${footer}
    </div>
  </div>
  <div class="right-sidebar"><div class="group-box"><span>群资料</span></div></div>
</div></div></div>
</body></html>`;
}

const FIXTURE_CSS = `
  html, body { margin: 0; height: 100%; background: transparent; }
  #app { position: relative; width: 100%; height: 100%; overflow: hidden; }
  #app::before { content: ''; position: absolute; inset: 0; background-repeat: no-repeat; background-size: cover; }
  .global-container, .container-content { display: flex; height: 100%; }
  .recent-contact { width: 320px; height: 100%; display: flex; flex-direction: column; box-sizing: border-box; }
  .contact-top-bar { height: 34px; display: flex; align-items: center; padding: 0 12px; font: 13px/1 system-ui; }
  .list-toggler { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .q-scroll-view { flex: 1; min-height: 0; overflow-y: auto; }
  .recent-contact-item { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 10px; font: 13px/1.4 system-ui; }
  .recent-contact-item .avatar { width: 34px; height: 34px; border-radius: 50%; background: rgba(127,127,127,.28); display: flex; align-items: center; justify-content: center; }
  .item-main { flex: 1; min-width: 0; }
  .item-sub .preview { opacity: .72; }
  /* 折叠条：真机 240×36、margin 0 4px、圆角 0、背景透明，两条 1px 内阴影
     rgb(63, 72, 74) 0 ±1px 0 inset 就是那两条黑线；背板 span 全透明。 */
  .pin-collapse-bar { flex: none; position: relative; display: flex; align-items: center; justify-content: center;
    gap: 6px; height: 36px; margin: 0 4px; font: 12px/1 system-ui; cursor: pointer;
    border-radius: 0; background: rgba(0, 0, 0, 0);
    box-shadow: inset 0 1px 0 var(--fx-line), inset 0 -1px 0 var(--fx-line); }
  body { --fx-line: rgb(151, 160, 168); }
  body[data-liuli-dark='1'] { --fx-line: rgb(63, 72, 74); }
  .pin-collapse-bar__stuck-bg { position: absolute; inset: 0; background: rgba(0, 0, 0, 0); }
  .pin-collapse-bar__icon, .pin-collapse-bar__arrow { width: 12px; height: 12px; display: flex; }
  .pin-collapse-bar__icon svg, .pin-collapse-bar__arrow svg { width: 12px; height: 12px; }
  .pin-collapse-bar__arrow svg path { fill: currentColor; }
  .pin-collapse-bar__text { max-width: 60%; }
  .right-sidebar { width: 220px; height: 100%; box-sizing: border-box; }
  .group-box { width: 100%; height: 320px; padding: 12px; box-sizing: border-box; font: 13px/1 system-ui; }
`;

const FIXTURE_JS = `(() => {
  window.qqEvents = { click: 0, key: 0, bubbled: 0 };
  // 主题不许写滚动位置：夹具自己给 scrollTop / scrollTo / scrollIntoView 记数，
  // 主题只要碰一次就会在 window.scrollWrites 里留痕。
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
  const bar = document.getElementById('foldBar');
  window.qqToggle = () => {
    const expanded = bar.getAttribute('aria-expanded') === 'true';
    bar.setAttribute('aria-expanded', String(!expanded));
    const text = expanded ? '折叠置顶聊天' : '33个置顶聊天';
    bar.setAttribute('aria-label', text);
    bar.querySelector('.pin-collapse-bar__text').textContent = text;
    bar.querySelector('.pin-collapse-bar__arrow').classList.toggle('pin-collapse-bar__arrow--down', expanded);
  };
  bar.addEventListener('click', () => { window.qqEvents.click += 1; window.qqToggle(); });
  bar.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    window.qqEvents.key += 1;
    window.qqToggle();
  });
  document.addEventListener('click', () => { window.qqEvents.bubbled += 1; });
})();`;

const WALLPAPER = {
  // 照着实机那张特写的青蓝壁纸：QQ 那两条 1px 内线 rgb(63,72,74) 在这种底色上才是暗的。
  dark: 'linear-gradient(180deg, #2a8fa0 0%, #1f7686 55%, #17616f 100%)',
  light: 'linear-gradient(180deg, #eef3f8 0%, #e4ebf2 55%, #dbe4ee 100%)'
};

function lum(pixel) {
  return (pixel[0] + pixel[1] + pixel[2]) / 3;
}

/* 底板上下外侧的暗线计数。
 * 参考亮度取行外纯壁纸带（上行 -12..-3、下行 +3..+12）的中位数；
 * 扫描带取行上下各 5 行（含行自己的首末两行，QQ 那两条 1px 内阴影就画在那两行上）。
 * 比参考暗 14 级以上的像素就算一条暗线像素——底板的轮廓高光是提亮的，不会被算进来。 */
/* 行上下外侧 10px 带里的暗线审计。
 * 两个数字：
 *   bandDiff   两份同机位截图（修复版 / 把 QQ 那两条内阴影加回去）在带内的差异像素数，
 *              说明修复真的动到了这两条带；
 *   darkRows   带内仍然「比上下各 6px 的行都暗 ≥14」的行数（只取圆角两端 12px，
 *              中间被底板 backdrop-filter 糊掉了，量不到原色）。渐变背景不会触发这个判据。
 * 目标：bandDiff 大、darkRows 在修复版为 0。 */
function lineAudit(fixedImage, legacyImage, bar) {
  const top = Math.round(bar.y);
  const bottom = Math.round(bar.y + bar.h);
  const left = Math.round(bar.x);
  const right = Math.round(bar.x + bar.w);
  const cornerX = [];
  for (let x = left + 1; x <= left + 12; x += 1) cornerX.push(x);
  for (let x = right - 12; x <= right - 1; x += 1) cornerX.push(x);
  const rowMedian = (image, y) => {
    const values = cornerX.map(x => lum(png.pixel(image, x, y))).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  const rows = [];
  for (let y = top - 2; y <= top + 2; y += 1) rows.push(y);
  for (let y = bottom - 2; y <= bottom + 2; y += 1) rows.push(y);
  const audit = image => {
    let dark = 0;
    let maxDrop = 0;
    for (const y of rows) {
      const here = rowMedian(image, y);
      const up = rowMedian(image, y - 6);
      const down = rowMedian(image, y + 6);
      const drop = Math.min(up, down) - here;
      if (drop > maxDrop) maxDrop = drop;
      if (drop >= 14) dark += 1;
    }
    return { darkRows: dark, maxDrop: Number(maxDrop.toFixed(1)) };
  };
  let bandDiff = 0;
  let bandDiffMax = 0;
  for (const range of [[top - 10, top + 10], [bottom - 10, bottom + 10]]) {
    for (let y = range[0]; y <= range[1]; y += 1) {
      for (let x = left; x <= right; x += 1) {
        const a = lum(png.pixel(fixedImage, x, y));
        const b = lum(png.pixel(legacyImage, x, y));
        const delta = Math.abs(a - b);
        if (delta > bandDiffMax) bandDiffMax = delta;
        if (delta >= 12) bandDiff += 1;
      }
    }
  }
  return {
    bandDiff,
    bandDiffMax: Number(bandDiffMax.toFixed(1)),
    fixed: audit(fixedImage),
    legacy: audit(legacyImage)
  };
}

function meanBand(image, x0, x1, y0, y1) {
  let sum = 0;
  let n = 0;
  for (let y = Math.max(0, Math.round(y0)); y < Math.min(image.height, Math.round(y1)); y += 1) {
    for (let x = Math.max(0, Math.round(x0)); x < Math.min(image.width, Math.round(x1)); x += 1) {
      const p = png.pixel(image, x, y);
      sum += (p[0] + p[1] + p[2]) / 3;
      n += 1;
    }
  }
  return n ? Number((sum / n).toFixed(2)) : null;
}

const SCENARIOS = [];
for (const theme of ['dark', 'light']) {
  for (const layout of ['footer', 'inline']) {
    for (const state of ['expanded', 'collapsed']) {
      SCENARIOS.push({ id: theme + '-' + layout + '-' + state, theme, layout, state });
    }
  }
}

async function run() {
  const browser = await chromium.launch({
    executablePath: chromiumPath,
    args: ['--force-color-profile=srgb', '--disable-lcd-text', '--hide-scrollbars']
  });
  const page = await browser.newPage({ viewport: { width: 900, height: 620 }, deviceScaleFactor: 1 });
  await page.goto('about:blank');
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const report = [];

  for (const scenario of SCENARIOS) {
    process.stdout.write('>> ' + scenario.id + '\n');
    await page.setContent(fixture(scenario.state, scenario.layout));
    await page.addStyleTag({ content: FIXTURE_CSS });
    await page.addStyleTag({ content: THEME_CSS });
    await page.addStyleTag({ content: '#app::before { background-image: ' + WALLPAPER[scenario.theme] + '; }' });
    await page.addScriptTag({ content: FIXTURE_JS });
    await page.evaluate(dark => { document.body.dataset.liuliDark = dark ? '1' : '0'; }, scenario.theme === 'dark');
    await page.addStyleTag({
      content: ':root, body { ' + Object.entries(GLASS).map(([k, v]) => k + ': ' + v + ';').join(' ') + ' }'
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
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const done = await page.evaluate(() => {
        window.LiuliFoldRowInk.sync();
        const row = document.querySelector('[data-liuli-fold-row="1"]');
        return !!row && !!row.style.getPropertyValue('--ll-fold-ink-rgb');
      });
      if (done) break;
      await page.waitForTimeout(100);
    }

    const geometry = await page.evaluate(() => {
      const bar = document.getElementById('foldBar');
      const plates = document.querySelectorAll('.liuli-fold-row-surface');
      const surface = bar.querySelector(':scope > .liuli-fold-row-surface');
      const stuck = bar.querySelector('.pin-collapse-bar__stuck-bg');
      const text = bar.querySelector('.pin-collapse-bar__text');
      const arrow = bar.querySelector('.pin-collapse-bar__arrow');
      const css = node => getComputedStyle(node);
      const rect = node => {
        const b = node.getBoundingClientRect();
        return { x: Math.round(b.left * 100) / 100, y: Math.round(b.top * 100) / 100,
          w: Math.round(b.width * 100) / 100, h: Math.round(b.height * 100) / 100 };
      };
      return {
        mode: window.__llFoldRowState && window.__llFoldRowState() ? window.__llFoldRowState().mode : null,
        kind: window.__llFoldRowState && window.__llFoldRowState() ? window.__llFoldRowState().kind : null,
        barCount: document.querySelectorAll('.pin-collapse-bar').length,
        plateCount: plates.length,
        decorated: bar.getAttribute('data-liuli-fold-row') === '1',
        expanded: bar.getAttribute('aria-expanded'),
        bar: rect(bar),
        plate: surface ? rect(surface) : null,
        layers: {
          stuckZ: stuck ? css(stuck).zIndex : null,
          stuckPosition: stuck ? css(stuck).position : null,
          stuckBg: stuck ? css(stuck).backgroundColor : null,
          plateZ: surface ? css(surface).zIndex : null,
          textZ: css(text).zIndex,
          arrowZ: css(arrow).zIndex,
          textPosition: css(text).position,
          plateShadow: surface ? css(surface).boxShadow : null,
          plateRadius: surface ? css(surface).borderRadius : null,
          plateBg: surface ? css(surface).backgroundColor : null
        },
        ink: {
          text: bar.style.getPropertyValue('--ll-fold-ink-rgb')
            || getComputedStyle(document.querySelector('[data-liuli-fold-row="1"]')).color,
          arrow: bar.style.getPropertyValue('--ll-fold-arrow-ink-rgb')
        }
      };
    });

    // 官方折叠行为：真实点击一次、真实键盘一次，各触发一次 QQ 侧代码，然后各还原一次。
    await page.click('#foldBar');
    await page.waitForTimeout(60);
    const afterClick = await page.evaluate(() => ({
      expanded: document.getElementById('foldBar').getAttribute('aria-expanded'),
      events: { ...window.qqEvents }
    }));
    await page.click('#foldBar');
    await page.waitForTimeout(60);
    await page.focus('#foldBar');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(60);
    const afterKey = await page.evaluate(() => ({
      expanded: document.getElementById('foldBar').getAttribute('aria-expanded'),
      events: { ...window.qqEvents }
    }));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(60);
    const beforeScroll = await page.evaluate(() => ({ writes: { ...window.scrollWrites } }));

    const shots = [];
    const steps = [0, 40, 80];
    for (const step of steps) {
      await page.evaluate(value => { document.getElementById('scroller').scrollTop = value; }, step);
      await page.waitForTimeout(80);
      const at = await page.evaluate(() => {
        const bar = document.getElementById('foldBar');
        const surface = bar.querySelector(':scope > .liuli-fold-row-surface');
        const r = node => { const b = node.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
        return { scrollTop: document.getElementById('scroller').scrollTop, bar: r(bar), plate: surface ? r(surface) : null };
      });
      shots.push(at);
    }

    // inline 摆法下折叠条在列表末尾，只有把列表滚到底它才进视口；footer 摆法它一直在底部。
    await page.evaluate(layout => {
      const scroller = document.getElementById('scroller');
      scroller.scrollTop = layout === 'inline' ? scroller.scrollHeight : 0;
    }, scenario.layout);
    await page.waitForTimeout(150);
    const shotBar = await page.evaluate(() => {
      const b = document.getElementById('foldBar').getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    });
    const bar = shotBar;
    const shotPath = path.join(outDir, 'real-' + scenario.id + '.png');
    await page.screenshot({ path: shotPath });
    const fixedShot = png.decode(fs.readFileSync(shotPath));


    // 把 QQ 那两条 1px 内阴影加回去，等于 .25 装出来的样子，同机位再量一次。
    await page.evaluate(() => { window.__liuliFoldRow.dispose(); });
    await page.waitForTimeout(120);
    const after = await page.evaluate(() => ({
      plates: document.querySelectorAll('.liuli-fold-row-surface').length,
      decorated: !!document.querySelector('[data-liuli-fold-row="1"]')
    }));

    const drift = shots.map(s => ({
      scrollTop: s.scrollTop,
      rowTop: Math.round(s.bar.y * 100) / 100,
      plateTop: s.plate ? Math.round(s.plate.y * 100) / 100 : null,
      offset: s.plate ? Math.round((s.plate.y - s.bar.y) * 100) / 100 : null,
      offsetX: s.plate ? Math.round((s.plate.x - s.bar.x) * 100) / 100 : null
    }));

    report.push({
      id: scenario.id,
      layout: scenario.layout,
      state: scenario.state,
      decorated: geometry.decorated,
      mode: geometry.mode,
      kind: geometry.kind,
      plateCount: geometry.plateCount,
      barSize: [Math.round(bar.w), Math.round(bar.h)],
      plateSize: geometry.plate ? [Math.round(geometry.plate.w), Math.round(geometry.plate.h)] : null,
      layers: geometry.layers,
      ink: geometry.ink,
      drift,
      afterDispose: after,
      interactions: { click: afterClick, key: afterKey, scrollWritesBeforeScroll: beforeScroll.writes },
      layout: scenario.layout
    });
  }

  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ errors, report }, null, 2));
  for (const row of report) {
    console.log([
      row.id,
      'mode=' + row.mode,
      'kind=' + row.kind,
      'decorated=' + row.decorated,
      'plates=' + row.plateCount,
      'bar=' + row.barSize.join('x'),
      'plate=' + (row.plateSize ? row.plateSize.join('x') : 'none'),
      'z=' + row.layers.stuckZ + '/' + row.layers.plateZ + '/' + row.layers.textZ,
      'drift=' + row.drift.map(d => d.scrollTop + ':' + d.rowTop + '→' + d.plateTop + '@' + d.offset).join(','),

      'click=' + row.interactions.click.events.click + '/' + row.interactions.click.expanded,
      'key=' + row.interactions.key.events.key + '/' + row.interactions.key.expanded,
      'bubbled=' + row.interactions.key.events.bubbled,
      'scrollWrites=' + JSON.stringify(row.interactions.scrollWritesBeforeScroll)
    ].join(' | '));
  }
  if (errors.length) console.log('PAGE_ERRORS ' + JSON.stringify(errors));
  await browser.close();
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
