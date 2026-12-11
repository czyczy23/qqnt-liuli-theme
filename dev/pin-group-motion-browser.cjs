'use strict';
// The QQ fold control owns input and row visibility. The theme follows the DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[4] || path.join(root, 'out/pins-final/native'));
const css = ['typography', 'layout', 'lists', 'pin-groups', 'selection-glass']
  .map(name => fs.readFileSync(path.join(root, 'assets', name + '.css'), 'utf8')).join('\n');
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<!doctype html><style>' + css + '</style><style>' +
      '.recent-contact{position:relative;width:280px}.q-scroll-view{height:320px;overflow:auto;overflow-anchor:none}' +
      '.recent-contact-item{height:64px;box-sizing:border-box}[hidden]{display:none!important}' +
      '</style><section class="recent-contact"><div class="list-toggler"><div class="q-scroll-view">' +
      '<div style="height:40px"></div><div id="top" class="viewport-list__placeholder"></div><div class="viewport-list__inner">' +
      ['a','b','c'].map(id => '<div id="' + id + '" class="recent-contact-item recent-contact-item--top"><span class="secondary-info">12:34</span></div>').join('') +
      '<button>折叠置顶聊天</button><div class="recent-contact-item"></div></div>' +
      '<div class="viewport-list__placeholder" style="height:1200px"></div></div></div></section>');
    await page.evaluate(() => {
      window.pins = [...document.querySelectorAll('.recent-contact-item--top')];
      window.scroller = document.querySelector('.q-scroll-view');
      window.inner = document.querySelector('.viewport-list__inner');
      window.button = inner.querySelector('button');
      window.clicks = [];
      window.bubbled = 0;
      window.configWrites = 0;
      window.scrollWrites = 0;
      window.mode = 'hide';
      window.folded = false;
      button.addEventListener('click', event => {
        clicks.push([event.isTrusted, event.defaultPrevented]);
        folded = !folded;
        if (mode === 'hide') pins.forEach(row => { row.hidden = folded; });
        else if (folded) pins.forEach(row => row.remove());
        else button.before(...pins);
        button.textContent = folded ? '展开置顶聊天' : '折叠置顶聊天';
      });
      document.addEventListener('click', () => { bubbled++; });
      scroller.scrollTop = 12;
      const scroll = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
      Object.defineProperty(scroller, 'scrollTop', {
        get() { return scroll.get.call(this); },
        set(value) { scrollWrites++; scroll.set.call(this, value); }
      });
    });
    for (const script of ['pin-groups', 'selection-glass', 'side-pane-motion', 'switch-motion-guard']) {
      await page.addScriptTag({ path: path.join(root, 'renderer', script + '.js') });
    }
    await page.evaluate(() => window.__liuliPinGroups.apply({ group: true }));
    const state = () => page.evaluate(() => ({
      roles: pins.map(row => row.getAttribute('data-liuli-pin')),
      surface: !!document.querySelector('.liuli-pin-surface'),
      oldHeader: document.querySelectorAll('.liuli-pin-heading,[data-liuli-pin-collapsed]').length,
      scrollTop: scroller.scrollTop, configWrites, scrollWrites
    }));
    const expected = (roles, surface) => ({ roles, surface, oldHeader: 0, scrollTop: 12, configWrites: 0, scrollWrites: 0 });
    await settle(page);
    assert.deepEqual(await state(), expected(['first','mid','last'], true));
    await page.evaluate(() => { pins[0].hidden = true; pins[2].style.visibility = 'hidden'; });
    await settle(page);
    assert.deepEqual(await state(), expected([null,'single',null], true));
    const visible = await page.evaluate(() => {
      const row = pins[1], surface = document.querySelector('.liuli-pin-surface');
      return {
        pin: getComputedStyle(row.querySelector('.secondary-info'), '::after').display,
        radius: getComputedStyle(row).borderRadius,
        bottom: surface.getBoundingClientRect().bottom === row.getBoundingClientRect().bottom
      };
    });
    assert.deepEqual(visible, { pin: 'block', radius: '12px', bottom: true });
    await page.evaluate(() => { pins[0].hidden = false; pins[2].style.visibility = ''; });
    const cssCases = ['recent-contact-item--selected','recent-contact-item--active','active','aria-selected'];
    for (const selected of cssCases) {
      const states = await page.evaluate(selected => {
        const row = pins[1];
        if (selected === 'aria-selected') row.setAttribute(selected, 'true');
        else row.classList.add(selected);
        const pseudo = () => { const style = getComputedStyle(row, '::before'); return [style.display, style.position, style.backgroundColor]; };
        const fallback = pseudo();
        row.dataset.liuliSelRow = '1';
        const glass = pseudo();
        delete row.dataset.liuliSelRow;
        const restored = pseudo();
        if (selected === 'aria-selected') row.removeAttribute(selected);
        else row.classList.remove(selected);
        return { fallback, glass, restored, ordinary: pseudo() };
      }, selected);
      assert.deepEqual(states.fallback, ['block','absolute','rgb(255, 176, 202)'], selected);
      assert.equal(states.glass[0], 'none', selected);
      assert.deepEqual(states.restored, states.fallback, selected);
      assert.equal(states.ordinary[0], 'none', selected);
    }
    const samples = [];
    async function checkPill(label, id) {
      await settle(page);
      const result = await page.evaluate(() => {
        const pill = document.querySelector('.liuli-sel-glass');
        const row = document.querySelector('[data-liuli-sel-row]');
        const surface = document.querySelector('.liuli-pin-surface');
        const box = el => el.getBoundingClientRect();
        return { owner: row?.id || null, visible: !!pill?.checkVisibility({visibilityProperty:true}),
          gaps: row && pill ? ['top','left','bottom','right'].map(k => box(pill)[k] - box(row)[k]) : null,
          aboveSurface: !surface || !pill || !!(surface.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING),
          clip: pill?.style.clipPath };
      });
      samples.push({label,...result});
      assert.equal(result.owner, id, label + ': ' + JSON.stringify(result));
      assert.equal(result.visible, !!id, label);
      if (id) { assert.deepEqual(result.gaps, [0,0,0,0], label); assert.ok(result.aboveSurface, label); }
    }
    await page.evaluate(() => {
      window.ordinary = button.nextElementSibling;
      ordinary.id = 'ordinary';
      pins[1].setAttribute('aria-selected','true');
      window.__liuliSelectionGlass.apply({enabled:true});
    });
    await checkPill('pinned selection', 'b');
    await page.evaluate(() => { pins[1].removeAttribute('aria-selected'); ordinary.classList.add('active'); });
    await checkPill('pinned to ordinary', 'ordinary');
    await page.evaluate(() => { ordinary.classList.remove('active'); pins[1].setAttribute('aria-selected','true'); });
    await checkPill('ordinary to pinned', 'b');
    // Scroll via the native setter to distinguish fixture scrolls from theme writes.
    await page.evaluate(() => Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop').set.call(scroller,48));
    await checkPill('scroll with pin selected', 'b');
    await page.evaluate(() => Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop').set.call(scroller,12));
    // Virtualizers may retain a selected copy in an overflow-clipped viewport.
    await page.evaluate(() => {
      window.ghostList = document.createElement('div'); ghostList.className = 'q-scroll-view';
      ghostList.style.cssText = 'position:absolute;top:0;height:28px;width:100%;overflow:hidden';
      const copy = pins[1].cloneNode(true); copy.id = 'ghost'; copy.removeAttribute('data-liuli-sel-row');
      copy.style.transform = 'translateY(10px)'; ghostList.append(copy); scroller.before(ghostList);
    });
    const clippingProbe = await page.evaluate(() => {
      const fraction = (row, clip) => {
        const box = row.getBoundingClientRect(), bounds = clip.getBoundingClientRect();
        return Math.max(0, Math.min(box.bottom, bounds.bottom) - Math.max(box.top, bounds.top)) / box.height;
      };
      return { duplicate: fraction(document.querySelector('#ghost'), ghostList), visiblePinned: fraction(pins[1], scroller) };
    });
    assert(clippingProbe.duplicate > 0 && clippingProbe.duplicate < 1, 'Duplicate must be partly overflow-clipped');
    assert(clippingProbe.visiblePinned > 0.99, 'Current pinned selection must be fully visible');
    await checkPill('partially clipped duplicate before visible pinned selection', 'b');
    await page.evaluate(() => ghostList.remove());
    for (const action of ['click', 'keyboard']) {
      await page.evaluate(mode => { window.mode = mode; }, action === 'click' ? 'hide' : 'remove');
      const activate = () => action === 'click' ? page.getByRole('button').click() : page.getByRole('button').press('Enter');
      await activate(); await settle(page);
      assert.deepEqual(await state(), expected([null,null,null], false));
      await checkPill('native fold: ' + action, null);
      await activate(); await settle(page);
      assert.deepEqual(await state(), expected(['first','mid','last'], true));
      await checkPill('native unfold: ' + action, 'b');
    }
    await page.evaluate(() => { pins[1].removeAttribute('aria-selected'); pins[0].classList.add('active'); });
    await checkPill('select before recycle', 'a');
    assert.deepEqual(await page.evaluate(() => [clicks, bubbled]), [Array(4).fill([true,false]), 4]);
    await page.evaluate(() => { pins[0].remove(); pins[0].classList.remove('recent-contact-item--top'); inner.append(pins[0]); });
    await settle(page);
    assert.deepEqual(await state(), expected([null,'first','last'], true));
    await page.evaluate(() => { pins[0].dataset.contactId = 'reused-ordinary'; pins[0].classList.remove('active'); ordinary.classList.add('active'); });
    await checkPill('recycled pin no longer selected', 'ordinary');
    // Clearing before the observer fires must restore a row already detached for reuse.
    await page.evaluate(() => { pins[1].remove(); window.__liuliPinGroups.clear(); });
    assert.deepEqual(await state(), expected([null,null,null], false));
    assert.deepEqual(errors, []);
    const report = { nativeTrustedClicks: 4, bubbled: 4, scrollTop: 12, themeScrollWrites: 0,
      configWrites: 0, pillSamples: samples, selectedFallbacks: cssCases, recycledRowsClean: true, pageErrors: errors };
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
