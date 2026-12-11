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
  return `
      <div class="recent-contact-list__pin-bar" id="pinBar">
        <div class="pin-collapse-bar" id="foldBar" role="button" tabindex="0"
             aria-label="${text}" aria-expanded="${expanded}">
          <div class="pin-collapse-bar__stuck-bg" aria-hidden="true"></div>
          <div class="pin-collapse-bar__icon"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" fill="none"/></svg></div>
          <div class="pin-collapse-bar__text text-ellipsis">${text}</div>
          <div class="pin-collapse-bar__arrow${expanded ? '' : ' pin-collapse-bar__arrow--down'}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4z"/></svg></div>
        </div>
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
  /* 折叠条：34px 高，和 QQ 的一致；背板是绝对层、方角，和真机一样压在下面。 */
  .recent-contact-list__pin-bar { flex: none; }
  .pin-collapse-bar { position: relative; display: flex; align-items: center; justify-content: center; gap: 6px;
    height: 34px; margin: 2px 6px 8px; font: 12px/1 system-ui; cursor: pointer; }
  /* QQ 这块背板跟着外观主题走（界面代码里就有 --pin-collapse-dark-overlay 与 isDark 两档），
     夹具照真机给两档，否则浅色主题下测到的是「深色背板 + 深色字」，不能代表真机。 */
  .pin-collapse-bar__stuck-bg { position: absolute; inset: 0; border-radius: 0; background: rgb(243, 246, 250); }
  body[data-liuli-dark='1'] .pin-collapse-bar__stuck-bg { background: rgb(18, 20, 24); }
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
  dark: 'linear-gradient(180deg, #10161d 0%, #16202a 55%, #1d2933 100%)',
  light: 'linear-gradient(180deg, #eef3f8 0%, #e4ebf2 55%, #dbe4ee 100%)'
};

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
    const decorated = png.decode(fs.readFileSync(shotPath));

    // 撤掉装饰再截一张：两张之差就是底板（以及它改的字色）真正画到的像素。
    // 行盒子以外只要还有差异，就说明底板往行外溢出了——那正是黑边的来源。
    await page.evaluate(() => { window.__liuliFoldRow.dispose(); });
    await page.waitForTimeout(120);
    const barePath = path.join(outDir, 'bare-' + scenario.id + '.png');
    await page.screenshot({ path: barePath });
    const bare = png.decode(fs.readFileSync(barePath));
    const after = await page.evaluate(() => ({
      plates: document.querySelectorAll('.liuli-fold-row-surface').length,
      decorated: !!document.querySelector('[data-liuli-fold-row="1"]')
    }));

    const inside = (x, y) =>
      x >= bar.x - 1 && x < bar.x + bar.w + 1 && y >= bar.y - 1 && y < bar.y + bar.h + 1;
    let outside = 0;
    let outsideMax = 0;
    let insideCount = 0;
    for (let y = 0; y < decorated.height; y += 1) {
      for (let x = 0; x < decorated.width; x += 1) {
        const a = png.pixel(decorated, x, y);
        const b = png.pixel(bare, x, y);
        const delta = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
        if (delta <= 6) continue;
        if (inside(x, y)) { insideCount += 1; continue; }
        outside += 1;
        if (delta > outsideMax) outsideMax = delta;
      }
    }
    // 上下各 10px 带已经含在 outside 里：这里只需要给出「行外画了几个像素」。
    const bands = { top10: meanBand(decorated, bar.x, bar.x + bar.w, bar.y - 10, bar.y),
      bottom10: meanBand(decorated, bar.x, bar.x + bar.w, bar.y + bar.h, bar.y + bar.h + 10) };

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
      outsidePixels: outside,
      outsideMaxDelta: outsideMax,
      insideChangedPixels: insideCount,
      afterDispose: after,
      interactions: { click: afterClick, key: afterKey, scrollWritesBeforeScroll: beforeScroll.writes },
      bands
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
      'outside=' + row.outsidePixels + '(' + row.outsideMaxDelta + ')',
      'inside=' + row.insideChangedPixels,
      'z=' + row.layers.stuckZ + '/' + row.layers.plateZ + '/' + row.layers.textZ,
      'drift=' + row.drift.map(d => d.scrollTop + ':' + d.rowTop + '→' + d.plateTop + '@' + d.offset).join(','),
      'band10=' + row.bands.top10 + '/' + row.bands.bottom10,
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
