'use strict';

/* 置顶区那两行（折叠行 / 折叠后的「N 个置顶聊天」汇总行）的离线验收。
 *
 * 只在无头 Edge 里跑静态夹具，不启动 QQ。每一行结论都是数字：
 *   · 底板数量、底板与行的偏移、滚动位移是否一致；
 *   · 「底板有没有向行外画东西」用同一场景的两张图做差 —— 一张带底板、一张把底板
 *     藏掉，行盒子以外的像素差异就是溢出，不做基线猜测；
 *   · 点击 / 键盘 / 冒泡次数与滚动写入次数，用夹具里的「QQ 侧」监听器统计；
 *   · 字色档位与对比度：字色必须是深/浅两档之一，对比度按底板实际像素算。
 *
 * 结构三档：inline（行在滚动容器内）、footer（行是滚动容器外的页脚）、
 * sticky（行在容器内但 sticky）—— 后两档覆盖「这一行不跟列表滚」的两种真实可能。
 * 用法：node dev/fold-row-glass-states-browser.cjs <edge.exe> <outDir> <after|before>
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const png = require('./png-read.cjs');

const root = path.resolve(__dirname, '..');
const edge = process.argv[2] || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const outDir = path.resolve(root, process.argv[3] || 'out/fold-row-states');
const theme = process.argv[4] === 'before' ? 'before' : 'after';
fs.mkdirSync(outDir, { recursive: true });

const readSrc = (kind, name) => {
  if (theme === 'before') {
    const p = path.join(outDir, 'before', name);
    // git show | Set-Content -Encoding UTF8 会写 BOM；<style> 里的 BOM 会让第一条规则
    // 变成非法选择器被整条丢掉（实测 .23 的 position: relative 因此失效），必须剥掉。
    return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  }
  return fs.readFileSync(path.join(root, kind, name), 'utf8');
};
const THEME = ['liuli.css', 'liquid-glass.css', 'pin-row-glass.css']
  .map(n => (n === 'pin-row-glass.css' ? readSrc('assets', n) : fs.readFileSync(path.join(root, 'assets', n), 'utf8')))
  .join('\n');
const ROW_JS = readSrc('renderer', 'pin-row-glass.js');
const INK_JS = readSrc('renderer', 'fold-row-ink.js');

const GLASS = {
  '--ll-glass-blur': 'saturate(1.6) blur(4.7px)',
  '--ll-glass-fill': '0.143',
  '--ll-acrylic': '221, 229, 237',
  '--ll-on-glass-rgb': '27, 32, 39',
  '--ll-radius': '14px',
  '--ll-shadow-rgb': '0, 0, 0'
};
const WALL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const ITEM = (name, time, preview, extra, idAttr) =>
  '<div class="recent-contact-item' + (extra || '') + '" role="option"' + (idAttr || '') + '>' +
  '<div class="avatar"><span>' + name.slice(0, 1) + '</span></div>' +
  '<div class="item-main"><div class="item-title"><span class="nick">' + name + '</span></div>' +
  '<div class="item-sub"><span class="preview">' + preview + '</span></div></div>' +
  '<div class="secondary-info"><span class="time">' + time + '</span></div></div>';

const LIST = [['林岸', '12:04', '晚上那家店还开着吗'], ['周叙', '11:47', '文件我改完发你了'],
  ['陈迟', '昨天', '周六的票买好了'], ['阿禾', '昨天', '记得带伞']];

const FOLD_ROW =
  '<div class="fold-row" id="foldRow" tabindex="0" role="button" aria-expanded="true">' +
  '<span class="fold-label">折叠置顶聊天</span>' +
  '<svg class="fold-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4z"/></svg></div>';

const SUMMARY_ROW =
  '<div class="recent-contact-item summary-row" id="foldRow" tabindex="0" role="button" aria-expanded="false">' +
  '<div class="avatar"><span>置</span></div>' +
  '<div class="item-main"><div class="item-title"><span class="nick">33个置顶聊天</span></div>' +
  '<div class="item-sub"><span class="preview">宝马频道</span></div></div>' +
  '<div class="secondary-info"><span class="time">22:43</span></div>' +
  '<svg class="fold-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4z"/></svg></div>';

function fixture(structure, state, hidePlate) {
  const expanded = state === 'expanded';
  const pinned = expanded ? LIST.slice(0, 2).map(r => ITEM(r[0], r[1], r[2])).join('') : '';
  const interactive = expanded ? FOLD_ROW : SUMMARY_ROW;
  const inlineRow = expanded && structure !== 'footer' ? interactive : '';
  const footerRow = expanded && structure === 'footer' ? interactive : '';
  const summary = expanded ? '' : interactive;
  const extraCss =
    (structure === 'sticky' ? '.fold-row { position: sticky; bottom: 0; }' : '') +
    (structure === 'footer' ? '.fold-row { flex: 0 0 auto; }' : '') +
    (hidePlate ? '.liuli-fold-row-surface { display: none !important; }' : '');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>fold-row-states</title>' +
    '<style>' + THEME + '</style>' +
    '<style>' +
    ':root { ' + Object.keys(GLASS).map(k => k + ': ' + GLASS[k] + ';').join(' ') + ' }' +
    'html, body { margin: 0; height: 100%; background: #26bec8; }' +
    '#app { position: relative; width: 100%; height: 100%; overflow: hidden; }' +
    '#app::before { content: \'\'; position: absolute; inset: 0; ' +
    'background-image: url("' + WALL + '"), linear-gradient(#2fb3bd, #1f9aa5 55%, #147c86); ' +
    'background-size: 1px 1px, 100% 100%; background-repeat: repeat, no-repeat; }' +
    '.recent-contact { position: relative; width: 300px; height: 400px; display: flex; flex-direction: column; box-sizing: border-box; }' +
    '.list-toggler { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }' +
    '.q-scroll-view { flex: 1; min-height: 0; overflow-y: auto; }' +
    '.viewport-list, .viewport-list__inner { position: relative; }' +
    '.recent-contact-item { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 10px; ' +
    'font: 13px/1.4 system-ui; position: relative; margin: 1px 4px; border-radius: 12px; }' +
    '.recent-contact-item .avatar { width: 34px; height: 34px; border-radius: 50%; ' +
    'background: rgba(127,127,127,.3); display: flex; align-items: center; justify-content: center; flex: 0 0 auto; }' +
    '.item-main { flex: 1; min-width: 0; }' +
    '.item-sub .preview { opacity: .72; }' +
    '.fold-row { display: flex; align-items: center; justify-content: center; gap: 6px; height: 34px; ' +
    'margin: 2px 4px 8px; font: 12px/1 system-ui; cursor: pointer; }' +
    '.fold-row .fold-arrow, .summary-row .fold-arrow { width: 12px; height: 12px; flex: 0 0 auto; }' +
    '.fold-row .fold-arrow path, .summary-row .fold-arrow path { fill: currentColor; }' +
    '.summary-row .fold-arrow { margin-left: 6px; }' +
    extraCss + '</style></head>' +
    '<body data-liuli-dark="0" data-hash="#/" data-liuli-scope="main">' +
    '<div id="app"><div class="global-container"><div class="container-content">' +
    '<div class="recent-contact"><div class="list-toggler">' +
    '<div class="q-scroll-view" id="scroller"><div class="viewport-list">' +
    '<div class="viewport-list__placeholder" style="height:0px"></div>' +
    '<div class="viewport-list__inner" id="inner">' + pinned + summary + inlineRow +
    LIST.map(r => ITEM(r[0], r[1], r[2])).join('') + '</div></div></div>' + footerRow +
    '</div></div></div></div></div>' +
    '<script>' + QQ_JS + '</script>' +
    '<script>' + ROW_JS + '</script>' +
    '<script>' + INK_JS + '</script>' +
    '<script>' + MEASURE_JS + '</script>' +
    '</body></html>';
}

const QQ_JS = [
  'window.qqEvents = { click: 0, key: 0, bubbled: 0 };',
  'window.scrollWrites = { top: 0, to: 0, into: 0 };',
  '(() => {',
  '  const d = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");',
  '  Object.defineProperty(Element.prototype, "scrollTop", { configurable: true, get: d.get,',
  '    set(v) { window.scrollWrites.top += 1; d.set.call(this, v); } });',
  '  const to = Element.prototype.scrollTo;',
  '  Element.prototype.scrollTo = function (...a) { window.scrollWrites.to += 1; return to.apply(this, a); };',
  '  const into = Element.prototype.scrollIntoView;',
  '  Element.prototype.scrollIntoView = function (...a) { window.scrollWrites.into += 1; return into.apply(this, a); };',
  '})();',
  'const qqRow = document.getElementById("foldRow");',
  'if (qqRow) {',
  '  qqRow.addEventListener("click", () => { window.qqEvents.click += 1; });',
  '  qqRow.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") window.qqEvents.key += 1; });',
  '}',
  'document.addEventListener("click", () => { window.qqEvents.bubbled += 1; });',
  // 生产里这个别名由 renderer/index.js 挂到 syncPopupInk()（见 index.js:643-648），
  // 夹具里等价地直接调 fold-row-ink 的 sync，壁纸均值取夹具壁纸的中段色。
  'window.__llSyncFoldRowInk = () => { try { if (window.LiuliFoldRowInk) window.LiuliFoldRowInk.sync([47, 148, 161]); } catch (e) {} };'
].join('\n');

const MEASURE_JS = [
  'const rectOf = n => { const r = n.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) }; };',
  'const scroller = document.getElementById("scroller");',
  'const snap = () => {',
  '  const root = document.querySelector(".recent-contact");',
  '  const plate = root && root.querySelector(".liuli-fold-row-surface");',
  '  const row = root && root.querySelector("[data-liuli-fold-row=\\"1\\"]");',
  '  const label = root && root.querySelector("[data-liuli-fold-label=\\"1\\"]");',
  '  const arrow = row && row.querySelector(".liuli-fold-row__arrow");',
  '  return {',
  '    plates: root ? root.querySelectorAll(".liuli-fold-row-surface").length : 0,',
  '    rowBox: row ? rectOf(row) : null, plateBox: plate ? rectOf(plate) : null,',
  '    rowPosition: row ? getComputedStyle(row).position : "",',
  '    anchor: row ? row.getAttribute("data-liuli-fold-anchor") : null,',
  '    plateShadow: plate ? getComputedStyle(plate).boxShadow : "",',
  '    labelColor: label ? getComputedStyle(label).color : "",',
  '    arrowColor: arrow ? getComputedStyle(arrow).color : "",',
  '    inkRgb: row ? (row.style.getPropertyValue("--ll-fold-ink-rgb") || "") : "",',
  '    inkHook: typeof window.__llSyncFoldRowInk,',
  '    state: (window.__llFoldRowState && window.__llFoldRowState()) || null,',
  '    inkDetail: (window.LiuliFoldRowInk && window.LiuliFoldRowInk.sync([47, 148, 161])) || null,',
  '    probe: (() => { const l = document.querySelector("[data-liuli-fold-label=\\"1\\"]"); if (!l) return null;',
  '      const b = l.getBoundingClientRect(); const x = b.left + b.width * 0.25, y = b.top + b.height / 2;',
  '      return { x: Math.round(x), y: Math.round(y), stack: (document.elementsFromPoint(x, y) || []).slice(0, 6).map(n => n.className || n.tagName) }; })()',
  '  };',
  '};',
  'const wait = ms => new Promise(r => setTimeout(r, ms));',
  'const put = obj => { const n = document.createElement("script"); n.type = "application/json";',
  '  n.id = "llreport"; n.textContent = encodeURIComponent(JSON.stringify(obj)); document.body.appendChild(n); };',
  '(async () => {',
  '  try {',
  '    await wait(200);',
  '    if (window.__liuliFoldRow && window.__liuliFoldRow.sync) window.__liuliFoldRow.sync();',
  // 生产里 renderer/index.js 每 600ms 重算一次墨色（index.js:641 的 setInterval），
  // 夹具按同样节奏多要几次，避开壁纸图片解码与首帧的时序差异。
  '    if (window.__llSyncFoldRowInk) window.__llSyncFoldRowInk();',
  '    for (let i = 0; i < 4; i += 1) { await wait(150); if (window.__llSyncFoldRowInk) window.__llSyncFoldRowInk(); }',
  '    await wait(120);',
  '    const before = snap();',
  '    const row = document.getElementById("foldRow");',
  '    if (row) { row.dispatchEvent(new MouseEvent("click", { bubbles: true }));',
  '      row.focus(); row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }',
  '    await wait(60);',
  '    scroller.scrollTop = 120;',
  '    await wait(200);',
  '    const after = snap();',
  '    const drift = before.plateBox && before.rowBox ? before.plateBox.top - before.rowBox.top : null;',
  '    const drift2 = after.plateBox && after.rowBox ? after.plateBox.top - after.rowBox.top : null;',
  '    const rowMove = before.rowBox && after.rowBox ? after.rowBox.top - before.rowBox.top : null;',
  '    const plateMove = before.plateBox && after.plateBox ? after.plateBox.top - before.plateBox.top : null;',
  '    put({ before, after, drift, drift2, rowMove, plateMove, scrollTop: scroller.scrollTop,',
  '      plateFollowsRow: rowMove === plateMove, events: window.qqEvents, writes: window.scrollWrites,',
  '      plateHeightDelta: before.plateBox && before.rowBox ? before.plateBox.height - before.rowBox.height : null,',
  '      plateWidthDelta: before.plateBox && before.rowBox ? before.plateBox.width - before.rowBox.width : null });',
  '  } catch (e) { put({ error: String((e && e.stack) || e) }); }',
  '})();'
].join('\n');
function run(args) {
  const res = spawnSync(edge, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { stdout: res.stdout || '', stderr: res.stderr || '', status: res.status };
}

const fileUrl = p => 'file:///' + p.replace(/\\/g, '/');

function domReport(file) {
  const r = run(['--headless=new', '--disable-gpu', '--no-sandbox', '--force-device-scale-factor=1',
    '--hide-scrollbars', '--window-size=560,700', '--virtual-time-budget=8000', '--dump-dom', fileUrl(file)]);
  const m = /<script[^>]*id="llreport"[^>]*>([^<]*)<\/script>/.exec(r.stdout);
  if (!m) return { error: 'no report; dom=' + r.stdout.length + ' bytes' };
  return JSON.parse(decodeURIComponent(m[1]));
}

function shot(file, pngPath) {
  run(['--headless', '--disable-gpu', '--no-sandbox', '--force-device-scale-factor=1', '--hide-scrollbars',
    '--window-size=560,700', '--virtual-time-budget=8000', '--screenshot=' + pngPath, fileUrl(file)]);
  return fs.existsSync(pngPath) ? png.decode(fs.readFileSync(pngPath)) : null;
}

const lum = px => 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];

/* 行盒子以外的像素差异 = 底板溢出的东西（外投影、发光、伪元素）。
 * 两张图只差「底板显不显示」，所以除了底板自身，任何差异都来自向行外绘制。 */
function outsideDiff(a, b, plate) {
  if (!a || !b) return { error: 'no image' };
  if (a.width !== b.width || a.height !== b.height) return { error: 'size mismatch' };
  // 行盒子外扩 2px 当容差：圆角与边缘抗锯齿会在 1px 内改一点点像素。
  const x0 = plate.left - 2, x1 = plate.left + plate.width + 2;
  const y0 = plate.top - 2, y1 = plate.top + plate.height + 2;
  let count = 0, max = 0, where = null;
  const sample = (x, y) => {
    const i = (y * a.width + x) * 4;
    return [a.data[i], a.data[i + 1], a.data[i + 2]];
  };
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      // 只挖掉「行盒子 + 1px」这一块，其余像素一律算行外。
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      const d = Math.abs(lum(sample(x, y)) - lum([b.data[(y * a.width + x) * 4], b.data[(y * a.width + x) * 4 + 1], b.data[(y * a.width + x) * 4 + 2]]));
      if (d > 1) count += 1;
      if (d > max) { max = d; where = [x, y]; }
    }
  }
  return { count: count, max: +max.toFixed(1), where: where };
}

/* 行盒子上下、左右各 10px 带内的差异单独算一遍：这是肉眼看到「黑边」的地方。 */
function ringDiff(a, b, plate) {
  if (!a || !b) return { error: 'no image' };
  let count = 0, max = 0;
  const sample = (x, y) => {
    const i = (y * a.width + x) * 4;
    return [a.data[i], a.data[i + 1], a.data[i + 2]];
  };
  const px = (x, y) => Math.abs(lum(sample(x, y)) - lum([b.data[(y * a.width + x) * 4], b.data[(y * a.width + x) * 4 + 1], b.data[(y * a.width + x) * 4 + 2]]));
  const band = (yFrom, yTo) => {
    let c = 0, m = 0;
    for (let y = yFrom; y <= yTo; y++) {
      if (y < 0 || y >= a.height) continue;
      for (let x = Math.max(0, plate.left); x < Math.min(a.width, plate.left + plate.width); x++) {
        const d = px(x, y);
        if (d > 1) c += 1;
        if (d > m) m = d;
      }
    }
    return { count: c, max: +m.toFixed(1) };
  };
  const top = plate.top, bottom = plate.top + plate.height;
  const above = band(top - 10, top - 1);
  const below = band(bottom + 1, bottom + 10);
  count = above.count + below.count;
  max = Math.max(above.max, below.max);
  return { above, below, count: count, max: max };
}

function contrastRatio(fg, bg) {
  const ch = c => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = px => 0.2126 * ch(px[0]) + 0.7152 * ch(px[1]) + 0.0722 * ch(px[2]);
  const a = L(fg), b = L(bg);
  return +(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2));
}
const INK_DARK = [27, 32, 39], INK_LIGHT = [243, 246, 250];

/* 底板内部取样：取行盒子中心 7 成宽、5 成高的区域均值，当字色背后的实际底色。 */
function plateFill(image, plate) {
  if (!image || !plate) return null;
  let r = 0, g = 0, b = 0, n = 0;
  const x0 = Math.round(plate.left + plate.width * 0.15), x1 = Math.round(plate.left + plate.width * 0.85);
  const y0 = Math.round(plate.top + plate.height * 0.25), y1 = Math.round(plate.top + plate.height * 0.75);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * image.width + x) * 4;
    r += image.data[i]; g += image.data[i + 1]; b += image.data[i + 2]; n += 1;
  }
  return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : null;
}

const parseColor = value => {
  const m = /rgba?\(([^)]+)\)/.exec(value || '');
  if (!m) return null;
  const p = m[1].split(',').map(Number);
  return [p[0], p[1], p[2]];
};

const scenarios = [];
for (const structure of ['inline', 'footer', 'sticky'])
  for (const state of ['expanded', 'collapsed'])
    scenarios.push({ structure, state });

const results = [];
for (const s of scenarios) {
  const tag = s.structure + '-' + s.state;
  const showFile = path.join(outDir, theme + '-' + tag + '.html');
  const hideFile = path.join(outDir, theme + '-' + tag + '-hide.html');
  fs.writeFileSync(showFile, fixture(s.structure, s.state, false), 'utf8');
  fs.writeFileSync(hideFile, fixture(s.structure, s.state, true), 'utf8');
  const report = domReport(showFile);
  const showImg = shot(showFile, path.join(outDir, theme + '-' + tag + '.png'));
  const hideImg = shot(hideFile, path.join(outDir, theme + '-' + tag + '-hide.png'));
  const plate = report.error ? null : report.before.plateBox;
  const fill = plateFill(showImg, plate);
  const ink = report.error ? null : parseColor(report.before.labelColor);
  results.push({
    ...s,
    report,
    outside: plate ? outsideDiff(showImg, hideImg, plate) : null,
    ring: plate ? ringDiff(showImg, hideImg, plate) : null,
    fill,
    contrast: ink && fill ? contrastRatio(ink, fill) : null,
    inkIsOfficial: ink ? (JSON.stringify(ink) === JSON.stringify(INK_DARK) || JSON.stringify(ink) === JSON.stringify(INK_LIGHT)) : null
  });
}

const failed = [];
const check = (name, ok, detail) => { if (!ok) failed.push({ name, detail: String(detail) }); };
for (const r of results) {
  const tag = theme + '/' + r.structure + '/' + r.state;
  if (r.report.error) { failed.push({ name: tag, detail: r.report.error }); continue; }
  const b = r.report.before;
  check(tag + ' 只有一块底板', b.plates === 1, 'plates=' + b.plates);
  check(tag + ' 底板贴住行', r.report.drift === 0 && r.report.drift2 === 0, r.report.drift + '/' + r.report.drift2);
  check(tag + ' 底板尺寸等于行', r.report.plateHeightDelta === 0 && r.report.plateWidthDelta === 0,
    'h=' + r.report.plateHeightDelta + ' w=' + r.report.plateWidthDelta);
  check(tag + ' 滚动时与行同步', r.report.plateFollowsRow, 'row=' + r.report.rowMove + ' plate=' + r.report.plateMove);
  check(tag + ' 没有外投影', /inset\s*$/.test(b.plateShadow) || b.plateShadow === 'none', b.plateShadow);
  check(tag + ' 官方交互不变', r.report.events.click === 1 && r.report.events.key === 1 && r.report.events.bubbled === 1, JSON.stringify(r.report.events));
  check(tag + ' 不写滚动位置', r.report.writes.top === 1 && r.report.writes.to === 0 && r.report.writes.into === 0, JSON.stringify(r.report.writes));
  check(tag + ' 行外无溢出像素', r.outside && r.outside.max <= 2, JSON.stringify(r.outside));
  check(tag + ' 上下 10px 无暗带', r.ring && r.ring.count === 0 && r.ring.max <= 1, JSON.stringify(r.ring));
  check(tag + ' 字色是官方两档之一', r.inkIsOfficial === true, b.labelColor);
  check(tag + ' 对比度 >= 4.5', r.contrast !== null && r.contrast >= 4.5, r.contrast);
  check(tag + ' 墨色钩子已挂载', b.inkHook === 'function', b.inkHook);
  check(tag + ' 墨色已写入行变量', /\d+,\s*\d+,\s*\d+/.test(b.inkRgb), 'inkRgb=' + b.inkRgb);
  const inkNums = String(b.inkRgb).split(',').map(s => s.trim()).filter(Boolean).join(',');
  const colMatch = /rgba?\(([^)]+)\)/.exec(b.labelColor || '');
  const colNums = colMatch ? colMatch[1].split(',').slice(0, 3).map(s => s.trim()).join(',') : '';
  check(tag + ' 文案吃到墨色', inkNums !== '' && inkNums === colNums, b.labelColor + ' vs ' + b.inkRgb);
}

const summary = {
  theme, edge, outDir,
  scenarios: results.map(r => ({
    structure: r.structure, state: r.state,
    plates: r.report.error ? null : r.report.before.plates,
    kind: r.report.error ? null : (r.report.before.state && r.report.before.state.kind),
    rowPosition: r.report.error ? null : r.report.before.rowPosition,
    anchor: r.report.error ? null : r.report.before.anchor,
    drift: r.report.error ? null : r.report.drift,
    rowMove: r.report.error ? null : r.report.rowMove,
    plateMove: r.report.error ? null : r.report.plateMove,
    shadow: r.report.error ? null : r.report.before.plateShadow,
    events: r.report.error ? null : r.report.events,
    writes: r.report.error ? null : r.report.writes,
    ink: r.report.error ? null : { labelColor: r.report.before.labelColor, arrowColor: r.report.before.arrowColor, inkRgb: r.report.before.inkRgb, detail: r.report.before.inkDetail, probe: r.report.before.probe },
    fill: r.fill, contrast: r.contrast,
    outside: r.outside, ring: r.ring
  })),
  failed
};
fs.writeFileSync(path.join(outDir, 'report-' + theme + '.json'), JSON.stringify(summary, null, 1), 'utf8');
console.log(JSON.stringify({ theme, failed: failed.length, notes: failed.slice(0, 10), outDir }, null, 1));
process.exit(failed.length ? 1 : 0);
