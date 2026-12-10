'use strict';
// 选中行被排序顶走（或整行元素被虚拟列表换掉、滑动途中被挪走）时，药丸必须跟到新位置。
// 隔离页，不连接正在运行的 QQ。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[4] || path.join(root, '../../output/playwright/selection-glass-reorder'));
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
.recent-contact-item--selected { background-color: rgb(1, 2, 3); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); }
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
  await page.evaluate(async () => {
    window.__liuliSelectionGlass.apply({ enabled: true });
    for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r));
  });

  // 1) 空闲时被排序顶走：同一个元素挪到列表末尾，选中项没变
  const idle = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const host = () => document.querySelector('.recent-contact');
    const inner = () => host().querySelector('.viewport-list__inner');
    const rows = () => [...inner().querySelectorAll('.recent-contact-item')];
    const selected = () => host().querySelector('.recent-contact-item--selected');
    const pill = () => host().querySelector(':scope > .liuli-sel-glass');
    const gap = () => { const p = pill(); const r = selected(); if (!p || !r) return null; return p.getBoundingClientRect().top - r.getBoundingClientRect().top; };
    const before = { gap: gap(), running: window.__liuliSelectionGlass.state().running, top: selected().getBoundingClientRect().top };
    inner().appendChild(selected());
    const samples = [];
    for (let i = 0; i < 8; i++) { await frame(); samples.push(gap()); }
    return { before, after: { gap: gap(), running: window.__liuliSelectionGlass.state().running, top: selected().getBoundingClientRect().top }, samples };
  });
  assert.equal(errors.length, 0, 'page errors: ' + errors.join(' | '));
  assert.ok(Math.abs(idle.before.gap) < 1, '初始药丸应贴齐选中行，实际 ' + idle.before.gap);
  assert.ok(idle.after.top - idle.before.top > 100, '选中行应真的移走了，位移 ' + (idle.after.top - idle.before.top));
  assert.ok(Math.abs(idle.after.gap) < 1, '排序瞬移后药丸必须跟到新位置，实际差 ' + idle.after.gap);
  assert.equal(idle.after.running, false, '排序瞬移不应触发新的弹簧');
  report.cases.push({ name: '空闲时排序瞬移', result: idle });

  // 2) 整行元素被虚拟列表换掉：同 id 的新元素插到别处
  const replaced = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const host = () => document.querySelector('.recent-contact');
    const inner = () => host().querySelector('.viewport-list__inner');
    const rows = () => [...inner().querySelectorAll('.recent-contact-item')];
    const selected = () => host().querySelector('.recent-contact-item--selected');
    const pill = () => host().querySelector(':scope > .liuli-sel-glass');
    const gap = () => { const p = pill(); const r = selected(); if (!p || !r) return null; return p.getBoundingClientRect().top - r.getBoundingClientRect().top; };
    const old = selected();
    const id = old.getAttribute('data-contact-id');
    const clone = document.createElement('div');
    clone.className = 'recent-contact-item recent-contact-item--selected';
    clone.setAttribute('data-contact-id', id);
    clone.textContent = old.textContent;
    old.remove();
    inner().insertBefore(clone, inner().children[4]);
    for (let i = 0; i < 4; i++) await frame();
    return { gap: gap(), running: window.__liuliSelectionGlass.state().running, id: selected().getAttribute('data-contact-id') };
  });
  assert.equal(replaced.id, 'row-1', '选中项应仍是原来那一行');
  assert.ok(Math.abs(replaced.gap) < 1, '整行元素被替换后药丸必须跟到新位置，实际差 ' + replaced.gap);
  assert.equal(replaced.running, false, '元素替换不应触发弹簧');
  report.cases.push({ name: '整行元素被替换', result: replaced });

  // 3) 滑动途中换位：弹簧正在飞，选中行被挪走
  const midFlight = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const host = () => document.querySelector('.recent-contact');
    const inner = () => host().querySelector('.viewport-list__inner');
    const rows = () => [...inner().querySelectorAll('.recent-contact-item')];
    const selected = () => host().querySelector('.recent-contact-item--selected');
    const pill = () => host().querySelector(':scope > .liuli-sel-glass');
    const gap = () => { const p = pill(); const r = selected(); if (!p || !r) return null; return p.getBoundingClientRect().top - r.getBoundingClientRect().top; };
    const all = rows();
    const cur = selected();
    const far = all[all.length - 1] === cur ? all[0] : all[all.length - 1];
    cur.classList.remove('recent-contact-item--selected');
    far.classList.add('recent-contact-item--selected');
    await frame(); await frame();
    const running = window.__liuliSelectionGlass.state().running;
    inner().insertBefore(selected(), inner().children[0]);
    const samples = [];
    let caughtAt = -1;
    for (let i = 0; i < 14; i++) {
      await frame();
      const d = gap();
      samples.push(d);
      if (caughtAt < 0 && Math.abs(d) < 1) caughtAt = i;
    }
    const after = samples.slice(caughtAt < 0 ? samples.length : caughtAt).map(v => Math.abs(v === null ? 0 : v));
    return { running, samples, caughtAt, settled: gap(), stillRunning: window.__liuliSelectionGlass.state().running, maxAfterCatch: Math.max(...after) };
  });
  assert.equal(midFlight.running, true, '换位前弹簧应在跑');
  assert.ok(midFlight.caughtAt >= 0, '途中换位后药丸必须回到选中行，实际差 ' + midFlight.settled);
  assert.ok(midFlight.caughtAt <= 3, '药丸应在 3 帧内跟上，实际用了 ' + midFlight.caughtAt + ' 帧');
  assert.ok(Math.abs(midFlight.settled) < 1, '途中换位后药丸必须落到新位置，实际差 ' + midFlight.settled);
  assert.equal(midFlight.stillRunning, false, '途中换位应取消弹簧而不是继续飞向旧目标');
  assert.ok(midFlight.maxAfterCatch < 3, '跟上以后不应再弹，最大偏差 ' + midFlight.maxAfterCatch.toFixed(2));
  report.cases.push({ name: '滑动途中换位', result: midFlight });

  // 4) 纯滚动仍然零 DOMRect 读取
  const scroll = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const host = () => document.querySelector('.recent-contact');
    const inner = () => host().querySelector('.viewport-list__inner');
    const rows = () => [...inner().querySelectorAll('.recent-contact-item')];
    const selected = () => host().querySelector('.recent-contact-item--selected');
    const pill = () => host().querySelector(':scope > .liuli-sel-glass');
    const gap = () => { const p = pill(); const r = selected(); if (!p || !r) return null; return p.getBoundingClientRect().top - r.getBoundingClientRect().top; };
    const scroller = host().querySelector('.q-scroll-view');
    const rect = Element.prototype.getBoundingClientRect;
    let reads = 0;
    Element.prototype.getBoundingClientRect = function () { reads++; return rect.call(this); };
    const before = window.__liuliSelectionGlass.state().y;
    scroller.scrollTop = 96;
    scroller.dispatchEvent(new Event('scroll'));
    for (let i = 0; i < 5; i++) await frame();
    const readsDuring = reads;
    const during = window.__liuliSelectionGlass.state().y;
    Element.prototype.getBoundingClientRect = rect;
    return { before, during, readsDuring };
  });
  assert.equal(scroll.readsDuring, 0, '纯滚动帧不应读 DOMRect，实际 ' + scroll.readsDuring);
  assert.ok(Math.abs(scroll.before - scroll.during - 96) < 1, '药丸应跟着滚动走 96px，实际 ' + (scroll.before - scroll.during));
  report.cases.push({ name: '纯滚动零 DOMRect', result: scroll });

  report.passed = true;
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: true, cases: report.cases.map(c => c.name) }, null, 1));
  await browser.close();
})().catch(async error => {
  report.error = String(error && error.message ? error.message : error);
  try { fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); } catch (e) {}
  console.error(report.error);
  if (browser) await browser.close();
  process.exit(1);
});
