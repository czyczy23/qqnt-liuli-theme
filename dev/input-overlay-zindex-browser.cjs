'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const renderer = read('renderer/index.js');
const first = renderer.indexOf('  const ICON_EMOJI =');
const last = renderer.indexOf('  function isImageOnlyContent(', first);
assert(first >= 0 && last > first, 'Missing production input overlay code');

const input = `<div class="chat-input-area">
  <div class="chat-func-bar"><div class="func-bar-native"><div class="bar-icon">
    <button class="icon-item" aria-label="表情">表情</button>
  </div></div></div>
  <div class="msg-input">Editor</div><div class="forward-ops" hidden>Forward</div>
</div>`;

// QQ 9.9.36-53644 native rules and stacking values, with a compact chat layout.
const nativeCss = `
  :root {
    --z-index-ctx: 4000;
    --z-index-ctx-lower: 3999;
    --z-index-ctx-higher: 4010;
    --z-index-dialog: 5000;
    --z-index-max: 9999;
  }
  body { margin: 0; }
  #app { height: 100vh; overflow: hidden; }
  .aio { position: relative; height: 100vh; overflow: clip; }
  .group-chat { position: relative; display: flex; flex-direction: column; justify-content: flex-end; height: 100%; }
  .chat-msg-area { position: absolute; inset: 0; }
  .chat-input-area { position: absolute; bottom: 0; width: 100%; }
  .msg-input { position: relative; }
  .q-context-menu__overlay { position: fixed; inset: 0; z-index: 9999; pointer-events: none; }
  .q-context-menu, .q-context-sub-menu__container { position: fixed; pointer-events: auto; }
  .q-pulldown-menu { position: relative; z-index: inherit; }
  .q-pulldown-menu .q-pulldown-menu-wrapper { position: absolute; z-index: 6; }
  .bar-more-menu-inner { z-index: calc(var(--z-index-ctx) + 2); }
  .expression-panel { position: absolute; }
  .expression-panel-inner { position: absolute; z-index: var(--z-index-ctx-lower); }
  .q-menu { position: fixed; z-index: var(--z-index-max); }
  .q-popup { position: fixed; z-index: 5000; }
`;

const surfaces = [
  { name: 'group-avatar context menu', host: '#app', outer: 'q-context-menu__overlay', surface: 'q-context-menu aio-right-click-menu', level: 'var(--z-index-ctx)' },
  { name: 'nested context submenu', host: '#app', outer: 'q-context-menu is-pure', outerLevel: 'var(--z-index-ctx)', surface: 'q-context-sub-menu__container', level: 'var(--z-index-ctx-higher)' },
  { name: 'body-teleported context menu', host: 'body', surface: 'q-context-menu', level: 'var(--z-index-ctx)' },
  { name: 'q-menu', host: '#app', surface: 'q-menu' },
  { name: 'q-popup', host: '#app', surface: 'q-popup' },
  { name: 'q-dialog', host: '#app', surface: 'q-dialog', level: 'var(--z-index-dialog)' },
  { name: 'input pulldown', host: '.chat-input-area', outer: 'q-pulldown-menu', surface: 'q-pulldown-menu-wrapper' },
  { name: 'expression panel', host: '.chat-input-area', outer: 'expression-panel', surface: 'expression-panel-inner' },
  { name: 'expanded toolbar dropdown', host: '.chat-func-bar', outer: 'bar-more-menu q-float-card', surface: 'bar-more-menu-inner q-context-menu', expanded: true }
];

async function center(locator) {
  const box = await locator.boundingBox();
  assert(box && box.width && box.height, 'Expected a visible input button');
  return [box.x + box.width / 2, box.y + box.height / 2];
}

async function verifySurface(page, surface, points) {
  const popup = await page.evaluateHandle(({ spec, points }) => {
    const host = document.querySelector(spec.host);
    // Insert first so a later overlay wins ties in the same stacking context.
    const container = document.createElement('div');
    host.prepend(container);
    if (spec.outer) container.className = spec.outer;
    if (spec.outerLevel) container.style.zIndex = spec.outerLevel;
    const element = spec.outer ? container.appendChild(document.createElement('div')) : container;
    element.className = spec.surface;
    if (spec.level) element.style.zIndex = spec.level;
    if (getComputedStyle(element).position === 'static') element.style.position = 'fixed';
    element.style.width = (points[1][0] - points[0][0] + 24) + 'px';
    element.style.height = '24px';
    // Shift the positioned surface to overlap both real input buttons.
    element.style.left = element.style.top = '0px';
    const rect = element.getBoundingClientRect();
    element.style.left = (points[0][0] - rect.left - 12) + 'px';
    element.style.top = (points[0][1] - rect.top - 12) + 'px';
    return element;
  }, { spec: surface, points });
  try {
    for (const [index, point] of points.entries()) {
      const result = await popup.evaluate((el, point) => {
        const hits = document.elementsFromPoint(...point);
        return {
          overlaps: hits.includes(el) && hits.some(hit => hit.closest('#liuli-input-overlay')),
          above: el.contains(hits[0]),
          top: hits[0]?.closest('button')?.id || hits[0]?.className
        };
      }, point);
      assert(result.overlaps, `${surface.name} must overlap input button ${index + 1}`);
      assert(result.above, `${surface.name} must receive hits over input button ${index + 1}, got ${result.top}`);
    }
  } finally {
    await popup.evaluate((el, hasOuter) => (hasOuter ? el.parentElement : el).remove(), !!surface.outer);
    await popup.dispose();
  }
}

async function verifyChat(context, hash, attrs) {
  const page = await context.newPage();
  try {
    await page.goto('http://liuli.test/' + hash);
    await page.setContent(`<!doctype html><style>${nativeCss}</style><body ${attrs} data-liuli-input-layout="float">
      <div id="app"><div class="global-container"><div class="aio"><div class="group-chat">
        <main class="chat-msg-area">Messages</main>${input}
      </div></div></div></div><div id="liuli-nav-handle"></div>
    </body>`);
    for (const file of ['input-bar.css', 'layout.css', 'layout-custom.css', 'integration.css']) {
      await page.addStyleTag({ content: read('assets/' + file) });
    }
    await page.addScriptTag({ content: read('renderer/layout-custom.js') });
    await page.addScriptTag({ content: `(() => {
      const { applyBar, nativeBarItem } = window.LiuliLayout;
      ${renderer.slice(first, last)}
      window.mountInputBar = mountInputBar;
    })();` });
    await page.evaluate(() => window.mountInputBar());

    const more = page.locator('#liuli-func-toggle');
    const emoji = page.locator('#liuli-emoji-btn');
    const overlay = page.locator('#liuli-input-overlay');
    await page.locator('.bar-icon .icon-item').evaluate(el => el.onclick = () => { window.emojiClicks = (window.emojiClicks || 0) + 1; });
    await emoji.click();
    assert.equal(await page.evaluate(() => window.emojiClicks), 1, 'Emoji proxy delegates the click to QQ');
    const box = await page.locator('.msg-input').boundingBox();
    const overlayBox = await overlay.boundingBox();
    assert.equal(overlayBox.x, Math.round(box.x + 6), 'Preserve viewport-relative horizontal position');
    assert.equal(overlayBox.y, Math.round(box.y + box.height - 34), 'Preserve viewport-relative vertical position');
    const points = await Promise.all([center(more), center(emoji)]);
    for (const surface of surfaces.filter(spec => !spec.expanded)) await verifySurface(page, surface, points);

    await more.click();
    assert.equal(await more.getAttribute('data-open'), '1');
    assert.equal(await page.locator('.chat-input-area').evaluate(el => getComputedStyle(el).zIndex), '40');
    await verifySurface(page, surfaces.find(spec => spec.expanded), points);
    await verifySurface(page, surfaces[0], points);
    await page.mouse.click(300, 250);
    assert.equal(await more.getAttribute('data-open'), '0');

    // This isolated mounting fixture supplies the page observer's state and geometry callback.
    await page.evaluate(() => {
      document.body.setAttribute('data-liuli-forward-visible', '');
      window.mountInputBar();
    });
    assert.equal(await overlay.isVisible(), false, 'Forward mode hides the overlay');
    await page.evaluate(() => {
      document.body.removeAttribute('data-liuli-forward-visible');
      window.mountInputBar();
    });
    assert.equal(await overlay.isVisible(), true);
    await page.evaluate(markup => {
      window.previousOverlay = document.getElementById('liuli-input-overlay');
      document.querySelector('.chat-input-area').outerHTML = markup;
      window.mountInputBar();
    }, input);
    assert.equal(await overlay.evaluate(el => el === window.previousOverlay), true, 'Reuse the overlay on composer replacement');
    assert.equal(await overlay.isVisible(), true);
    await page.evaluate(() => {
      document.body.dataset.liuliInputLayout = 'native';
      window.mountInputBar();
    });
    assert.equal(await overlay.isVisible(), false, 'Native input mode hides the overlay');
    console.log(`PASS ${hash} (${attrs}): native surfaces and hit testing, composer replacement, forward/native hiding`);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 960, height: 600 } });
    await context.route('http://liuli.test/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await verifyChat(context, '#/main/message', 'data-liuli-scope="main"');
    await verifyChat(context, '#/main/message', 'data-liuli-scope="main" data-liuli-video-wallpaper');
    await verifyChat(context, '#/chat', 'data-liuli-scope="aux" data-hash="#/chat"');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
