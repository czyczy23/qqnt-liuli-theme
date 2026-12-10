'use strict';
// 液态玻璃合成契约：滤镜顺序（色滤镜 ⇒ 模糊 ⇒ 折射）、高光按轮廓法线分布、
// 内阴影/外投影对齐 Backdrop 默认值、去掉表面柔光层。
// 页面是隔离的合成页，不连接正在运行的 QQ。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[4] || path.join(root, '../../output/playwright/liquid-glass'));
fs.mkdirSync(output, { recursive: true });
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

const W = 300;
const H = 200;
const R = 12;
const page = `<!doctype html><meta charset="utf-8">
<style>
${read('assets/liquid-glass.css')}
body {
  margin: 0;
  padding: 40px;
  background: linear-gradient(120deg, #2b6cb0, #d53f8c);
  --ll-material-blur: blur(18px) saturate(1.6);
  --ll-glass-blur: saturate(1.6) blur(4.7px);
}
#glass {
  position: relative;
  width: ${W}px;
  height: ${H}px;
  border-radius: ${R}px;
  background: rgba(255, 255, 255, 0.14);
  backdrop-filter: var(--ll-glass-blur, var(--ll-material-blur));
  -webkit-backdrop-filter: var(--ll-glass-blur, var(--ll-material-blur));
}
</style>
<body>
<div id="glass" class="container-sidebar"></div>
<script>${read('renderer/liquid-glass.js')}</script>
</body>`;

const probePoints = {
  top: [150, 0.5],
  bottom: [150, H - 0.5],
  left: [0.5, 100],
  right: [W - 0.5, 100],
  tl: [3.87, 3.87],
  tr: [W - 3.87, 3.87],
  br: [W - 3.87, H - 3.87],
  bl: [3.87, H - 3.87]
};

const sample = async (falloff) => {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 340 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(String(e)));
  await p.setContent(page);
  const result = await p.evaluate(async ({ falloff, probePoints }) => {
    const ok = window.LiuliGlass.apply({
      enabled: true,
      strength: 44,
      edge: 28,
      dispersion: 0.55,
      depthEffect: true,
      highlight: true,
      highlightFalloff: falloff
    });
    await new Promise(r => setTimeout(r, 500));
    const el = document.getElementById('glass');
    const cs = getComputedStyle(el);
    const ov = el.querySelector('.liuli-glass-highlight');
    const depth = el.querySelector('.liuli-glass-depth');
    let alpha = null;
    let imageUrl = '';
    if (ov && ov.style.backgroundImage) {
      const m = /^url\("?([^"]+)"?\)$/.exec(ov.style.backgroundImage);
      imageUrl = m ? m[1] : '';
      const img = new Image();
      img.src = imageUrl;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const sx = c.width / el.offsetWidth;
      const sy = c.height / el.offsetHeight;
      const probe = (x, y) => {
        let max = 0;
        for (let py = Math.max(0, Math.floor((y - 2) * sy)); py <= Math.min(c.height - 1, Math.ceil((y + 2) * sy)); py++) {
          for (let px = Math.max(0, Math.floor((x - 2) * sx)); px <= Math.min(c.width - 1, Math.ceil((x + 2) * sx)); px++) {
            max = Math.max(max, d[(py * c.width + px) * 4 + 3]);
          }
        }
        return max;
      };
      alpha = { size: [c.width, c.height] };
      for (const key of Object.keys(probePoints)) alpha[key] = probe(probePoints[key][0], probePoints[key][1]);
    }
    return {
      ok,
      backdrop: cs.backdropFilter || cs.webkitBackdropFilter || '',
      lensClass: el.classList.contains('liuli-glass-lens'),
      outerShadow: cs.boxShadow,
      hasOverlay: !!ov,
      overlayOpacity: ov ? getComputedStyle(ov).opacity : null,
      overlayBlend: ov ? getComputedStyle(ov).mixBlendMode : null,
      overlayImage: imageUrl.slice(0, 40),
      hasDepth: !!depth,
      depthShadow: depth ? getComputedStyle(depth).boxShadow : null,
      hasSheen: !!el.querySelector('.liuli-glass-sheen'),
      alpha
    };
  }, { falloff, probePoints });
  await p.screenshot({ path: path.join(output, 'liquid-glass-falloff-' + String(falloff).replace('.', '_') + '.png') });
  await ctx.close();
  return { result, errors };
};

const report = { passed: false, cases: [] };
let browser;
(async () => {
  browser = await chromium.launch({ executablePath: process.argv[3] || undefined });
  const base = await sample(1);
  const r = base.result;
  assert.equal(base.errors.length, 0, 'page errors: ' + base.errors.join(' | '));
  assert.equal(r.ok, true, 'LiuliGlass.apply 应启用');
  // 顺序：色滤镜 ⇒ 模糊 ⇒ 折射（url(#lens) 必须在最后）
  assert.match(r.backdrop, /^saturate\(1\.6\) blur\(4\.7px\) url\(/, '滤镜顺序应为 saturate ⇒ blur ⇒ lens，实际：' + r.backdrop);
  assert.equal(r.lensClass, true, '应打上 liuli-glass-lens');
  assert.match(r.outerShadow, /rgba\(0, 0, 0, 0\.1\) 0px 4px 48px/, '外投影应对齐 Shadow.Default，实际：' + r.outerShadow);
  assert.equal(r.hasOverlay, true, '应创建高光层');
  assert.equal(r.overlayOpacity, '0.5', '高光整体透明度应为 White α0.5');
  assert.equal(r.overlayBlend, 'plus-lighter', '高光应 plus-lighter 叠加');
  assert.equal(r.hasDepth, true, '应创建内阴影层');
  assert.match(r.depthShadow, /rgba\(0, 0, 0, 0\.15\) 0px 24px 48px 0px inset/, '内阴影应对齐 InnerShadow.Default，实际：' + r.depthShadow);
  assert.equal(r.hasSheen, false, '表面柔光层应已移除');
  assert.ok(r.alpha, '高光贴图应可解码');
  // 四条直边 ≈0.707（180），左上/右下角 ≈1.0，右上/左下角 ≈0
  for (const edge of ['top', 'bottom', 'left', 'right']) {
    assert.ok(r.alpha[edge] >= 140 && r.alpha[edge] <= 210, edge + ' 边强度应 ≈0.707，实际 ' + r.alpha[edge]);
  }
  assert.ok(r.alpha.tl >= 200, '左上角应最亮，实际 ' + r.alpha.tl);
  assert.ok(r.alpha.br >= 200, '右下角应最亮，实际 ' + r.alpha.br);
  assert.ok(r.alpha.tr <= 90, '右上角应最暗，实际 ' + r.alpha.tr);
  assert.ok(r.alpha.bl <= 90, '左下角应最暗，实际 ' + r.alpha.bl);
  report.cases.push({ name: 'falloff=1 高光按轮廓法线分布 + 滤镜顺序 + 阴影', result: r });

  const steep = await sample(2);
  const s = steep.result;
  assert.equal(steep.errors.length, 0, 'page errors: ' + steep.errors.join(' | '));
  assert.ok(s.alpha, 'falloff=2 高光贴图应可解码');
  // 0.707^2 = 0.5 → 128 左右；对角仍是 1.0
  for (const edge of ['top', 'bottom', 'left', 'right']) {
    assert.ok(s.alpha[edge] >= 100 && s.alpha[edge] <= 150, 'falloff=2 时 ' + edge + ' 边应 ≈0.5，实际 ' + s.alpha[edge]);
  }
  assert.ok(s.alpha.tl >= 200 && s.alpha.br >= 200, 'falloff=2 时对角仍应最亮');
  assert.ok(s.alpha.tr <= 60 && s.alpha.bl <= 60, 'falloff=2 时反对角应更暗');
  report.cases.push({ name: 'falloff=2 指数生效', result: s });

  report.passed = true;
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, backdrop: r.backdrop, alpha: r.alpha, alphaFalloff2: s.alpha }, null, 2));
  await browser.close();
})().catch(async error => {
  report.error = String(error && error.message ? error.message : error);
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.error(report.error);
  if (browser) await browser.close();
  process.exit(1);
});
