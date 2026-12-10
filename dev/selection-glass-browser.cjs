'use strict';
// 选中会话的玻璃药丸：定位、弹簧过冲、纯滚动零 DOMRect 读取、隐藏与清理。
// 隔离页，不连接正在运行的 QQ。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[4] || path.join(root, '../../output/playwright/selection-glass'));
fs.mkdirSync(output, { recursive: true });
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

const ROWS = 8;
const ROW_H = 64;
const fixture = `<!doctype html><meta charset="utf-8">
<style>
${read('assets/selection-glass.css')}
body { margin: 0; padding: 20px; --ll-brand-rgb: 29, 155, 240; }
.recent-contact { position: relative; width: 280px; height: 600px; overflow: hidden; }
.contact-top-bar { height: 40px; }
.list-toggler { position: relative; z-index: 1; }
.q-scroll-view { height: 500px; overflow: auto; }
.viewport-list__placeholder { height: 0; }
.recent-contact-item { position: relative; height: ${ROW_H}px; margin: 0 6px; border-radius: 12px; }
.recent-contact-item--selected {
  background-color: rgb(1, 2, 3);
  background-image: linear-gradient(rgb(4, 5, 6), rgb(4, 5, 6));
  background-repeat: no-repeat;
  background-position: left center;
  background-size: 3px 18px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
}
</style>
<body>
<section class="recent-contact">
  <div class="contact-top-bar">Search</div>
  <div class="list-toggler"><div class="q-scroll-view"><div class="viewport-list">
    <div class="viewport-list__placeholder"></div>
    <div class="viewport-list__inner">
      ${Array.from({ length: ROWS }, (_, i) =>
        '<div class="recent-contact-item' + (i === 1 ? ' recent-contact-item--selected' : '') +
        '" data-contact-id="row-' + i + '">Row ' + i + '</div>').join('')}
    </div>
    <div class="viewport-list__placeholder" style="height: 600px"></div>
  </div></div></div>
</section>
<script>${read('renderer/liquid-glass.js')}</script>
<script>${read('renderer/selection-glass.js')}</script>
</body>`;

const report = { passed: false, cases: [] };
let browser;

(async () => {
  browser = await chromium.launch({ executablePath: process.argv[3] || undefined });
  const ctx = await browser.newContext({ viewport: { width: 400, height: 660 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.setContent(fixture);

  const first = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    window.__liuliSelectionGlass.apply({ enabled: true });
    for (let i = 0; i < 3; i++) await frame();
    const host = document.querySelector('.recent-contact');
    const pill = host.querySelector(':scope > .liuli-sel-glass');
    const rim = pill && pill.querySelector('.liuli-sel-glass__rim');
    const row = host.querySelector('.recent-contact-item--selected');
    const pr = pill.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    const cs = getComputedStyle(row);
    return {
      bodyAttr: document.body.dataset.liuliSelGlass,
      pillExists: !!pill,
      pillRect: [pr.left, pr.top, pr.width, pr.height],
      rowRect: [rr.left, rr.top, rr.width, rr.height],
      rowBg: cs.backgroundColor,
      rowBgImage: cs.backgroundImage,
      rowShadow: cs.boxShadow,
      rimImage: rim ? rim.style.backgroundImage.slice(0, 24) : '',
      rimBlend: rim ? getComputedStyle(rim).mixBlendMode : '',
      pillBg: getComputedStyle(pill).backgroundImage.slice(0, 40),
      pillShadow: getComputedStyle(pill).boxShadow,
      state: window.__liuliSelectionGlass.state()
    };
  });
  assert.equal(errors.length, 0, 'page errors: ' + errors.join(' | '));
  assert.equal(first.bodyAttr, '1', '应打上 data-liuli-sel-glass');
  assert.equal(first.pillExists, true, '应创建药丸');
  assert.ok(Math.abs(first.pillRect[0] - first.rowRect[0]) < 1, '药丸左边应贴齐选中行');
  assert.ok(Math.abs(first.pillRect[1] - first.rowRect[1]) < 1, '药丸顶部应贴齐选中行');
  assert.ok(Math.abs(first.pillRect[2] - first.rowRect[2]) < 1, '药丸宽度应等于行宽');
  assert.ok(Math.abs(first.pillRect[3] - first.rowRect[3]) < 1, '药丸高度应等于行高');
  assert.equal(first.rowBg, 'rgba(0, 0, 0, 0)', '行自身选中底色应被关掉');
  assert.equal(first.rowBgImage, 'none', '3px 左指示条应被关掉');
  assert.equal(first.rowShadow, 'none', '行自身投影应被关掉');
  assert.match(first.rimImage, /^url\("data:image\/png/, '高光边应来自 liquid-glass 的贴图');
  assert.equal(first.rimBlend, 'plus-lighter', '高光边应 plus-lighter');
  assert.match(first.pillBg, /linear-gradient/, '药丸应有半透明填充');
  assert.match(first.pillShadow, /inset/, '药丸应带内阴影');
  report.cases.push({ name: '定位 + 材质 + 接管选中底', result: first });

  // 切换选中：弹簧从旧行弹到新行，中途应过冲（Q 弹）。
  // 起点与峰值都从 Element.animate() 的关键帧里读（拿不到才退回 state().peak）：
  // 曲线是先在 JS 里整条算完再一次性交给合成器的，所以这两个数不依赖采样到哪一帧，
  // 也不依赖机器快慢——之前逐帧采样 max、以及「两帧后读起点」在负载高时都会翻车。
  const spring = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const host = document.querySelector('.recent-contact');
    const rows = [...host.querySelectorAll('.recent-contact-item')];
    rows[1].classList.remove('recent-contact-item--selected');
    rows[4].classList.add('recent-contact-item--selected');
    // 药丸的 y 是相对 .recent-contact 的，行 top 是视口坐标，要换到同一空间
    const target = rows[4].getBoundingClientRect().top - host.getBoundingClientRect().top;
    const tyOf = t => {
      if (!t || t === 'none') return NaN;
      let m = /matrix3d\(([^)]+)\)/.exec(t);
      if (m) return Number(m[1].split(',')[13]);
      m = /matrix\(([^)]+)\)/.exec(t);
      if (m) return Number(m[1].split(',')[5]);
      m = /translate3d\(\s*0(?:px)?\s*,\s*(-?[\d.]+)px/.exec(t);
      return m ? Number(m[1]) : NaN;
    };
    // 等动画真的挂上（有上限，避免慢机器上拿到空数组）
    let ys = [];
    let pill = null;
    for (let i = 0; i < 240; i++) {
      pill = host.querySelector(':scope > .liuli-sel-glass');
      const anims = pill && pill.getAnimations ? pill.getAnimations() : [];
      for (const anim of anims) {
        const frames = anim.effect && anim.effect.getKeyframes ? anim.effect.getKeyframes() : [];
        const got = frames.map(f => tyOf(f.transform)).filter(Number.isFinite);
        if (got.length) ys = got;
      }
      if (ys.length) break;
      await frame();
    }
    const st0 = window.__liuliSelectionGlass.state();
    const fromKeys = ys.length > 0;
    const start = fromKeys ? ys[0] : st0.y;
    const peak = fromKeys ? Math.max(...ys) : st0.peak;
    // 之后只等收敛，不再采样任何几何
    const started = performance.now();
    let waited = 0;
    for (let i = 0; i < 4000; i++) {
      await frame();
      waited++;
      const s = window.__liuliSelectionGlass.state();
      if (!s.running && i > 5) break;
      if (performance.now() - started > 6000) break;
    }
    var pillEl = host.querySelector(':scope > .liuli-sel-glass');
    var pr = pillEl.getBoundingClientRect();
    var rr = rows[4].getBoundingClientRect();
    var settled = window.__liuliSelectionGlass.state();
    return {
      target,
      start,
      peak,
      max: peak,
      peakSource: fromKeys ? 'keyframes' : 'state.peak',
      keyframeCount: ys.length,
      end: settled.y,
      frames: waited,
      running: settled.running,
      settledTop: pr.top,
      rowTop: rr.top
    };
  });
  assert.equal(spring.running, false, '弹簧应已收敛');
  assert.ok(Math.abs(spring.settledTop - spring.rowTop) < 1, '收敛后应贴齐新选中行');
  assert.ok(spring.start < spring.target - 100, '起点应是旧行位置，实际 ' + spring.start);
  assert.ok(spring.max > spring.target + 2, '应有过冲（Q 弹），最高 ' + spring.max + ' 目标 ' + spring.target);
  report.cases.push({ name: '弹簧切换 + 过冲', result: spring });

  // 纯滚动帧：不读任何 DOMRect，药丸靠 scrollTop 差值跟着走
  const scroll = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const host = document.querySelector('.recent-contact');
    const scroller = host.querySelector('.q-scroll-view');
    const rect = Element.prototype.getBoundingClientRect;
    let reads = 0;
    Element.prototype.getBoundingClientRect = function () { reads++; return rect.call(this); };
    const before = window.__liuliSelectionGlass.state().y;
    scroller.scrollTop = 96;
    scroller.dispatchEvent(new Event('scroll'));
    for (let i = 0; i < 5; i++) await frame();
    const during = window.__liuliSelectionGlass.state().y;
    const readsDuring = reads;
    reads = 0;
    await new Promise(r => setTimeout(r, 260));
    for (let i = 0; i < 3; i++) await frame();
    const afterSettle = window.__liuliSelectionGlass.state().y;
    const readsAfterSettle = reads;
    Element.prototype.getBoundingClientRect = rect;
    return { before, during, afterSettle, readsDuring, readsAfterSettle };
  });
  assert.equal(scroll.readsDuring, 0, '纯滚动帧不应读 DOMRect，实际 ' + scroll.readsDuring);
  assert.ok(Math.abs(scroll.before - scroll.during - 96) < 1, '药丸应跟着滚动走 96px，实际 ' + (scroll.before - scroll.during));
  assert.ok(Math.abs(scroll.before - scroll.afterSettle - 96) < 1, '停稳后位置应保持一致');
  assert.ok(scroll.readsAfterSettle > 0, '停稳后应重新量一次几何');
  report.cases.push({ name: '纯滚动零 DOMRect 读取', result: scroll });

  // 没有选中行：药丸隐藏；dispose：清理干净
  const cleanup = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const host = document.querySelector('.recent-contact');
    host.querySelector('.recent-contact-item--selected').classList.remove('recent-contact-item--selected');
    for (let i = 0; i < 3; i++) await frame();
    const hidden = host.querySelector(':scope > .liuli-sel-glass').style.display;
    window.__liuliSelectionGlass.dispose();
    return {
      hidden,
      pillAfterDispose: host.querySelector(':scope > .liuli-sel-glass'),
      bodyAttr: document.body.dataset.liuliSelGlass
    };
  });
  assert.equal(cleanup.hidden, 'none', '无选中行时药丸应隐藏');
  assert.equal(cleanup.pillAfterDispose, null, 'dispose 应移除药丸');
  assert.equal(cleanup.bodyAttr, undefined, 'dispose 应清掉 body 标记');
  report.cases.push({ name: '隐藏与 dispose', result: cleanup });

  const variants = await page.evaluate(async () => {
    const settle = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const host = document.querySelector('.recent-contact');
    const inner = host.querySelector('.viewport-list__inner');
    const row = inner.children[2];
    row.classList.add('recent-contact-item--selected');
    window.__liuliSelectionGlass.apply({ enabled: true });
    await settle();
    const pill = host.querySelector('.liuli-sel-glass');
    inner.hidden = true;
    await settle();
    const hidden = [pill.style.display, row.hasAttribute('data-liuli-sel-row')];
    inner.hidden = false;
    await settle();
    const restored = pill.style.display;
    const measure = document.createElement('div');
    measure.className = 'viewport-list__measure';
    measure.style.position = 'fixed';
    const copy = row.cloneNode(true);
    copy.removeAttribute('data-liuli-sel-row');
    measure.append(copy);
    inner.before(measure);
    inner.className = 'fixture-list';
    row.classList.remove('recent-contact-item--selected');
    row.setAttribute('aria-selected', 'true');
    await settle();
    const aligned = Math.abs(pill.getBoundingClientRect().top - row.getBoundingClientRect().top) < 1;
    return { hidden, restored, aligned, marked: [row.hasAttribute('data-liuli-sel-row'), copy.hasAttribute('data-liuli-sel-row')] };
  });
  assert.deepEqual(variants, { hidden: ['none', false], restored: '', aligned: true, marked: [true, false] });
  assert.deepEqual(errors, []);
  report.cases.push({ name: '宿主隐藏与列表结构变体', result: variants });

  // 减少动效：切换时直接到位，不走弹簧
  const calm = await browser.newContext({ viewport: { width: 400, height: 660 }, reducedMotion: 'reduce' });
  const calmPage = await calm.newPage();
  await calmPage.setContent(fixture);
  const snap = await calmPage.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    window.__liuliSelectionGlass.apply({ enabled: true });
    for (let i = 0; i < 3; i++) await frame();
    const host = document.querySelector('.recent-contact');
    const rows = [...host.querySelectorAll('.recent-contact-item')];
    rows[1].classList.remove('recent-contact-item--selected');
    rows[3].classList.add('recent-contact-item--selected');
    await frame();
    await frame();
    const s = window.__liuliSelectionGlass.state();
    const pill = host.querySelector(':scope > .liuli-sel-glass');
    return { running: s.running, top: pill.getBoundingClientRect().top, rowTop: rows[3].getBoundingClientRect().top };
  });
  assert.equal(snap.running, false, '减少动效时不应启动弹簧');
  assert.ok(Math.abs(snap.top - snap.rowTop) < 1, '减少动效时应直接到位');
  report.cases.push({ name: '减少动效直接到位', result: snap });

  report.passed = true;
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, spring, scroll }, null, 2));
  await browser.close();
})().catch(async error => {
  report.error = String(error && error.message ? error.message : error);
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.error(report.error);
  if (browser) await browser.close();
  process.exit(1);
});
