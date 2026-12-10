'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

const root = path.resolve(__dirname, '..');
const pinCss = fs.readFileSync(path.join(root, 'assets/pin-groups.css'), 'utf8');
const pinScript = path.join(root, 'renderer/pin-groups.js');
const offsets = [1, 29, 80, 119, 150, 400, 219, 2, 0];
const fixture = `<!doctype html><style>${pinCss}
  body { margin: 0; }
  .recent-contact { position: relative; width: 280px; overflow: hidden; }
  .contact-top-bar { height: 38.5px; }
  .q-scroll-view { height: 140px; overflow: auto; }
  .viewport-list__placeholder { height: 0; }
  .recent-contact-item { position: relative; height: 64px; margin: 0 6px; }
</style><section class="recent-contact"><div class="contact-top-bar">Search</div>
  <div class="list-toggler"><div class="q-scroll-view"><div class="viewport-list">
    <div id="top" class="viewport-list__placeholder"></div><div class="viewport-list__inner">
      <div class="recent-contact-item recent-contact-item--top" data-contact-id="a">A</div>
      <div class="recent-contact-item recent-contact-item--top" data-contact-id="b">B</div>
      <div class="recent-contact-item recent-contact-item--top" data-contact-id="c">C</div>
      <div class="recent-contact-item" data-contact-id="d">D</div>
    </div><div class="viewport-list__placeholder" style="height: 800px"></div>
  </div></div></div>
</section>`;

async function exercisePins(browser, script, scales, baseline = false) {
  const page = await browser.newPage({ deviceScaleFactor: scales.dpi, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.setContent(fixture);
    await page.addStyleTag({ content: `.recent-contact { zoom: ${scales.zoom}; }` });
    await page.addScriptTag({ path: script });
    await page.evaluate(async () => {
      const host = document.querySelector('.recent-contact');
      const scroller = host.querySelector('.q-scroll-view');
      const inner = host.querySelector('.viewport-list__inner');
      const rect = Element.prototype.getBoundingClientRect;
      let reads = 0;
      Element.prototype.getBoundingClientRect = function () { reads++; return rect.call(this); };
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const settle = async () => { for (let i = 0; i < 3; i++) await frame(); };
      const state = () => {
        const surface = host.querySelector('.liuli-pin-surface');
        const pins = [...inner.querySelectorAll('[data-liuli-pin]')];
        const first = pins[0];
        const rows = pins.map(row => rect.call(row)).filter(row => row.height);
        const viewport = rect.call(scroller);
        const parent = rect.call(host);
        const firstRole = first?.getAttribute('data-liuli-pin');
        const lastRole = pins.at(-1)?.getAttribute('data-liuli-pin');
        const hasHeader = firstRole === 'first' || firstRole === 'single';
        const collapsed = host.hasAttribute('data-liuli-pin-collapsed');
        // 收起态的底板贴在第一条非置顶行上方（28 标题 + 8 底边），不再跟置顶组。
        const plain = collapsed ? [...inner.children].find(row => !row.classList.contains('recent-contact-item--top')) : null;
        const plainRect = plain ? rect.call(plain) : null;
        const anchored = !!plainRect && plainRect.height > 0;
        const baseRect = anchored ? plainRect : rows[0];
        const firstTop = collapsed ? (anchored ? plainRect.top - 28 : viewport.top) : rows[0]?.top - (hasHeader ? 28 : 0);
        const lastBottom = collapsed ? firstTop + 36 : rows.at(-1)?.bottom;
        const top = Math.max(firstTop, viewport.top);
        const bottom = Math.min(lastBottom, viewport.bottom);
        const roundTop = collapsed ? true : hasHeader && firstTop >= viewport.top;
        const roundBottom = collapsed ? true : (lastRole === 'last' || lastRole === 'single') && lastBottom <= viewport.bottom;
        const geometry = ['left', 'top', 'width', 'height'].map(name => parseFloat(surface?.style[name]));
        const radius = surface && ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']
          .map(corner => parseFloat(surface.style[`border${corner}Radius`]));
        return {
          reads, visible: surface?.style.display === 'block', expectedVisible: bottom > top,
          geometry, expectedGeometry: [baseRect?.left - parent.left, top - parent.top, baseRect?.width, bottom - top],
          radius, expectedRadius: [roundTop, roundTop, roundBottom, roundBottom].map(round => round ? 12 : 0),
          firstRole, count: first?.getAttribute('data-liuli-pin-count')
        };
      };
      window.pinTest = {
        state, settle, reset: () => { reads = 0; },
        async scroll(top) {
          reads = 0;
          const scrolled = new Promise(resolve => scroller.addEventListener('scroll', resolve, { once: true }));
          scroller.scrollTop = top;
          await scrolled;
          await settle();
          return state();
        }
      };
      window.__liuliPinGroups.apply({ group: true });
      await settle();
    });
    const assertGeometry = sample => {
      assert.equal(sample.visible, sample.expectedVisible, JSON.stringify(sample));
      if (!sample.visible) return;
      assert.deepEqual(sample.radius, sample.expectedRadius, JSON.stringify(sample));
      for (const [i, actual] of sample.geometry.entries()) {
        assert(Math.abs(actual - sample.expectedGeometry[i]) < 0.001, JSON.stringify(sample));
      }
    };
    const reads = [];
    for (const offset of offsets) {
      const sample = await page.evaluate(offset => pinTest.scroll(offset), offset);
      assertGeometry(sample);
      reads.push(sample.reads);
    }
    if (!baseline) {
      assert.deepEqual(reads, offsets.map(() => 0), 'Pure scroll frames must not measure DOMRects');
      const changed = async change => {
        await page.evaluate(() => pinTest.reset());
        await page.evaluate(change);
        const sample = await page.evaluate(async () => {
          await pinTest.settle();
          // 收起时 pin-groups.js 会二分定位分组边界，期间带 data-liuli-pin-seeking。
          const host = document.querySelector('.recent-contact');
          for (let i = 0; i < 240 && host.hasAttribute('data-liuli-pin-seeking'); i++) {
            await new Promise(resolve => requestAnimationFrame(resolve));
          }
          await pinTest.settle();
          return pinTest.state();
        });
        assert(sample.reads > 0, 'Geometry change did not invalidate the scroll anchor');
        assertGeometry(sample);
        return sample;
      };
      assert.equal((await changed(() => { document.querySelector('#top').style.height = '16px'; })).firstRole, 'mid');
      assert.equal((await changed(() => { document.querySelector('#top').style.height = '0'; })).firstRole, 'first');
      assert.equal((await changed(() => { document.querySelector('[data-contact-id=b]').dataset.contactId = 'a'; })).count, '2');
      assert.equal((await changed(() => { document.querySelector('[data-contact-id=c]').remove(); })).count, '1');
      assert.equal((await changed(() => {
        const row = document.querySelector('[data-contact-id=d]');
        row.classList.add('recent-contact-item--top');
      })).count, '2+');
      await changed(() => { document.querySelector('.contact-top-bar').style.height = '53px'; });
      await changed(() => window.__liuliPinGroups.apply({ collapsed: true }));
      assertGeometry(await page.evaluate(() => pinTest.scroll(200)));
      const backToTop = await page.evaluate(() => pinTest.scroll(0));
      assertGeometry(backToTop);
      // 收起态由守卫把 scrollTop 夹在「标题贴顶」的位置，重新量一次几何是必要的。
      assert(backToTop.reads > 0, 'The collapsed scroll guard must re-measure the pinned boundary');
      await page.evaluate(() => document.querySelector('.liuli-pin-surface').remove());
      const repainted = await page.evaluate(() => pinTest.scroll(2));
      assert(repainted.reads > 0, 'A disconnected paint node must trigger exact measurement');
      assertGeometry(repainted);
      await changed(() => { document.querySelector('.recent-contact').style.transform = 'scaleY(1.5)'; });
      const transformed = await page.evaluate(() => pinTest.scroll(5));
      assert(transformed.reads > 0, 'A scaled scroll axis must fall back to exact measurement');
      assertGeometry(transformed);
    }
    assert.deepEqual(errors, []);
    return reads;
  } finally {
    await page.close();
  }
}

async function exerciseWallpaper(browser) {
  const page = await browser.newPage();
  try {
    const start = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time: start });
    await page.clock.pauseAt(new Date(start.getTime() + 1000));
    await page.route('http://fixture.test/', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><style>.q-scroll-view { height: 80px; overflow: auto; }
        .tall { height: 800px; }</style><body data-liuli-scope="main"><div id="app">
        <div class="recent-contact"><div id="contacts" class="q-scroll-view"><div class="tall"></div></div></div>
        <div class="chat-msg-area"><div id="chat" class="q-scroll-view"><div class="tall"></div></div></div>
        <div id="unrelated" class="q-scroll-view"><div class="tall"></div></div></div>`
    }));
    await page.goto('http://fixture.test/');
    await page.evaluate(async () => {
      // The existing wallpaper regression exercises decoding. Use a playback
      // stub here to make pause counts and the two scrollers' shared timer exact.
      const playing = new WeakSet();
      window.plays = 0;
      Object.defineProperty(HTMLMediaElement.prototype, 'paused', { get() { return !playing.has(this); } });
      HTMLMediaElement.prototype.play = function () { playing.add(this); plays++; return Promise.resolve(); };
      HTMLMediaElement.prototype.pause = function () { playing.delete(this); };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('liuli-wallpaper-media', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('videos');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('videos', 'readwrite');
          tx.objectStore('videos').put(new Blob(['fixture'], { type: 'video/webm' }), 'test');
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });
    await page.addScriptTag({ path: path.join(root, 'renderer/video-wallpaper.js') });
    await page.evaluate(() => LiuliVideoWallpaper.apply({ kind: 'video', videoId: 'test' }));
    const playback = () => page.evaluate(() => [document.querySelector('video').paused, plays]);
    const scroll = id => page.locator('#' + id).evaluate(node => new Promise(resolve => {
      node.addEventListener('scroll', event => resolve(event.isTrusted), { once: true });
      node.scrollTop += 16;
    }));
    assert.equal(await scroll('unrelated'), true);
    await page.locator('#contacts').dispatchEvent('scroll');
    assert.deepEqual(await playback(), [false, 1]);
    assert.equal(await scroll('contacts'), true);
    assert.deepEqual(await playback(), [true, 1], 'The native left-list scroll must pause the wallpaper');
    await page.clock.runFor(125);
    assert.equal(await scroll('chat'), true);
    await page.clock.runFor(120);
    assert.deepEqual(await playback(), [true, 1], 'Both panes must extend the same pause');
    await page.clock.runFor(110);
    assert.deepEqual(await playback(), [false, 2], 'Video should resume once after both panes are idle');
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  try {
    const samples = [];
    for (const scales of [{ dpi: 1, zoom: 1 }, { dpi: 1.25, zoom: 1 }, { dpi: 2, zoom: 1.2 }]) {
      const before = process.argv[4] && await exercisePins(browser, process.argv[4], scales, true);
      const after = await exercisePins(browser, pinScript, scales);
      samples.push({ ...scales, before, after });
    }
    await exerciseWallpaper(browser);
    console.log(JSON.stringify({ offsets, samples, wallpaper: 'passed' }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
