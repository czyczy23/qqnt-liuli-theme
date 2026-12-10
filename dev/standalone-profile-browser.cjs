'use strict';
// Local Chromium + about:blank iframe regression. Does not connect to QQ.
// node dev/standalone-profile-browser.cjs <playwright module path> [chromium exe]
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const { testing } = require('../standalone-profile.cjs');
const base = {
  '--ll-brand': '#683a92', '--ll-brand-rgb': '104, 58, 146', '--ll-brand-hover': '#7950a0',
  '--ll-brand-pressed': '#563080', '--ll-on-brand': '#ffffff', '--ll-on-glass': '#221b26',
  '--ll-on-glass-rgb': '34, 27, 38', '--ll-on-glass-2': '#51465a', '--ll-on-glass-3': '#675a70',
  '--ll-popup-bg': '#eee0f7', '--ll-acrylic': '233, 220, 241',
  '--ll-material-opacity': '.72', '--ll-material-blur': 'blur(12px) saturate(1.6)', '--ll-stroke-2': '#ab99ba'
};
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const output = path.join(root, 'out/profile-final');
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/standalone-profile-synthetic.html'), 'utf8');
const paletteSheet = fs.readFileSync(path.join(root, 'assets/palette.css'), 'utf8');

// Read the actual historical stylesheet without checking out files or evaluating git content.
function baselineCss() {
  const js = execFileSync('git', ['show', '1b9038a:standalone-profile.cjs'], { cwd: root, encoding: 'utf8' });
  const scope = js.match(/const SCOPE = '([^']+)';/)[1];
  return js.split('const PROFILE_CSS = `')[1].split('`;')[0].replaceAll('${SCOPE}', scope);
}

// Read the painted background from the PNG in an empty patch of the same flat surface.
// Foreground is the un-antialiased CSS role. This fixture uses opaque sRGB foregrounds.
async function measureCard(frame) {
  const png = await frame.locator('main').screenshot();
  return frame.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const card = document.querySelector('main').getBoundingClientRect();
    const style = selector => getComputedStyle(document.querySelector(selector));
    const lum = ([r,g,b]) => [r,g,b].map(v => v/255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4)
      .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const rows = {};
    for (const node of document.querySelectorAll('[data-probe]')) {
      const property = node.tagName.toLowerCase() === 'svg' ? 'fill' : 'color';
      const button = node.closest('button');
      const rect = (button || node).getBoundingClientRect();
      const x = button || node.matches('.tag') ? rect.left - card.left + 4 : 6;
      const y = rect.top - card.top + rect.height / 2;
      const bg = [...ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data].slice(0, 3);
      const color = getComputedStyle(node)[property];
      const [low, high] = [lum(bg), lum(color.match(/[\d.]+/g).map(Number))].sort((a,b) => a-b);
      rows[node.dataset.probe] = { color, bg, ratio: Number(((high+.05)/(low+.05)).toFixed(2)) };
    }
    // Count distinct saturated painted pixels in the emoji cell, independent of its text ink.
    const emoji = document.querySelector('#emoji').getBoundingClientRect();
    const pixels = ctx.getImageData(emoji.x - card.x, emoji.y - card.y, emoji.width, emoji.height).data;
    const emojiColors = new Set();
    for (let i = 0; i < pixels.length; i += 4) {
      const [r,g,b] = pixels.slice(i, i+3);
      if (Math.max(r,g,b) - Math.min(r,g,b) > 60) emojiColors.add([r,g,b].join(','));
    }
    return { rows, vip: style('strong').color, iconFills: [style('#gold').fill, style('#coral').fill],
      emojiColors: emojiColors.size, primaryIcon: style('.q-button--primary svg').fill,
      material: style('.contact-mini-profile').backgroundColor, blur: style('.contact-mini-profile').backdropFilter };
  }, png.toString('base64'));
}

async function checkButtonStates(frame) {
  const results = {};
  for (const role of ['primary', 'secondary']) {
    const button = frame.locator(role === 'primary' ? '.q-button--primary' : '.q-button:not(.q-button--primary)');
    const color = () => button.evaluate(el => getComputedStyle(el).backgroundColor);
    // Normalize CSS colors with the same browser, independent of their serialization in the palette.
    const expected = async state => {
      const token = '--button-' + role + '-' + state;
      return button.evaluate((el, token) => {
        const probe = document.createElement('i');
        probe.style.color = 'var(' + token + ')';
        el.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      }, token);
    };
    const states = results[role] = {};
    await button.hover();
    states.hover = await color();
    assert.equal(states.hover, await expected('hover'));
    await frame.page().mouse.down();
    states.pressed = await color();
    assert.equal(states.pressed, await expected('pressed'));
    await frame.page().mouse.up();
    await button.evaluate(el => { el.disabled = true; });
    states.disabled = await color();
    assert.equal(states.disabled, await expected('disable'));
    await button.evaluate(el => { el.disabled = false; });
  }
  await frame.page().mouse.move(0, 0);
  return results;
}

async function compareCards(browser) {
  fs.mkdirSync(output, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 790, height: 430 }, deviceScaleFactor: 1 });
  await page.context().setOffline(true);
  const report = { baseline: '1b9038a', chromium: browser.version(), fixture: 'Synthetic DOM, sRGB CSS foreground against sampled PNG background', cases: {} };
  const historical = baselineCss();
  for (const theme of ['dark', 'light']) {
    for (const mode of ['solid', 'glass']) {
      const name = theme + '-' + mode;
      await page.setContent('<style>body{margin:12px;background:#383940;color:white;font:14px/1.5 Microsoft YaHei,sans-serif}section{display:flex;gap:12px}figure{margin:0;flex:1}iframe{width:100%;height:350px;border:0}figcaption{padding:6px 0}</style><div>脱敏离线夹具 · ' + (theme === 'dark' ? '深色' : '浅色') + ' · ' + (mode === 'solid' ? '实心' : '玻璃') + '</div><section><figure><figcaption>修复前 · 1b9038a</figcaption><iframe name="before"></iframe></figure><figure><figcaption>修复后</figcaption><iframe name="after"></iframe></figure></section>');
      await page.addStyleTag({ content: paletteSheet });
      const palette = await page.evaluate(({theme, variables}) => {
        document.body.setAttribute('q-theme', theme);
        const css = getComputedStyle(document.body);
        return Object.fromEntries(variables.map(key => [key, css.getPropertyValue(key).trim()]).filter(([,value]) => value));
      }, { theme, variables: testing.VARIABLES });
      // Same base material in both cases. Glass values follow renderer/index.js for blur 16 and opacity 1.
      Object.assign(palette, { '--ll-acrylic': theme === 'dark' ? '27, 32, 40' : '225, 232, 241',
        '--ll-material-opacity': '1', '--ll-material-blur': 'blur(16px) saturate(1.6)' });
      if (mode === 'glass') Object.assign(palette, { '--ll-glass-fill': '0.260', '--ll-glass-blur': 'saturate(1.6) blur(4.2px)' });
      const entry = report.cases[name] = {};
      for (const phase of ['before', 'after']) {
        const frame = page.frame({ name: phase });
        await frame.setContent(fixture);
        await frame.evaluate(testing.watchProfile, { ...config, css: phase === 'before' ? historical : config.css });
        await frame.evaluate(vars => window.__snowloraLiuliProfile.update(vars), testing.sanitizePalette(palette));
        entry[phase] = await measureCard(frame);
      }
      entry.buttonStates = await checkButtonStates(page.frame({ name: 'after' }));
      await page.screenshot({ path: path.join(output, name + '.png') });
    }
  }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await page.close();
  return report.cases;
}

const config = { token: 'local-profile:', variables: testing.VARIABLES, css: testing.PROFILE_CSS };
const sourceFn = testing.watchSource.toString();
const profileFn = testing.watchProfile.toString();
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    const cases = await compareCards(browser);
    assert(cases['dark-solid'].before.rows.qq.ratio < 2);
    assert(cases['dark-solid'].before.rows.secondary.ratio < 2);
    assert.deepEqual(cases['dark-solid'].before.rows.primary.bg, [0, 189, 213]);
    for (const [name, { before, after }] of Object.entries(cases)) {
      for (const [role, value] of Object.entries(after.rows)) {
        assert(value.ratio >= (role === 'icon' ? 3 : 4.5), name + ' ' + role + ' contrast ' + value.ratio);
      }
      assert.deepEqual(after.rows.primary.bg, name.startsWith('dark') ? [153,203,255] : [0,98,157]);
      assert.equal(after.primaryIcon, after.rows.primary.color);
      assert.equal(after.vip, before.vip);
      assert.deepEqual(after.iconFills, before.iconFills);
      assert(before.emojiColors > 5 && after.emojiColors > 5);
      assert.equal(after.blur, name.endsWith('glass') ? 'saturate(1.6) blur(4.2px)' : 'blur(16px) saturate(1.6)');
      assert.equal(after.material.includes('0.26'), name.endsWith('glass'));
    }
    const page = await browser.newPage();
    await page.setContent('<iframe id="card" src="about:blank"></iframe><iframe id="shell" src="about:blank"></iframe><iframe id="source" src="about:blank"></iframe>');
    const card = page.frames().find(frame => frame.name() === 'card') || page.frames()[1];
    const shell = page.frames()[2];
    const source = page.frames()[3];
    const inject = frame => frame.evaluate(`(${profileFn})(${JSON.stringify(config)})`);
    assert.equal(await inject(card), false);
    assert.equal(await inject(shell), false);
    await shell.evaluate(() => { document.body.innerHTML = '<div class="av-call"><button class="q-button--primary">通话</button></div>'; });
    assert.equal(await shell.locator('#liuli-standalone-profile-style').count(), 0);
    await card.evaluate(() => {
      document.head.innerHTML = '<style>.q-button--primary { background: rgb(0, 153, 255); color: white; } .buddy-profile { background: white; }</style>';
      document.body.innerHTML = '<div id="outside"><button class="q-button--primary">外部</button></div><div class="standalone-mini-profile-container"><div class="contact-mini-profile"><div class="buddy-profile"><button id="action" class="q-button--primary"><span>发消息</span></button></div></div></div>';
      document.querySelector('.standalone-mini-profile-container').style.setProperty('--ll-brand', '#112233', 'important');
    });
    await card.waitForFunction(() => !!window.__snowloraLiuliProfile?.scan());
    assert.equal(await card.locator('#liuli-standalone-profile-style').count(), 0);
    const initialController = await card.evaluate(() => { window.savedController = window.__snowloraLiuliProfile; return true; });
    assert(initialController);
    await inject(card);
    assert(await card.evaluate(() => window.savedController === window.__snowloraLiuliProfile));
    await card.evaluate(vars => window.__snowloraLiuliProfile.update(vars), base);
    const css = await card.evaluate(() => ({
      button: getComputedStyle(document.querySelector('#action')).backgroundColor,
      text: getComputedStyle(document.querySelector('#action span')).color,
      outside: getComputedStyle(document.querySelector('#outside button')).backgroundColor,
      backdrop: getComputedStyle(document.querySelector('.contact-mini-profile')).backdropFilter,
      root: document.body.style.cssText,
      fullTheme: !!window.LiuliHost || !!window.SnowLoraLiuli || !!document.querySelector('#liuli-dsh-theme, #liuli-wallpaper-style')
    }));
    assert.equal(css.button, 'rgb(104, 58, 146)');
    assert.equal(css.text, 'rgb(255, 255, 255)');
    assert.equal(css.outside, 'rgb(0, 153, 255)');
    assert.equal(css.backdrop, 'blur(12px) saturate(1.6)');
    assert.equal(css.root, '');
    assert.equal(css.fullTheme, false);
    assert.equal(await card.locator('#liuli-standalone-profile-style').count(), 1);
    await card.evaluate(() => {
      const styles = document.createElement('style');
      styles.textContent = '.buddy-profile,.q-button{--text_primary:#18181a;--text_tertiary:#222224;--icon_secondary_01:#202022;--button-secondary-default:#080808} .detail-label{color:var(--text_tertiary)} .detail-value{color:var(--text_primary)} .q-svg-icon{fill:var(--icon_secondary_01)} .q-button{background:var(--button-secondary-default)} strong{color:#a03a82}';
      document.head.append(styles);
      document.querySelector('.buddy-profile').insertAdjacentHTML('afterbegin', '<strong>示例昵称</strong>' +
        ['QQ 号', '等级', '特权', '备注', '签名', '所在地'].map(label =>
          '<div><span class="detail-label">' + label + '</span><span class="detail-value">示例</span><svg class="q-svg-icon"><circle r="4"/></svg></div>').join('') + '<button class="q-button" id="secondary"><span>更多</span></button>');
    });
    const dark = { ...base, '--ll-on-glass': '#f2eaf6', '--ll-on-glass-rgb': '242, 234, 246',
      '--ll-on-glass-2': '#d5c5dd', '--ll-popup-bg': '#221b26', '--ll-acrylic': '35, 28, 39' };
    for (const [palette, ink, muted, plate] of [[base, '34, 27, 38', '81, 70, 90', '233, 220, 241'],
      [dark, '242, 234, 246', '213, 197, 221', '35, 28, 39']]) {
      await card.evaluate(vars => window.__snowloraLiuliProfile.update(vars), palette);
      const css = (selector, key) => card.locator(selector).evaluateAll((nodes, prop) =>
        [...new Set(nodes.map(node => getComputedStyle(node)[prop]))], key);
      assert.deepEqual(await css('.detail-label', 'color'), ['rgb(' + muted + ')']);
      assert.deepEqual(await css('.detail-value', 'color'), ['rgb(' + ink + ')']);
      assert.deepEqual(await css('.q-svg-icon', 'fill'), ['rgb(' + muted + ')']);
      assert.deepEqual(await css('strong', 'color'), ['rgb(160, 58, 130)']);
      assert.deepEqual(await css('#secondary span', 'color'), ['rgb(' + ink + ')']);
      assert.deepEqual(await css('#secondary', 'backgroundColor'), ['rgba(' + ink + ', 0.1)']);
      assert.deepEqual(await css('.contact-mini-profile', 'backgroundColor'), ['rgba(' + plate + ', 0.72)']);
      assert.deepEqual(await css('.contact-mini-profile', 'backdropFilter'), ['blur(12px) saturate(1.6)']);
    }
    // Real MutationObserver/source -> serialized whitelist -> card update.
    const messages = [];
    page.on('console', entry => { if (entry.text().startsWith('local-source:')) messages.push(JSON.parse(entry.text().slice('local-source:'.length))); });
    await source.evaluate(vars => { location.hash = '/main'; for (const [name, value] of Object.entries(vars)) document.body.style.setProperty(name, value); document.body.style.setProperty('--ll-wallpaper', 'url(SECRET)'); }, base);
    await source.evaluate(`(${sourceFn})(${JSON.stringify({ token: 'local-source:', variables: testing.VARIABLES })})`);
    await page.waitForFunction(() => true);
    await source.evaluate(() => { document.body.style.setProperty('--ll-brand', '#00aa77'); document.body.style.setProperty('--ll-brand-rgb', '0, 170, 119'); document.body.style.setProperty('--ll-on-brand', '#001a10'); });
    await source.waitForFunction(() => getComputedStyle(document.body).getPropertyValue('--ll-brand') === '#00aa77');
    // Wait for the 40ms mutation debounce, via observable console delivery.
    await new Promise((resolve, reject) => {
      if (messages.some(item => item.vars['--ll-brand'] === '#00aa77')) return resolve();
      const timeout = setTimeout(() => reject(new Error('source palette change not delivered')), 3000);
      page.on('console', function listener(entry) {
        if (!entry.text().startsWith('local-source:') || !entry.text().includes('#00aa77')) return;
        clearTimeout(timeout); page.off('console', listener); resolve();
      });
    });
    const next = testing.sanitizePalette(messages.findLast(item => item.vars['--ll-brand'] === '#00aa77').vars);
    assert(next);
    assert(!JSON.stringify(next).includes('SECRET'));
    await card.evaluate(vars => window.__snowloraLiuliProfile.update(vars), next);
    assert.equal(await card.locator('#action').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(0, 170, 119)');
    assert.equal(await card.locator('#action span').evaluate(el => getComputedStyle(el).color), 'rgb(0, 26, 16)');
    // Source controller is also idempotent; reentering main resends same palette.
    await source.evaluate(() => { window.oldSource = window.__snowloraLiuliProfileSource; });
    await source.evaluate(`(${sourceFn})(${JSON.stringify({ token: 'local-source:', variables: testing.VARIABLES })})`);
    assert(await source.evaluate(() => window.oldSource === window.__snowloraLiuliProfileSource));
    // Class-only completion of a pooled card is detected, then removal cleans style.
    await shell.evaluate(vars => window.__snowloraLiuliProfile.update(vars), next);
    await shell.evaluate(() => { document.body.innerHTML = '<div id="late"><div class="contact-mini-profile"><div class="buddy-profile"><button class="q-button--primary">动作</button></div></div></div>'; });
    assert.equal(await shell.locator('#liuli-standalone-profile-style').count(), 0);
    await shell.evaluate(() => { document.querySelector('#late').className = 'standalone-mini-profile-container'; });
    await shell.waitForFunction(() => !!document.querySelector('#liuli-standalone-profile-style'));
    await shell.evaluate(() => { document.querySelector('#late').remove(); });
    await shell.waitForFunction(() => !document.querySelector('#liuli-standalone-profile-style'));
    // Restore previous inline properties when a recognized card loses its chain.
    await card.evaluate(() => { document.querySelector('.buddy-profile').className = 'av-call'; });
    await card.waitForFunction(() => !document.querySelector('#liuli-standalone-profile-style'));
    assert.equal(await card.locator('.standalone-mini-profile-container').evaluate(el => el.style.getPropertyValue('--ll-brand')), '#112233');
    assert.equal(await card.locator('.standalone-mini-profile-container').evaluate(el => el.style.getPropertyPriority('--ll-brand')), 'important');
    assert.equal(await card.locator('[data-liuli-standalone-profile]').count(), 0);
    console.log('PASS 4 solid/glass × dark/light comparisons, painted backgrounds, contrast, button states, preserved decorations: out/profile-final/');
    console.log('PASS Chromium about:blank iframe: pooled late DOM, scoped buttons/material, live palette, no wallpaper/full theme, idempotence, cleanup');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
