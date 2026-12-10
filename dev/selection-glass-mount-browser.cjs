'use strict';
// Launch an isolated browser with the theme's settings entry and contact list.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const output = path.resolve(process.argv[4] || 'out/selection-mount');
const root = path.resolve(process.argv[5] || path.join(__dirname, '..'));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = read('renderer/index.js');
const start = index.indexOf('  function llSelectionGlassWanted()');
const entry = start < 0 ? index.indexOf('  function llApplySelectionGlass()') : start;
const end = index.indexOf('  function llSyncSettingDependencies()', entry);
assert(entry >= 0 && end > entry, 'Cannot load selection settings entry');
fs.mkdirSync(output, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[3] || undefined });
  const errors = [];
  const observations = [];
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 320 }, reducedMotion: 'reduce' });
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<style>body{margin:0;background:#33515d;color:white;font:16px sans-serif;--ll-brand-rgb:52,205,218}.recent-contact{height:300px;position:relative}.q-scroll-view{height:200px;overflow:auto;position:relative;z-index:1}.recent-contact-item{box-sizing:border-box;height:52px;padding:14px}.recent-contact-item[aria-selected="true"]{background:rgb(63,109,126)}.viewport-list__measure{position:fixed;left:-9999px}</style><section class="recent-contact"><div class="q-scroll-view" hidden><div class="viewport-list__inner"></div></div><div class="q-scroll-view" id="list"><div class="viewport-list__inner" id="rows"></div></div></section>');
    await page.addStyleTag({ content: read('assets/selection-glass.css') });
    await page.addScriptTag({ content: read('renderer/liquid-glass.js') });
    await page.addScriptTag({ content: read('renderer/selection-glass.js') });
    await page.addScriptTag({ content: 'const llModeCfg={liquidGlass:true};' + index.slice(entry, end) });
    const observe = () => page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const pill = document.querySelector('.liuli-sel-glass');
      const row = document.querySelector('#rows [aria-selected="true"]');
      const visible = Boolean(pill && pill.checkVisibility({ visibilityProperty: true }));
      return { visible, gap: visible && row ? Math.round(pill.getBoundingClientRect().top - row.getBoundingClientRect().top) : null,
        rowBackground: row && getComputedStyle(row).backgroundColor };
    });
    await page.evaluate(() => llApplySelectionGlass());
    await page.evaluate(() => {
      const rows = document.querySelector('#rows');
      for (let i = 0; i < 12; i++) {
        const row = document.createElement('div');
        row.className = 'recent-contact-item';
        row.textContent = 'Contact ' + (i + 1);
        if (i === 1) row.setAttribute('aria-selected', 'true');
        rows.appendChild(row);
      }
    });
    observations.push({ scenario: 'late rows after an empty mount', ...await observe() });
    await page.evaluate(() => {
      const other = document.querySelector('[hidden] .viewport-list__inner');
      const copy = document.querySelector('#rows [aria-selected]').cloneNode(true);
      copy.classList.add('recent-contact-item--selected');
      other.appendChild(copy);
      llApplySelectionGlass();
    });
    observations.push({ scenario: 'selected row in second list; first list hidden', ...await observe() });
    await page.evaluate(() => { document.querySelector('#list').scrollTop = 40; });
    observations.push({ scenario: 'second list scrolls', ...await observe() });
    await page.screenshot({ path: path.join(output, 'isolated-list.png') });
    await page.evaluate(() => { llModeCfg.liquidGlass = false; llApplySelectionGlass(); });
    observations.push({ scenario: 'glass disabled; original selection restored', ...await observe() });
    fs.writeFileSync(path.join(output, 'mount.json'), JSON.stringify({ observations, errors }, null, 2));
    console.log(JSON.stringify({ observations, errors }));
    assert.deepEqual(errors, []);
    for (const item of observations.slice(0, 3)) {
      assert.equal(item.visible, true, item.scenario);
      assert.equal(item.gap, 0, item.scenario);
      assert.equal(item.rowBackground, 'rgba(0, 0, 0, 0)', item.scenario);
    }
    assert.equal(observations[3].visible, false);
    assert.equal(observations[3].rowBackground, 'rgb(63, 109, 126)');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
