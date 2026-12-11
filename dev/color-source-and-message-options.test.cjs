'use strict';
// Isolated renderer logic only. No Electron, QQ, network or browser is used.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../renderer/index.js'), 'utf8').replace(/\r\n/g, '\n');

function functionSource(name) {
  const marker = 'function ' + name + '(';
  let start = source.indexOf(marker);
  assert(start >= 0, 'missing function ' + name);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  const end = source.indexOf('\n  }', start);
  assert(end > start, 'missing closing brace for ' + name);
  return source.slice(start, end + 4);
}
function declaration(name) {
  const start = source.indexOf('const ' + name + ' =');
  const end = source.indexOf('\n  };', start);
  assert(start >= 0 && end > start);
  return source.slice(start, end + 5);
}
function harness(initial = {}, extract = async () => '#aa3300') {
  const attrs = new Set();
  const styles = new Map();
  const writes = [];
  const derived = [];
  const listeners = new Map();
  const reflows = [];
  const panel = {};
  const context = {
    initial, panel, console, DEFAULT_SOURCE: '#1d9bf0', LL_STORAGE_KEY: 'liuli-dsh-settings',
    document: { body: { dataset: {}, style: { setProperty: (key, value) => styles.set(key, value),
      removeProperty: key => styles.delete(key) }, toggleAttribute: (key, enabled) => enabled ? attrs.add(key) : attrs.delete(key) },
    querySelectorAll: () => [] },
    window: { __liuliPaletteApplied: false, __liuliNameShadow: require('../renderer/name-shadow.js'),
      addEventListener: (name, callback) => listeners.set(name, callback),
      LiuliMCU: { argbFromHex: seed => seed, themeFromSourceColor: seed => ({ seed }) } },
    localStorage: { setItem: (key, value) => writes.push({ key, value }) },
    extractSource: extract, llIsDark: () => false, loadRoles: () => ({ accent: 'tertiary' }),
    deriveVars: (_mcu, theme, dark, roles) => {
      derived.push({ seed: theme.seed, dark, accent: roles.accent });
      return { '--ll-brand': theme.seed, '--ll-on-glass': '#112233', '--ll-on-glass-rgb': '17,34,51' };
    },
    roleVars: (_mcu, theme) => ({ '--ll-bubble-self': theme.seed }),
    sampleWallpaper() {}, syncPopupInk() {}, llApplyGlass() {}, llApplySelectionGlass() {},
    syncSelectionContrast() {}, llApplyModeSettings() {}, refreshPaletteInfo() {}, syncBubbleWidth() {},
    moveSenderIntoBubble() { reflows.push('sender'); }, groupMessages() { reflows.push('group'); },
    scheduleStick() { reflows.push('stick'); }, llApplyPinGroups() {},
    llSyncSettingDependencies() {}, llSyncColorSourceControls() {}, llRefreshVeilSegs() {}, FIELDS: []
  };
  vm.createContext(context);
  const storageStart = source.indexOf("  try {\n    window.addEventListener('storage', function (e) {\n      if (e.key !== LL_STORAGE_KEY");
  const storageEnd = source.indexOf('\n  let llVeilSegRefreshers', storageStart);
  assert(storageStart >= 0 && storageEnd > storageStart);
  vm.runInContext([
    functionSource('llNormalizeColorSeed'), declaration('DEFAULT_SETTINGS'), declaration('LL_GLASS_TINT'), functionSource('llNormalizeSettings'),
    'let llModeCfg = llNormalizeSettings(initial); let llSettingsApplied = true; let llSuppressBroadcast = false;',
    'const llPanelSettings = new Set([panel]); let paletteGeneration = 0;',
    functionSource('applyDynamicPalette'), functionSource('applySettings'), source.slice(storageStart, storageEnd),
    functionSource('llSyncSettingControls'), functionSource('llSyncNameShadowControls'),
    'globalThis.api = { normalize: llNormalizeSettings, seed: llNormalizeColorSeed, apply: applySettings, palette: applyDynamicPalette, current: () => llModeCfg };'
  ].join('\n'), context);
  return { api: context.api, context, attrs, styles, writes, derived, listeners, panel, reflows };
}

test('自定义seed只接受六位十六进制，旧配置默认继续壁纸取色和显示现有名称字段', () => {
  const { api } = harness();
  assert.equal(api.seed(' #Ab90F1 '), '#ab90f1');
  for (const value of ['', '#123', '#12345678', '123456', '#GG0000', '#000000; color:red', null, 123456]) {
    assert.equal(api.seed(value), null);
  }
  const old = api.normalize({ chatStyle: 'tim', avatarPosition: 'top' });
  assert.equal(old.colorSource, 'wallpaper');
  assert.equal(old.customColor, '#1d9bf0');
  assert.equal(old.chatStyle, 'tim');
  assert.equal(old.avatarPosition, 'top');
  assert.equal(old.timSenderPosition, 'outside');
  assert.equal(old.showMessageTitles, true);
  assert.equal(old.showMessageIdentity, true);
  assert.equal(old.truncateMessageNames, false);
  const migrated = api.normalize({ pinCollapsed: true, pinGroup: true });
  assert.equal(Object.hasOwn(migrated, 'pinCollapsed'), false);
  const invalid = api.normalize({ colorSource: 'unknown', customColor: 'url(secret)' });
  assert.equal(invalid.colorSource, 'wallpaper');
  assert.equal(invalid.customColor, '#1d9bf0');
});

test('TIM sender placement normalizes, broadcasts and reflows independently of avatar placement', () => {
  const h = harness({ chatStyle: 'tim' });
  assert.equal(h.api.normalize({ timSenderPosition: 'unknown' }).timSenderPosition, 'outside');
  assert.equal(h.api.normalize({ timSenderPosition: 'inside' }).timSenderPosition, 'inside');
  h.api.apply({ ...h.api.current(), timSenderPosition: 'inside' }, true);
  assert.equal(h.context.document.body.dataset.liuliTimSenderPosition, 'inside');
  assert.equal(h.context.document.body.dataset.liuliAvatarPosition, 'bottom');
  assert.deepEqual(h.reflows, ['sender', 'group', 'stick']);
  assert.equal(JSON.parse(h.writes.at(-1).value).timSenderPosition, 'inside');
  h.reflows.length = 0;
  h.api.apply({ ...h.api.current(), bubbleScale: 120 }, false);
  assert.deepEqual(h.reflows, ['stick']);
  h.reflows.length = 0;
  h.api.apply({ ...h.api.current(), timSenderPosition: 'outside' }, false);
  assert.equal(h.context.document.body.dataset.liuliTimSenderPosition, 'outside');
  assert.deepEqual(h.reflows, ['sender', 'group', 'stick']);
});

test('sender name typography is limited to 10-14px and remains capped by message text', () => {
  const h = harness();
  assert.equal(h.api.normalize({ nameFontSize: 9 }).nameFontSize, 10);
  assert.equal(h.api.normalize({ nameFontSize: 18, messageFontSize: 20 }).nameFontSize, 14);
  assert.equal(h.api.normalize({ nameFontSize: 14, messageFontSize: 12 }).nameFontSize, 12);
  assert.equal(h.api.normalize({ titleFontSize: 14, nameFontSize: 12 }).titleFontSize, 12);

  h.api.apply({ messageFontSize: 20, nameFontSize: 14, titleFontSize: 14 }, false);
  assert.equal(h.styles.get('--ll-name-font-size'), '14px');
  assert.equal(h.styles.get('--ll-title-font-size'), '14px');
});

test('sender name size slider exposes the same 10-14px range as settings normalization', () => {
  const nodes = [];
  const makeNode = tagName => {
    const node = { tagName, style: { setProperty() {} }, dataset: {}, append() {}, appendChild() {}, addEventListener() {} };
    nodes.push(node);
    return node;
  };
  const context = { document: { createElement: makeNode } };
  vm.createContext(context);
  vm.runInContext(functionSource('buildMessageTypeControls') + ';globalThis.build=buildMessageTypeControls;', context);
  context.build(makeNode('DIV'), { messageFontSize: 14, nameFontSize: 12, titleFontSize: 10 });

  const nameSlider = nodes.filter(node => node.type === 'range')[1];
  assert.equal(Number(nameSlider.min), 10);
  assert.equal(Number(nameSlider.max), 14);
});

test('TIM、TG 与原版按气泡模式隐藏无关布局设置与说明，切回后保留原配置；pinColor 保持置灰', () => {
  const makeNode = () => {
    const node = { hidden: false, attrs: {}, disabledClass: false, buttons: [{ disabled: false }, { disabled: false }] };
    node.classList = { toggle: (_name, enabled) => { node.disabledClass = enabled; } };
    node.setAttribute = (name, value) => { node.attrs[name] = value; };
    node.querySelectorAll = () => node.buttons;
    return node;
  };
  const rows = new Map(['avatarPosition', 'timSenderPosition', 'truncateMessageNames', 'pinColor'].map(key => [key, makeNode()]));
  const hints = new Map(['truncateMessageNames'].map(key => [key, { hidden: false }]));
  const context = {
    llModeCfg: { chatStyle: 'tim', timSenderPosition: 'inside', pinGroup: true },
    document: {
      querySelectorAll: selector => {
        const settingMatch = selector.match(/data-liuli-setting="([^"]+)"/);
        if (settingMatch) return [rows.get(settingMatch[1])].filter(Boolean);
        const hintMatch = selector.match(/data-liuli-setting-hint="([^"]+)"/);
        if (hintMatch) return [hints.get(hintMatch[1])].filter(Boolean);
        return [];
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(functionSource('llSyncSettingDependencies') + ';globalThis.sync=llSyncSettingDependencies;', context);

  const cases = [
    ['tim', 'inside', { avatarPosition: true, timSenderPosition: true, truncateMessageNames: true }],
    ['tim', 'outside', { avatarPosition: true, timSenderPosition: true, truncateMessageNames: false }],
    ['tg', 'outside', { avatarPosition: true, timSenderPosition: false, truncateMessageNames: true }],
    ['classic', 'inside', { avatarPosition: false, timSenderPosition: false, truncateMessageNames: false }]
  ];
  for (const [style, timSenderPosition, expected] of cases) {
    context.llModeCfg.chatStyle = style;
    context.llModeCfg.timSenderPosition = timSenderPosition;
    context.sync();
    for (const key of ['avatarPosition', 'timSenderPosition', 'truncateMessageNames']) {
      const enabled = expected[key];
      const row = rows.get(key);
      assert.equal(row.hidden, !enabled, `${style}/${timSenderPosition} ${key} hidden`);
      assert.equal(row.disabledClass, !enabled, `${style}/${timSenderPosition} ${key} class`);
      assert.equal(row.attrs['aria-disabled'], String(!enabled));
      assert(row.buttons.every(button => button.disabled === !enabled));
    }
    assert.equal(hints.get('truncateMessageNames').hidden, !expected.truncateMessageNames);
  }
  context.llModeCfg.pinGroup = false;
  context.sync();
  assert.equal(rows.get('pinColor').hidden, false);
  assert.equal(rows.get('pinColor').disabledClass, true);
});

test('isMiniFishingWindow 识别路由、查询参数和 MiniFishing* 窗口名并同步清除壁纸样式', () => {
  let renderedWith = 'untouched';
  const attrs = new Map();
  const body = {
    dataset: {},
    style: { props: {}, getPropertyValue: k => body.style.props[k] || '', setProperty: (k, v) => { body.style.props[k] = v; } },
    getAttribute: k => attrs.get(k) || null
  };
  const listeners = new Map();
  const context = {
    location: { hash: '#/loading', pathname: '/renderer/index.html', search: '?auxWinWithIpc=1', protocol: 'app:' },
    document: { body },
    window: { __liuliRouteScope: false, dispatchEvent() {} },
    addEventListener: (name, fn) => listeners.set(name, fn),
    Event: class Event { constructor(t) { this.type = t; } },
    llWpLast: { src: 'data:image/png;base64,abc' },
    renderWallpaper: state => { renderedWith = state; }
  };
  vm.createContext(context);
  vm.runInContext([
    functionSource('isMiniFishingWindow'),
    functionSource('installRouteScope'),
    'globalThis.api = { isMini: isMiniFishingWindow, install: installRouteScope };'
  ].join('\n'), context);

  assert.equal(context.api.isMini(), false);
  context.api.install();
  assert.equal(body.dataset.liuliMiniFishing, undefined);

  attrs.set('window-name', 'MiniFishingOpacityWindow');
  assert.equal(context.api.isMini(), true);
  listeners.get('liuli-route')();
  assert.equal(body.dataset.liuliMiniFishing, '1');
  assert.deepEqual(renderedWith, context.llWpLast);

  attrs.delete('window-name');
  context.location.search = '?auxWinWithIpc=1&miniFishingPoolWin=1';
  assert.equal(context.api.isMini(), true);

  context.location.search = '';
  for (const h of ['#/toast-msg', '#/tray-notification']) {
    context.location.hash = h;
    assert.equal(context.api.isMini(), true, h);
  }
  for (const rel of ['assets/liuli.css', 'assets/layout.css', 'assets/integration.css']) {
    const css = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert(css.includes('#/toast-msg') && css.includes('#/tray-notification'), rel + ' missing transparent popup routes');
  }
});

test('自定义颜色沿用MCU和颜色角色派生，不从壁纸提取seed；选色保存规范化seed', async () => {
  let extractions = 0;
  const h = harness({}, async () => { extractions++; return '#aa3300'; });
  h.api.apply({ colorSource: 'custom', customColor: '#AB90F1' }, true);
  await Promise.resolve();
  assert.equal(extractions, 0);
  assert.deepEqual(h.derived, [{ seed: '#ab90f1', dark: false, accent: 'tertiary' }]);
  assert.equal(h.styles.get('--ll-brand'), '#ab90f1');
  assert.equal(h.styles.get('--ll-bubble-self'), '#ab90f1');
  assert.equal(h.context.document.body.dataset.liuliColorSource, 'custom');
  assert.equal(JSON.parse(h.writes.at(-1).value).customColor, '#ab90f1');
});

test('在旧壁纸解码未结束时切换到自定义，旧结果不能覆盖最新seed', async () => {
  let finishWallpaper;
  const h = harness({}, () => new Promise(resolve => { finishWallpaper = resolve; }));
  const old = h.api.palette();
  h.api.apply({ colorSource: 'custom', customColor: '#336699' }, true);
  finishWallpaper('#ff2200');
  await old;
  assert.deepEqual(h.derived.map(item => item.seed), ['#336699']);
  assert.equal(h.context.document.body.dataset.liuliSource, '#336699');
  assert.equal(h.styles.get('--ll-brand'), '#336699');
});

test('跨窗口设置事件更新seed和消息选项，不把收到的配置再次广播', async () => {
  const h = harness();
  h.listeners.get('storage')({ key: 'liuli-dsh-settings', newValue: JSON.stringify({
    colorSource: 'custom', customColor: '#0077AA', showMessageTitles: false, showMessageIdentity: true, truncateMessageNames: false
  }) });
  await Promise.resolve();
  assert.equal(h.styles.get('--ll-brand'), '#0077aa');
  assert.equal(h.panel.customColor, '#0077aa');
  assert.equal(h.writes.length, 0);
  assert(h.attrs.has('data-liuli-hide-message-titles'));
  assert(!h.attrs.has('data-liuli-hide-message-identity'));
  assert(h.attrs.has('data-liuli-full-message-names'));
});

test('三项消息显示开关独立生效；恢复默认时显示头衔、身份和完整昵称', () => {
  const h = harness();
  const options = [
    ['showMessageTitles', 'data-liuli-hide-message-titles'],
    ['showMessageIdentity', 'data-liuli-hide-message-identity'],
    ['truncateMessageNames', 'data-liuli-full-message-names']
  ];
  const allEnabled = Object.fromEntries(options.map(([key]) => [key, true]));
  for (const [key, attribute] of options) {
    h.api.apply({ ...allEnabled, [key]: false }, false);
    for (const [, target] of options) assert.equal(h.attrs.has(target), target === attribute);
  }
  h.api.apply(allEnabled, false);
  for (const [, target] of options) assert(!h.attrs.has(target));
  h.api.apply({}, false);
  for (const [key, target] of options) assert.equal(h.attrs.has(target), key === 'truncateMessageNames');
});

test('bubble spacing scale defaults and clamps independently of font size and maximum width', () => {
  const h = harness();
  assert.equal(h.api.normalize({}).bubbleScale, 100);
  assert.equal(h.api.normalize({ bubbleScale: 10 }).bubbleScale, 80);
  assert.equal(h.api.normalize({ bubbleScale: 200 }).bubbleScale, 140);
  h.api.apply({ bubbleScale: 130, bubbleMaxWidth: 40, messageFontSize: 16, nameFontSize: 12, titleFontSize: 10 }, false);
  assert.equal(h.styles.get('--ll-bubble-scale'), '1.3');
  assert(h.attrs.has('data-liuli-scaled-bubbles'));
  assert.equal(h.styles.get('--ll-message-font-size'), '16px');
  assert.equal(h.styles.get('--ll-name-font-size'), '12px');
  assert.equal(h.styles.get('--ll-title-font-size'), '10px');
  h.api.apply({ ...h.api.current(), bubbleMaxWidth: 100 }, false);
  assert.equal(h.styles.get('--ll-bubble-scale'), '1.3');
  assert.equal(h.styles.get('--ll-message-font-size'), '16px');
  h.api.apply({ ...h.api.current(), bubbleScale: 100 }, false);
  assert(!h.attrs.has('data-liuli-scaled-bubbles'));
});

function mediaHarness() {
  const Node = { ELEMENT_NODE: 1, TEXT_NODE: 3, COMMENT_NODE: 8 };
  function element(classes = [], children = [], tagName = 'DIV') {
    const attrs = new Set();
    const classList = new Set(classes);
    classList.contains = name => classList.has(name);
    return { nodeType: 1, tagName, classList, childNodes: children, dataset: {},
      hasAttribute: key => attrs.has(key), removeAttribute: key => attrs.delete(key),
      toggleAttribute: (key, enabled) => enabled ? attrs.add(key) : attrs.delete(key) };
  }
  const context = { Node, elementsWithin: root => root, llModeCfg: { chatStyle: 'tg' } };
  vm.createContext(context);
  vm.runInContext([functionSource('isImageOnlyContent'), functionSource('isVideoOnlyContent'),
    functionSource('moveSenderIntoBubble'), 'globalThis.api = { video: isVideoOnlyContent, image: isImageOnlyContent, move: moveSenderIntoBubble };'].join('\n'), context);
  return { api: context.api, element, text: textContent => ({ nodeType: 3, textContent }) };
}

test('纯视频结构白名单排除正文、引用、未知附件及图片混合，不误认图片', () => {
  const { api, element: el, text } = mediaHarness();
  const video = () => el(['video-element']);
  const content = children => el(['message-content'], children);
  assert.equal(api.video(content([video()])), true);
  assert.equal(api.video(content([text(' '), el(['mix-message__inner'], [video()])])), true);
  for (const extra of [text('caption'), el(['text-element'], [text('caption')]), el(['reply-element']),
    el(['ark-view-message']), el(['file-element']), el(['pic-element']), el(['unknown-attachment'])]) {
    assert.equal(api.video(content([video(), extra])), false);
  }
  assert.equal(api.video(content([])), false);
  assert.equal(api.video(null), false);
  assert.equal(api.image(content([video()])), false);
  assert.equal(api.video(content([el(['pic-element'])])), false);
  const fileVideo = el(['msg-preview', 'msg-preview--video', 'file-element']);
  assert.equal(api.video(content([fileVideo])), true);
  assert.equal(api.video(content([el(['msg-preview', 'file-element'])])), false);
  assert.equal(api.video(content([el(['file-element'])])), false);
});

test('虚拟消息复用为混合或移除气泡时，清除纯视频标记', () => {
  const { api, element: el, text } = mediaHarness();
  let content = el(['message-content'], [el(['video-element'])]);
  const bubble = el();
  bubble.querySelector = selector => selector === '.message-content' ? content : null;
  const row = el();
  let currentBubble = bubble;
  row.querySelector = selector => selector === '.msg-content-container' ? currentBubble : null;
  api.move([row]);
  assert(row.hasAttribute('data-liuli-video-only'));
  assert(bubble.hasAttribute('data-liuli-video-only'));
  content = el(['message-content'], [el(['video-element']), text('caption')]);
  api.move([row]);
  assert(!row.hasAttribute('data-liuli-video-only'));
  assert(!bubble.hasAttribute('data-liuli-video-only'));
  content = el(['message-content'], [el(['video-element'])]);
  api.move([row]);
  currentBubble = null;
  api.move([row]);
  assert(!row.hasAttribute('data-liuli-video-only'));
});

test('QQ独立视频文件结构被识别，普通文件和附加正文不会隐藏昵称', () => {
  const { api, element: el, text } = mediaHarness();
  const file = el(['file-message--content'], [el(['msg-preview', 'msg-preview--video', 'file-element'])]);
  const wrapper = el(['message-content__wrapper'], [file]);
  const row = el(['message-container', 'file-message']);
  let nameQueries = 0;
  row.querySelector = selector => {
    if (selector === '.file-message--content') return file;
    if (selector === ':scope > .message-content__wrapper') return wrapper;
    if (selector === '.user-name') nameQueries++;
    return null;
  };
  api.move([row]);
  assert(row.hasAttribute('data-liuli-video-only'));
  assert(file.hasAttribute('data-liuli-video-only'));
  assert.equal(nameQueries, 0);
  wrapper.childNodes.push(text('caption'));
  api.move([row]);
  assert(!row.hasAttribute('data-liuli-video-only'));
  assert(!file.hasAttribute('data-liuli-video-only'));
  wrapper.childNodes.pop();
  file.childNodes = [el(['msg-preview', 'file-element'])];
  api.move([row]);
  assert(!row.hasAttribute('data-liuli-video-only'));
  assert(!file.hasAttribute('data-liuli-video-only'));
});

test('TIM inside moves the native sender node and restores its original sibling order; standalone files stay untouched', () => {
  const Node = { ELEMENT_NODE: 1, TEXT_NODE: 3, COMMENT_NODE: 8 };
  function element(classes, children = []) {
    const attrs = new Set();
    const node = { nodeType: 1, tagName: 'DIV', classList: new Set(classes), childNodes: [], dataset: {}, parentNode: null };
    node.classList.contains = name => node.classList.has(name);
    Object.defineProperties(node, {
      parentElement: { get: () => node.parentNode },
      firstChild: { get: () => node.childNodes[0] || null },
      nextSibling: { get: () => node.parentNode?.childNodes[node.parentNode.childNodes.indexOf(node) + 1] || null }
    });
    node.contains = target => node === target || node.childNodes.some(child => child.contains?.(target));
    node.insertBefore = (child, next) => {
      if (child.parentNode) child.parentNode.childNodes.splice(child.parentNode.childNodes.indexOf(child), 1);
      const index = next ? node.childNodes.indexOf(next) : node.childNodes.length;
      assert(index >= 0);
      node.childNodes.splice(index, 0, child); child.parentNode = node;
    };
    node.appendChild = child => node.insertBefore(child, null);
    node.querySelector = selector => {
      const direct = selector.startsWith(':scope > ');
      const className = selector.replace(':scope > ', '').slice(1);
      const find = parent => {
        for (const child of parent.childNodes) {
          if (child.classList?.has(className)) return child;
          const nested = !direct && child.childNodes && find(child);
          if (nested) return nested;
        }
        return null;
      };
      return find(node);
    };
    // In a real DOM, assigning dataset creates its corresponding data-* attr.
    // The production helper checks that attr before clearing a recycled marker.
    node.hasAttribute = key => attrs.has(key) || (key.startsWith('data-') &&
      Object.hasOwn(node.dataset, key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())));
    node.toggleAttribute = (key, enabled) => enabled ? attrs.add(key) : attrs.delete(key);
    for (const child of children) node.appendChild(child);
    return node;
  }
  const content = element(['message-content'], [{ nodeType: 3, textContent: 'hello', parentNode: null }]);
  const bubble = element(['msg-content-container'], [content]);
  const wrapper = element(['message-content__wrapper'], [bubble]);
  const avatar = element(['avatar-span']);
  const name = element(['user-name']);
  let clicks = 0;
  name.onClick = () => clicks++;
  const status = element(['content-status']);
  const row = element(['message-container'], [avatar, name, wrapper, status]);
  const fileName = element(['user-name']);
  const file = element(['file-message--content'], [element(['file-element'])]);
  const fileWrapper = element(['message-content__wrapper'], [file]);
  const fileRow = element(['message-container'], [element(['avatar-span']), fileName, fileWrapper]);
  const fileChildren = [...fileRow.childNodes];
  const originalChildren = [...row.childNodes];
  const context = { Node, WeakMap, llModeCfg: { chatStyle: 'tim', timSenderPosition: 'outside' }, elementsWithin: root => root };
  vm.createContext(context);
  vm.runInContext([functionSource('isImageOnlyContent'), functionSource('isVideoOnlyContent'), functionSource('moveSenderIntoBubble'),
    'globalThis.move=moveSenderIntoBubble;'].join('\n'), context);
  context.move([row, fileRow]);
  assert.deepEqual(row.childNodes, originalChildren);
  for (const style of ['tim', 'tg']) {
    context.llModeCfg.chatStyle = style;
    context.llModeCfg.timSenderPosition = 'inside';
    context.move([row, fileRow]);
    assert.equal(bubble.firstChild, name);
    assert.equal(bubble.dataset.liuliNamed, '1');
    context.move([row, fileRow]);
    name.onClick();
    assert.equal(bubble.firstChild, name);
    assert.deepEqual(fileRow.childNodes, fileChildren);
    assert.equal(fileName.parentNode, fileRow);
    context.llModeCfg.chatStyle = style === 'tg' ? 'classic' : 'tim';
    context.llModeCfg.timSenderPosition = 'outside';
    context.move([row, fileRow]);
    assert.deepEqual(row.childNodes, originalChildren);
    assert.equal(name.nextSibling, wrapper);
    assert.equal(bubble.dataset.liuliNamed, undefined);
  }
  assert.equal(clicks, 2, 'Native sender event was replaced or cloned');
});

function groupingHarness(specs) {
  const area = { scrollTop: 0, getBoundingClientRect: () => ({ width: 600, height: 100, top: 0, bottom: 100 }) };
  const rows = specs.map((spec, index) => {
    const attrs = new Set();
    const ml = { nextElementSibling: null };
    const content = {
      querySelectorAll: () => spec.media || spec.empty || spec.unknown || spec.inlineFace ? [] : [{ textContent: 'hello' }],
      querySelector: selector => selector.startsWith('.face-element ') && spec.inlineFace ? {} : null
    };
    const bubble = { querySelector: () => content, matches: () => !!spec.media };
    const row = { dataset: {}, record: spec.sender ? { chatType: 2, peerUid: spec.peer || 'peer', senderUid: spec.sender,
      msgTime: spec.time ?? 1000 + index, showTimestamp: !!spec.showTimestamp } : null,
      closest: selector => selector === '.ml-item' ? ml : area,
      querySelector: selector => selector === '.msg-content-container' ? bubble :
        selector === ':scope > .message-content__wrapper' ? { getBoundingClientRect: () => ({ top: 10 + index * 40, bottom: 80 + index * 40, height: 70 }) } :
          selector === ':scope > .avatar-span' ? row.avatar : null,
      toggleAttribute: (key, enabled) => enabled ? attrs.add(key) : attrs.delete(key),
      hasAttribute: key => key === 'data-liuli-avatar-g' ? row.dataset.liuliAvatarG !== undefined : attrs.has(key),
      removeAttribute: key => key === 'data-liuli-avatar-g' ? delete row.dataset.liuliAvatarG : attrs.delete(key), ml };
    row.avatar = { dataset: {}, style: { transform: '' }, offsetHeight: 32, closest: () => row, getAttribute: () => null };
    return row;
  });
  rows.forEach((row, index) => {
    const next = rows[index + 1]?.ml || null;
    const separator = specs[index].separatorAfter;
    if (!separator) { row.ml.nextElementSibling = next; return; }
    const stamp = { nodeType: 1, style: { display: separator === 'visible-time' ? 'block' : '' } };
    const wrapper = { nodeType: 1, matches: selector => selector === '.message', childNodes: [stamp] };
    const hiddenSystem = { nodeType: 1, matches: () => false, childNodes: [], display: 'none' };
    row.ml.nextElementSibling = { nodeType: 1, matches: selector => selector === '.ml-item',
      childNodes: ['hidden-time', 'visible-time'].includes(separator) ? [wrapper] : [hiddenSystem],
      querySelectorAll: () => ['hidden-time', 'visible-time', 'mixed-time-system'].includes(separator) ? [stamp] : [],
      nextElementSibling: next };
    if (separator === 'mixed-time-system') row.ml.nextElementSibling.childNodes = [wrapper, hiddenSystem];
  });
  area.querySelectorAll = selector => selector === '.message-container' ? rows :
    rows.map(row => row.avatar).filter(avatar => avatar.dataset.liuliTy !== undefined);
  const context = { llModeCfg: { chatStyle: 'tim', avatarPosition: 'bottom', scrollTime: true }, console: { warn() {} },
    window: { LiuliQQ: { messageRecord: row => row.record } },
    getComputedStyle: node => ({ display: node.display }),
    document: { querySelector: () => null, querySelectorAll: selector => selector === '.chat-msg-area .message-container' ? rows :
      selector === '.chat-msg-area .avatar-span[data-liuli-ty]' ? area.querySelectorAll('.avatar-span[data-liuli-ty]') : [area] } };
  vm.createContext(context);
  vm.runInContext(functionSource('groupMessages') + ';globalThis.group=groupMessages;', context);
  return { context, rows, group: context.group };
}

test('native loaded neighbors keep virtual edge groups stable and reflect real deletion immediately', () => {
  const h = groupingHarness(Array.from({ length: 8 }, () => ({ sender: 'a' })));
  let native = h.rows.map((row, index) => Object.assign(row.record, {
    msgId: String(index), msgType: 2, elements: [{ elementType: 1, textElement: { content: 'hello' } }]
  }));
  let reads = 0;
  h.context.window.LiuliQQ.loadedMessageSequence = () => {
    reads++;
    const snapshot = [...native];
    return { neighbors(record) {
      const index = snapshot.indexOf(record);
      return index < 0 ? null : { previous: snapshot[index - 1] || null, next: snapshot[index + 1] || null };
    } };
  };
  const mount = (from, to) => {
    const rows = h.rows.slice(from, to);
    rows.forEach((row, index) => {
      row.ml.previousElementSibling = rows[index - 1]?.ml || null;
      row.ml.nextElementSibling = rows[index + 1]?.ml || null;
    });
    h.context.document.querySelectorAll = selector => selector === '.chat-msg-area .message-container' ? rows : [];
    h.group();
    return rows.map(row => row.dataset.liuliG);
  };
  assert.deepEqual(mount(0, 5), ['first', 'mid', 'mid', 'mid', 'mid']);
  assert.deepEqual(mount(2, 6), ['mid', 'mid', 'mid', 'mid']);
  assert.deepEqual(mount(2, 8), ['mid', 'mid', 'mid', 'mid', 'mid', 'last']);
  assert.equal(reads, 3, 'Native sequence was scanned once per row instead of once per message area');
  native = native.slice(2);
  assert.deepEqual(mount(2, 6), ['first', 'mid', 'mid', 'mid'], 'A deleted native predecessor survived in a stale adjacency cache');
});

test('native edge extension rejects system, unknown media, peer and reverse-time records; mounted barriers remain authoritative', () => {
  const previous = { chatType: 2, peerUid: 'peer', senderUid: 'a', msgTime: 900, msgId: 'old', msgType: 2,
    elements: [{ elementType: 1, textElement: { content: 'previous' } }] };
  for (const override of [
    { msgType: 5, elements: [{ elementType: 8, grayTipElement: {} }] },
    { elements: [{ elementType: 99, unknownElement: {} }] },
    { elements: [{ elementType: 2 }] },
    { elements: [{ elementType: 7, replyElement: {} }, { elementType: 1, textElement: { content: 'reply' } }] },
    { peerUid: 'other' }, { chatType: 1 }, { senderUid: 'b' }, { msgTime: 2000 }, { recallTime: 1 }
  ]) {
    const h = groupingHarness([{ sender: 'a' }]);
    h.rows[0].record.msgId = 'current';
    h.context.window.LiuliQQ.loadedMessageSequence = () => ({ neighbors: () => ({ previous: { ...previous, ...override }, next: null }) });
    h.group();
    assert.equal(h.rows[0].dataset.liuliG, 'single', JSON.stringify(override));
    assert.equal(h.rows[0].dataset.liuliAvatarG, 'single', JSON.stringify(override));
  }
  for (const elements of [[{ elementType: 1, textElement: { content: 'ordinary' } }], [{ elementType: 6, faceElement: { faceIndex: 1 } }]]) {
    const h = groupingHarness([{ sender: 'a' }]); h.rows[0].record.msgId = 'current';
    h.context.window.LiuliQQ.loadedMessageSequence = () => ({ neighbors: () => ({ previous: { ...previous, elements }, next: null }) });
    h.group();
    assert.equal(h.rows[0].dataset.liuliG, 'last'); assert.equal(h.rows[0].dataset.liuliAvatarG, 'last');
  }
  for (const media of [
    { msgType: 2, elements: [{ elementType: 2, picElement: {} }] },
    { msgType: 17, elements: [{ elementType: 11, marketFaceElement: {} }] }
  ]) {
    const h = groupingHarness([{ sender: 'a' }]); h.rows[0].record.msgId = 'current';
    h.context.window.LiuliQQ.loadedMessageSequence = () => ({ neighbors: () => ({ previous: { ...previous, ...media }, next: null }) });
    h.group();
    assert.equal(h.rows[0].dataset.liuliG, 'single');
    assert.equal(h.rows[0].dataset.liuliAvatarG, 'last');
    h.context.llModeCfg.chatStyle = 'tg';
    h.group();
    assert.equal(h.rows[0].dataset.liuliG, 'last');
  }
  const h = groupingHarness([{ sender: 'a', separatorAfter: 'hidden-system' }, { sender: 'a' }]);
  h.rows[0].record.msgId = 'a'; h.rows[1].record.msgId = 'b';
  h.rows[1].ml.previousElementSibling = h.rows[0].ml.nextElementSibling;
  h.context.window.LiuliQQ.loadedMessageSequence = () => ({ neighbors: record => record === h.rows[0].record ?
    { previous: null, next: h.rows[1].record } : { previous: h.rows[0].record, next: null } });
  h.group();
  assert.deepEqual(h.rows.map(row => row.dataset.liuliG), ['single', 'single']);
});

test('TIM avatar groups include media while text shapes remain isolated; TG and classic keep their grouping contract', () => {
  const h = groupingHarness([{ sender: 'a' }, { sender: 'a', media: 'voice' }, { sender: 'a', media: 'file' },
    { sender: 'a', media: 'image' }, { sender: 'a' }]);
  h.group();
  assert.deepEqual(h.rows.map(row => row.dataset.liuliAvatarG), ['first', 'mid', 'mid', 'mid', 'last']);
  assert.deepEqual(h.rows.map(row => row.dataset.liuliG), ['single', 'single', 'single', 'single', 'single']);
  assert.deepEqual(h.rows.map(row => row.hasAttribute('data-liuli-tim-text')), [true, false, false, false, true]);
  h.context.llModeCfg.chatStyle = 'tg'; h.group();
  assert.deepEqual(h.rows.map(row => row.dataset.liuliG), ['first', 'mid', 'mid', 'mid', 'last']);
  assert(h.rows.every(row => row.dataset.liuliAvatarG === undefined));
  h.context.llModeCfg.chatStyle = 'classic'; h.group();
  assert(h.rows.every(row => row.dataset.liuliG === 'single'));
});

test('TG and TIM group consecutive senders while retaining native row boundaries', () => {
  for (const mode of ['tg', 'tim']) for (const [name, specs, expected] of [
    ['unknown', [{ sender: 'a' }, {}, { sender: 'a' }], ['single', '', 'single']],
    ['peer', [{ sender: 'a' }, { sender: 'a', peer: 'other' }], ['single', 'single']],
    ['system', [{ sender: 'a', separatorAfter: true }, { sender: 'a' }], ['single', 'single']],
    ['timestamp', [{ sender: 'a' }, { sender: 'a', showTimestamp: true }], ['first', 'last']],
    ['hidden-time', [{ sender: 'a', separatorAfter: 'hidden-time' }, { sender: 'a' }], ['single', 'single']],
    ['visible-time', [{ sender: 'a', separatorAfter: 'visible-time' }, { sender: 'a' }], ['single', 'single']],
    ['hidden-system', [{ sender: 'a', separatorAfter: 'hidden-system' }, { sender: 'a' }], ['single', 'single']],
    ['mixed-time-system', [{ sender: 'a', separatorAfter: 'mixed-time-system' }, { sender: 'a' }], ['single', 'single']],
    ['exact300', [{ sender: 'a', time: 1000 }, { sender: 'a', time: 1300 }], ['first', 'last']],
    ['over300', [{ sender: 'a', time: 1000 }, { sender: 'a', time: 2316, showTimestamp: true }], ['first', 'last']],
    ['reverse', [{ sender: 'a', time: 1000 }, { sender: 'a', time: 999 }], ['single', 'single']]
  ]) {
    const h = groupingHarness(specs); h.context.llModeCfg.chatStyle = mode; h.group();
    assert.deepEqual(h.rows.map(row => mode === 'tim' ? row.dataset.liuliAvatarG : row.dataset.liuliG), expected, mode + '/' + name);
  }
});

test('TIM inline-face-only messages retain text shapes and grouping; empty, unknown and media content remain excluded', () => {
  const h = groupingHarness([{ sender: 'a' }, { sender: 'a', inlineFace: true }, { sender: 'a' },
    { sender: 'a', empty: true }, { sender: 'a', unknown: true },
    ...['market-face', 'lottie', 'image', 'voice', 'file', 'video', 'skin'].map(media => ({ sender: 'a', media, inlineFace: true }))]);
  h.group();
  assert.deepEqual(h.rows.slice(0, 3).map(row => row.dataset.liuliG), ['first', 'mid', 'last']);
  assert.deepEqual(h.rows.map(row => row.hasAttribute('data-liuli-tim-text')),
    [true, true, true, false, false, false, false, false, false, false, false, false]);
  assert(h.rows.slice(3).every(row => row.dataset.liuliG === 'single'));
  assert.deepEqual(h.rows.map(row => row.dataset.liuliAvatarG),
    ['first', ...Array(h.rows.length - 2).fill('mid'), 'last'], 'Shape classification must not split sender/avatar groups');
});

test('scroll timestamp prompt is opt-in and does not change native grouping boundaries', () => {
  const { api } = harness();
  assert.equal(api.normalize({}).scrollTime, false);
  assert.equal(api.normalize({ scrollTime: 'true' }).scrollTime, false);
  assert.equal(api.normalize({ scrollTime: true }).scrollTime, true);
  const h = groupingHarness([{ sender: 'a', separatorAfter: 'visible-time' }, { sender: 'a' }]);
  for (const enabled of [false, true]) {
    h.context.llModeCfg.scrollTime = enabled;
    h.group();
    assert.deepEqual(h.rows.map(row => row.dataset.liuliG), ['single', 'single']);
    assert.deepEqual(h.rows.map(row => row.dataset.liuliAvatarG), ['single', 'single']);
  }
});

test('滚动期样式失效热点已消解：无宽屏 :has()、无通配后缀及 [data-liuli-g] 反查，且 syncShellMarkers 同步 data-liuli-wide', () => {
  const readAsset = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  for (const rel of ['assets/layout.css', 'assets/layout-custom.css']) {
    const css = readAsset(rel);
    assert(!css.includes(':has(.global-container.container--wide)'), rel + ' still uses :has(.global-container.container--wide)');
    assert(css.includes('[data-liuli-wide]'), rel + ' missing [data-liuli-wide]');
  }
  const bubbles = readAsset('assets/bubbles.css');
  assert(!bubbles.includes("> [class*='avatar']"), "bubbles.css still uses > [class*='avatar']");
  assert(!/\.message:has\([^)]*\[data-liuli-g\]/.test(bubbles), 'bubbles.css still uses .message:has(...[data-liuli-g])');
  assert(!bubbles.includes("[data-liuli-quote-root='1'] [class*='name'] *"), 'bubbles.css still uses universal descendant under quote-root name');
  assert(!bubbles.includes("[data-liuli-quote-root='1'] [class*='nick'] *"), 'bubbles.css still uses universal descendant under quote-root nick');

  for (const rel of ['assets/bubbles.css', 'assets/lists.css', 'assets/avatar-compact.css', 'assets/scroll-time.css', 'assets/markdown.css']) {
    const activeHas = readAsset(rel).split(/\r?\n/).filter(l => l.includes(':has(') && !/^\s*(?:\/\*|\*)/.test(l));
    assert.equal(activeHas.length, 0, rel + ' still contains :has(): ' + activeHas[0]);
  }
  const customHas = readAsset('assets/layout-custom.css')
    .split(/\r?\n/)
    .filter(l => !/^\s*(?:\/\*|\*)/.test(l) && l.replace(/:has\(:focus-visible\)/g, '').includes(':has('));
  assert.equal(customHas.length, 0, 'assets/layout-custom.css still contains :has(): ' + customHas[0]);
  const layoutHas = readAsset('assets/layout.css').split(/\r?\n/).filter(l => /body[^ ,{]*:has\(|:not\(:has\(\*\)\)/.test(l));
  assert.equal(layoutHas.length, 0, 'layout.css still contains hot :has(): ' + layoutHas[0]);
  assert(source.includes("if (file === 'settings-page.css' && !hash.startsWith('#/setting')) return '';"),
    'settings-page.css must be route-gated to #/setting');

  assert(!readAsset('assets/motion.css').includes(':has(> .q-context-menu-item):not(#ll) > :not(.q-context-sub-menu__container)'),
    'motion.css still uses universal > :not(...) under :has()');
  assert(!/\.q-badge-num[^\n{]*\*/.test(readAsset('assets/lists.css')), 'lists.css still uses universal .q-badge-num ... *');
  assert(!/\[class\*='text-link'\]\s*\*/.test(readAsset('assets/details.css')), "details.css still uses [class*='text-link'] *");
  const typo = readAsset('assets/typography.css');
  assert(!typo.includes("[class*='msg-divider'] > *") && !typo.includes("[class*='unread-divider'] > *"),
    'typography.css still uses universal divider > *');

  const syncStart = source.indexOf('function syncShellMarkers()');
  const syncEnd = source.indexOf('const observer = new MutationObserver', syncStart);
  assert(syncStart > 0 && syncEnd > syncStart);
  const syncSrc = source.slice(syncStart, syncEnd);
  assert(syncSrc.includes('container--wide') && syncSrc.includes("'data-liuli-wide'"),
    'syncShellMarkers must maintain data-liuli-wide');
  const shellClassLine = source.slice(source.indexOf('const shellClass ='), source.indexOf('\n', source.indexOf('const shellClass =')));
  assert(shellClassLine.includes('container--wide'), 'shellClass must include container--wide');

  const fwdStart = source.indexOf('function syncForwardBars()');
  const fwdEnd = source.indexOf('function syncContactMarkers', fwdStart);
  assert(fwdStart > 0 && fwdEnd > fwdStart);
  const fwdSrc = source.slice(fwdStart, fwdEnd);
  assert(fwdSrc.includes("querySelector(':scope > .msg-input')"), 'syncForwardBars must require a sibling .msg-input');
});

test('llMarkdownPass renders inline markdown in forwarded windows and leaf forward cards without clobbering mixed elements', () => {
  const makeNode = (classes = [], opts = {}) => {
    const cls = new Set(classes);
    const node = {
      children: opts.children || [],
      parentElement: opts.parentElement || null,
      textContent: opts.textContent || '',
      innerHTML: undefined,
      classList: {
        contains: c => cls.has(c),
        add: c => cls.add(c),
        remove: c => cls.delete(c),
        has: c => cls.has(c)
      },
      closest: sel => {
        const parts = sel.split(',').map(s => s.trim().replace(/^\./, ''));
        for (let cur = node; cur; cur = cur.parentElement) {
          if (parts.some(p => cur.classList.contains(p))) return cur;
        }
        return null;
      },
      querySelectorAll: () => []
    };
    return node;
  };
  const mc1 = makeNode(['message-container']);
  const box1 = makeNode(['message-content'], { parentElement: mc1 });
  const tn1 = makeNode(['text-normal'], { parentElement: box1, textContent: '**bold** `code`' });
  const mc2 = makeNode(['message-container']);
  const teLeaf = makeNode(['text-element'], { parentElement: mc2, textContent: '~~del~~ ||spoiler||' });
  const fwdCard = makeNode(['forward-msg']);
  const fwdLeaf = makeNode(['fwd-content'], { parentElement: fwdCard, textContent: 'Alice: **hi** `x`' });
  const fwdMixedCard = makeNode(['forward-msg']);
  const fwdMixed = makeNode(['fwd-content'], { parentElement: fwdMixedCard, textContent: '**ignored**', children: [makeNode(['preview-author'])] });
  const mcMixed = makeNode(['message-container']);
  const innerTn = makeNode(['text-normal'], { parentElement: null, textContent: '**inner**' });
  const teMixed = makeNode(['text-element'], { parentElement: mcMixed, textContent: '**inner**', children: [innerTn] });
  innerTn.parentElement = teMixed;

  const store = new Map();
  const root = {
    matches: () => false,
    querySelectorAll: sel => {
      assert(sel.includes('.message-container .text-normal') && sel.includes('.forward-msg .fwd-content'));
      return [tn1, teLeaf, fwdLeaf, fwdMixed, teMixed, innerTn];
    }
  };
  const ctx = {
    window: { __liuliMarkdown: require('../renderer/markdown.js') },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    document: { body: root }
  };
  vm.createContext(ctx);
  vm.runInContext([
    functionSource('elementsWithin'),
    source.slice(source.indexOf("  const LL_MD_KEY = 'liuli-md-render';"), source.indexOf('  function llBuildSwitchRow('))
  ].join('\n'), ctx);

  ctx.llMarkdownPass(root);
  assert.equal(tn1.innerHTML, '<strong>bold</strong> <code>code</code>');
  assert(box1.classList.has('ll-inline-md'));
  assert.equal(teLeaf.innerHTML, '<del>del</del> <span class="ll-spoiler">spoiler</span>');
  assert(mc2.classList.has('ll-inline-md'));
  assert.equal(fwdLeaf.innerHTML, 'Alice: <strong>hi</strong> <code>x</code>');
  assert(fwdCard.classList.has('ll-inline-md'));
  assert.equal(fwdMixed.innerHTML, undefined);
  assert.equal(teMixed.innerHTML, undefined);
  assert.equal(innerTn.innerHTML, '<strong>inner</strong>');
  assert(mcMixed.classList.has('ll-inline-md'));

  store.set('liuli-md-render', '0');
  ctx.llMarkdownPass(root);
  assert.equal(tn1.textContent, '**bold** `code`');
  assert.equal(teLeaf.textContent, '~~del~~ ||spoiler||');
  assert.equal(fwdLeaf.textContent, 'Alice: **hi** `x`');
  assert.equal(innerTn.textContent, '**inner**');
  assert(!box1.classList.has('ll-inline-md') && !mc2.classList.has('ll-inline-md') && !fwdCard.classList.has('ll-inline-md'));
});

test('第三轮滚动性能优化：主窗免除通用字体/过渡/选色扫描，aux 动画与 panel 样式按需注入', () => {
  const themeDir = path.join(__dirname, '..');
  const stripCss = text => text.replace(/\/\*[\s\S]*?\*\//g, '');
  const markdownCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/markdown.css'), 'utf8'));
  const motionCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/motion.css'), 'utf8'));
  const panelCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/panel.css'), 'utf8'));
  const integrationCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/integration.css'), 'utf8'));
  const liuliCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/liuli.css'), 'utf8'));
  const tokensCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/qq-tokens.css'), 'utf8'));
  const scrollTimeCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/scroll-time.css'), 'utf8'));
  const inputBarCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/input-bar.css'), 'utf8'));
  const bubblesCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/bubbles.css'), 'utf8'));
  const avatarCompactCss = stripCss(fs.readFileSync(path.join(themeDir, 'assets/avatar-compact.css'), 'utf8'));
  const qqJs = fs.readFileSync(path.join(themeDir, 'renderer/qq.js'), 'utf8');

  assert(!/body\[data-ll-font\]\s+\*/.test(markdownCss), 'markdown.css must not match every element via * for font-family');
  assert(!/#app\s*>\s*\*/.test(motionCss), 'motion.css must not evaluate #app > * in the main window');
  assert(!/\.liuli-embedded\s*>\s*\*/.test(motionCss), 'motion.css must not keep .liuli-embedded > * in the main window');
  assert(!/\.msg-content-container\s*>\s*:not\(\.user-name\)/.test(bubblesCss), 'bubbles.css must not keep .msg-content-container > :not(.user-name)');
  assert(!/\.container--personalization\)\s*:is\(\.text-element,\s*\.text-normal\)/.test(bubblesCss), 'bubbles.css must split trailing :is(.text-element, .text-normal)');
  assert(/\.chat-msg-area\s+\.ml-item\s*>\s*\.message\s*\{\s*padding-bottom:\s*0\s*!important/.test(bubblesCss), 'bubbles.css must strip native .message padding-bottom on mount');
  assert(/:scope\[data-liuli-chat-style='tim'\]\s+\.message-container:is\(\.message-container--others,\s*\[data-liuli-side='others'\],\s*:not\(\.message-container--self\)/.test(bubblesCss), 'bubbles.css must match TIM others grid columns on mount before data-liuli-side');
  assert(/\.ml-item\s+\.message-container\s*\{\s*box-sizing:\s*border-box;\s*min-block-size:\s*34px\s*!important/.test(avatarCompactCss), 'avatar-compact.css must reserve 34px min-block-size on mount');
  assert(!/::view-transition-/.test(panelCss), 'panel.css must not keep global ::view-transition rules active');
  assert(/#liuli-toast\b/.test(integrationCss), 'integration.css keeps #liuli-toast available at boot');
  assert(!/^\s*::-webkit-scrollbar/m.test(liuliCss), 'liuli.css must scope scrollbar rules to scroll containers');
  assert(!/\[class\*='lucky-money'\]/.test(tokensCss), 'qq-tokens.css must target concrete lucky-money classes');
  assert(!/:is\([^)]*\)\s*\{/.test(scrollTimeCss), 'scroll-time.css must avoid trailing :is(...)');
  assert(!/:has\(\.chat-func-bar\.liuli-expanded\)/.test(inputBarCss), 'input-bar.css must use data-liuli-func-open instead of :has()');

  assert(source.includes("if (file === 'panel.css' && !hash.startsWith('#/setting')) return '';"));
  assert(source.includes('ensurePanelStyles()'));
  assert(source.includes('liveTranscripts'));
  assert(source.includes('dirtyRoots'));
  assert(qqJs.includes('byId(id)'));

  const listeners = new Map();
  let now = 1000;
  let scheduledQueries = 0;
  const scrollRoot = {
    isConnected: true,
    matches: sel => sel.includes('.chat-msg-area'),
    closest: sel => (sel.includes('.chat-msg-area') ? scrollRoot : null),
    querySelectorAll: () => {
      scheduledQueries++;
      return [];
    },
    style: { cssText: '', getPropertyValue: () => '', getPropertyPriority: () => '' },
    getAttribute: () => null,
    children: [],
    textContent: ''
  };
  const ctx = {
    WeakMap,
    Map,
    Set,
    TEXT_SELECTORS: ['.text-normal'],
    DIM_COLORS: new Set(),
    QQ_COLOR_MAP: {},
    elementsWithin: (root, sel) => {
      const list = [...root.querySelectorAll(sel)];
      if (root.matches?.(sel)) list.unshift(root);
      return list;
    },
    performance: { now: () => now },
    document: {
      hidden: false,
      addEventListener: (name, fn) => listeners.set(name, fn),
      removeEventListener: () => {}
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ color: 'rgb(255, 255, 255)' })
  };
  vm.createContext(ctx);
  vm.runInContext(functionSource('createMessageColorRepair'), ctx);
  const repair = ctx.createMessageColorRepair();
  listeners.get('wheel')({ target: scrollRoot });
  repair.invalidate(scrollRoot, true);
  assert.equal(scheduledQueries, 0, 'scrolling invalidation in chat area must defer * querySelectorAll until idle');
  now += 250;
  repair.flush();
  assert.equal(scheduledQueries, 1, 'idle flush must process deferred dirty roots');
});

test('运行时活跃模式 CSS 编译：展平 @scope、裁剪非当前模式规则并保留瞬态 body 状态规则', () => {
  const snippet = [
    'const STABLE_BODY_ATTRS = ' + source.slice(source.indexOf('[' , source.indexOf('const STABLE_BODY_ATTRS =')), source.indexOf('];', source.indexOf('const STABLE_BODY_ATTRS =')) + 2),
    'const STABLE_BODY_ATTRS_SET = new Set(STABLE_BODY_ATTRS);',
    functionSource('splitSelectorList'),
    functionSource('leadingSelectorCompound'),
    functionSource('isStableCompoundSuffix'),
    functionSource('isStableBodyCondition'),
    functionSource('parseThemeTemplate'),
    functionSource('compileActiveThemeCss')
  ].join('\n');

  const noSheetCtx = {};
  vm.createContext(noSheetCtx);
  vm.runInContext(snippet, noSheetCtx);
  assert.equal(
    noSheetCtx.compileActiveThemeCss('@scope (body) { .x { color: red; } }', { matches: () => true }),
    '@scope (body) { .x { color: red; } }',
    'missing CSSStyleSheet must fall back to raw CSS'
  );

  function CSSStyleRule() {}
  function CSSScopeRule() {}
  function FakeSheet() { this.cssRules = []; }
  FakeSheet.prototype.replaceSync = function (text) {
    // Expect pre-parsed sentinel payload from test helper.
    this.cssRules = text.__rules || [];
  };
  const ctx = { Map, Set, RegExp, CSSStyleSheet: FakeSheet };
  vm.createContext(ctx);
  vm.runInContext(snippet, ctx);

  const mkStyle = (selectorText, cssText) => Object.assign(new CSSStyleRule(), {
    selectorText,
    style: { cssText },
    cssText: `${selectorText} { ${cssText} }`
  });
  const mkScope = (start, children) => Object.assign(new CSSScopeRule(), {
    start,
    end: '',
    cssRules: children,
    cssText: `@scope (${start}) { ${children.map(c => c.cssText).join('\n')} }`
  });

  const payload = Object.assign(new String('fixture-css'), {
    __rules: [
      mkScope("body:not([data-liuli-chat-style='classic'])", [
        mkStyle('.msg-content-container', 'border-radius: 14px;'),
        mkStyle(":scope[data-liuli-chat-style='tg'] .row, :scope[data-liuli-chat-style='tim'] .row", 'gap: 8px;'),
        mkStyle(":scope[data-liuli-func-open='1'] .chat-input-area", 'z-index: 40;'),
        mkStyle("[data-liuli-other-solid] .tail", 'width: 10px;')
      ]),
      mkStyle("body[data-liuli-dark='0'] .bubble, body[data-liuli-dark='1'] .bubble", 'color: red;'),
      { cssText: '@keyframes ll-spin { from { opacity: 0; } to { opacity: 1; } }' }
    ]
  });

  const timDarkBody = {
    matches: sel => {
      if (sel === "body:not([data-liuli-chat-style='classic'])") return true;
      if (sel === "body[data-liuli-chat-style='tg']") return false;
      if (sel === "body[data-liuli-chat-style='tim']") return true;
      if (sel === "body[data-liuli-dark='0']") return false;
      if (sel === "body[data-liuli-dark='1']") return true;
      throw new Error('unexpected matches call: ' + sel);
    }
  };
  const compiledTim = ctx.compileActiveThemeCss(payload, timDarkBody);
  assert(!compiledTim.includes('@scope'), 'CSSScopeRule on body must be flattened');
  assert(compiledTim.includes('.msg-content-container { border-radius: 14px; }'));
  assert(!compiledTim.includes("data-liuli-chat-style='tg'"), 'inactive tg selector must be pruned');
  assert(compiledTim.includes(":is(body, .ll-sp)[data-liuli-chat-style='tim'] .row { gap: 8px; }"));
  assert(compiledTim.includes(":is(body, .ll-sp)[data-liuli-func-open='1'] .chat-input-area { z-index: 40; }"), 'transient body attr rule must be kept');
  assert(compiledTim.includes('[data-liuli-other-solid] .tail { width: 10px; }'), 'non-body transient rule must be kept');
  assert(!compiledTim.includes("data-liuli-dark='0'") && compiledTim.includes("body[data-liuli-dark='1'] .bubble { color: red; }"));
  assert(compiledTim.includes('@keyframes ll-spin'));

  const classicBody = {
    matches: sel => {
      if (sel === "body:not([data-liuli-chat-style='classic'])") return false;
      return sel === "body[data-liuli-dark='1']";
    }
  };
  const compiledClassic = ctx.compileActiveThemeCss(payload, classicBody);
  assert(!compiledClassic.includes('.msg-content-container'), 'classic mode must drop entire non-classic @scope');
  assert(compiledClassic.includes('@keyframes ll-spin'));

  const themeDir = path.join(__dirname, '..');
  const bgPerf = fs.readFileSync(path.join(themeDir, 'renderer/background-performance.js'), 'utf8');
  const swGuard = fs.readFileSync(path.join(themeDir, 'renderer/switch-motion-guard.js'), 'utf8');
  const sidePane = fs.readFileSync(path.join(themeDir, 'renderer/side-pane-motion.js'), 'utf8');
  const bubblesCss = fs.readFileSync(path.join(themeDir, 'assets/bubbles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert(bgPerf.includes('observer.disconnect()'), 'background-performance must disconnect observer when active');
  assert(swGuard.includes('observer.disconnect()'), 'switch-motion-guard must only observe during pending switch');
  assert(sidePane.includes('geometry.pane.isConnected && geometry.column.isConnected'), 'side-pane-motion must short-circuit connected geometry');
  assert(!bubblesCss.includes('& >'), 'bubbles.css must avoid CSS nesting rules');

  // 回归：经典模式外置昵称规则不得位于排除 classic 的 @scope 内。
  const nonClassicScope = /@scope\s*\(\s*body:not\(\[data-liuli-chat-style='classic'\]\)\s*\)\s*\{/;
  let inNonClassic = false, depth = 0, scopeDepth = -1;
  for (const line of bubblesCss.split(/\r?\n/)) {
    if (nonClassicScope.test(line)) { inNonClassic = true; scopeDepth = depth; }
    else if (inNonClassic && line.includes("[data-liuli-chat-style='classic']")) {
      assert.fail('bubbles.css classic selector found inside non-classic @scope: ' + line.trim());
    }
    depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
    if (inNonClassic && depth <= scopeDepth) { inNonClassic = false; scopeDepth = -1; }
  }
  assert(
    bubblesCss.includes("body[data-liuli-chat-style='classic'] .message-container > .user-name,"),
    'bubbles.css must place classic nickname grid rule outside non-classic @scope'
  );

  // 回归：syncActiveThemeCss 缓存键需区分缺失属性（null）与空值布尔属性（""）。
  const attrs = new Map([['data-liuli-chat-style', 'tg']]);
  const styleEl = { textContent: '' };
  let compileCalls = 0;
  const syncCtx = {
    document: {
      body: {
        classList: { contains: () => false },
        getAttribute: name => (attrs.has(name) ? attrs.get(name) : null),
        matches: sel => {
          if (sel === 'body[data-liuli-wide]') return attrs.has('data-liuli-wide');
          if (sel === 'body[data-liuli-scroll-time]') return attrs.has('data-liuli-scroll-time');
          return true;
        }
      }
    },
    ensureStyle: () => styleEl,
    compileActiveThemeCss: (raw, body) => {
      compileCalls++;
      return (body.matches('body[data-liuli-wide]') ? 'WIDE' : 'NARROW') + '|' +
        (body.matches('body[data-liuli-scroll-time]') ? 'CAPSULE' : 'NATIVE');
    }
  };
  vm.createContext(syncCtx);
  vm.runInContext([
    'const STABLE_BODY_ATTRS = ' + source.slice(source.indexOf('[', source.indexOf('const STABLE_BODY_ATTRS =')), source.indexOf('];', source.indexOf('const STABLE_BODY_ATTRS =')) + 2),
    "let rawThemeCss = 'raw';",
    "let activeThemeCssKey = '';",
    functionSource('syncActiveThemeCss')
  ].join('\n'), syncCtx);
  syncCtx.syncActiveThemeCss();
  assert.equal(styleEl.textContent, 'NARROW|NATIVE');
  assert.equal(compileCalls, 1);
  // 空值布尔属性切入：从 null -> "" 必须触发重编译。
  attrs.set('data-liuli-wide', '');
  syncCtx.syncActiveThemeCss();
  assert.equal(styleEl.textContent, 'WIDE|NATIVE', 'empty data-liuli-wide attribute must invalidate cache');
  assert.equal(compileCalls, 2);
  attrs.set('data-liuli-scroll-time', '');
  syncCtx.syncActiveThemeCss();
  assert.equal(styleEl.textContent, 'WIDE|CAPSULE', 'empty data-liuli-scroll-time attribute must invalidate cache');
  assert.equal(compileCalls, 3);
  // 再次调用且属性不变应命中缓存。
  syncCtx.syncActiveThemeCss();
  assert.equal(compileCalls, 3);
  // 移除空值布尔属性：从 "" -> null 必须再次触发重编译。
  attrs.delete('data-liuli-wide');
  syncCtx.syncActiveThemeCss();
  assert.equal(styleEl.textContent, 'NARROW|CAPSULE', 'removing empty data-liuli-wide must invalidate cache');
  assert.equal(compileCalls, 4);
});
