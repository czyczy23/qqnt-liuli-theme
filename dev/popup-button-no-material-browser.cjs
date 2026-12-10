'use strict';
// 浮层规则不得给侧栏按钮上材质（用户反馈「浅色模式下按钮多出一层遮罩」）。
// 只用有仓库内实证的类名：.sidebar__menu（qq.js:161 / layout-custom.js:257 实查）。
const fs = require('node:fs'); const path = require('node:path'); const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const repo = path.resolve(__dirname, '..');
const read = n => fs.readFileSync(path.join(repo, n), 'utf8');
const css = ['assets/liuli.css','assets/qq-tokens.css','assets/layout.css','assets/liquid-glass.css'].map(read).join('\n');
const html = '<!doctype html><meta charset=utf-8><style>' + css + '</style><style>' +
  'body{margin:0;padding:16px;background:rgb(38,190,200);--ll-acrylic:221,229,237;--ll-glass-fill:0.143;--ll-glass-blur:saturate(1.6) blur(4.7px);--ll-material-blur:blur(18px) saturate(1.6);--ll-material-opacity:0.55;}' +
  'button{background:transparent;border:0;box-shadow:none;}' +
  '</style><body data-liuli-dark="0"><div class="sidebar__menu" id="host"><button class="func-menu__item" id="btn">设置</button></div></body>';
(async () => {
  const b = await chromium.launch({ executablePath: process.argv[3] || undefined });
  const p = await b.newPage({ viewport: { width: 320, height: 300 } });
  await p.setContent(html);
  const s = await p.evaluate(() => {
    const btn = getComputedStyle(document.getElementById('btn'));
    const host = getComputedStyle(document.getElementById('host'));
    return { btnBg: btn.backgroundColor, btnBf: btn.backdropFilter || btn.webkitBackdropFilter, btnShadow: btn.boxShadow,
      hostBg: host.backgroundColor, hostBf: host.backdropFilter || host.webkitBackdropFilter, hostShadow: host.boxShadow };
  });
  assert.equal(s.btnBg, 'rgba(0, 0, 0, 0)', '按钮不应获得底色：' + s.btnBg);
  assert.ok(/none/.test(s.btnBf || 'none'), '按钮不应获得 backdrop-filter：' + s.btnBf);
  assert.equal(s.btnShadow, 'none', '按钮不应获得投影：' + s.btnShadow);
  assert.equal(s.hostBg, 'rgba(0, 0, 0, 0)', '侧栏容器不应被当浮层上材质：' + s.hostBg);
  assert.ok(/none/.test(s.hostBf || 'none'), '侧栏容器不应获得 backdrop-filter：' + s.hostBf);
  console.log(JSON.stringify({ passed: true, ...s }, null, 1));
  await b.close();
})().catch(e => { console.error(String(e && e.message || e)); process.exit(1); });
