'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LABELS,
  MAX_ROW_HEIGHT,
  MIN_ROW_WIDTH,
  chooseRow,
  chooseArrow,
  normalizeLabel,
  isLabel,
  isCollapsedLabel,
  barState
} = require('../renderer/pin-row-glass.js');

const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const row = { rect: box(0, 300, 320, 34), textRect: box(120, 305, 84, 22) };
const arrow = (left, width = 12) => ({ rect: box(left, 307, width, 12) });

test('只有两种官方文案被识别，空白字符不影响匹配', () => {
  assert.deepEqual(LABELS, ['折叠置顶聊天', '展开置顶聊天']);
  assert.equal(normalizeLabel(' 折叠置顶聊天\n'), '折叠置顶聊天');
  assert.equal(normalizeLabel('折叠 置顶\u00a0聊天'), '折叠置顶聊天');
  assert.equal(isLabel('展开置顶聊天'), true);
  assert.equal(isLabel('折叠置顶聊'), false);
  assert.equal(isLabel('折叠置顶聊天记录'), false);
  assert.equal(isLabel(''), false);
});

test('文案与右侧箭头同属一行时才算命中', () => {
  assert.ok(chooseRow([{ ...row, arrowRect: arrow(210).rect }]));
  // 箭头在文案左侧：不是「文字 + 右侧箭头」这一行。
  assert.equal(chooseRow([{ ...row, arrowRect: arrow(40).rect }]), null);
  // 箭头本身横贯半行以上：那是容器，不是箭头。
  assert.equal(chooseRow([{ ...row, arrowRect: arrow(60, 200).rect }]), null);
  // 没有箭头就不装饰。
  assert.equal(chooseRow([{ ...row, arrowRect: null }]), null);
});

test('会话行、过高或过窄的候选一律排除', () => {
  assert.equal(chooseRow([{ ...row, arrowRect: arrow(210).rect, session: true }]), null);
  assert.equal(chooseRow([{
    rect: box(0, 0, 320, MAX_ROW_HEIGHT + 4),
    textRect: box(120, 5, 84, 22),
    arrowRect: box(210, 7, 12, 12)
  }]), null);
  assert.equal(chooseRow([{
    rect: box(0, 300, MIN_ROW_WIDTH - 10, 34),
    textRect: box(10, 305, 40, 22),
    arrowRect: box(50, 307, 12, 12)
  }]), null);
});

test('候选不唯一时不装饰：宁可没有底板，也不猜是哪一行', () => {
  const one = { ...row, arrowRect: arrow(210).rect };
  const two = { ...row, arrowRect: arrow(220).rect };
  assert.equal(chooseRow([one, two]), null);
  assert.equal(chooseRow([]), null);
  assert.equal(chooseRow([one]), one);
});

test('箭头优先图形元素，其次类名像箭头的，同档取最靠右', () => {
  const candidates = [
    { tag: 'DIV', className: 'wrapper', rect: box(200, 307, 20, 12), text: '' },
    { tag: 'svg', className: '', rect: box(210, 307, 12, 12), text: '' },
    { tag: 'SPAN', className: 'fold-arrow', rect: box(214, 307, 10, 12), text: '' }
  ];
  assert.equal(chooseArrow(candidates).tag, 'svg');
  assert.equal(chooseArrow([
    { tag: 'svg', className: '', rect: box(210, 307, 12, 12), text: '' },
    { tag: 'svg', className: '', rect: box(230, 307, 12, 12), text: '' }
  ]).rect.left, 230);
  // 带文字的节点是文案容器，不能当箭头。
  assert.equal(chooseArrow([{ tag: 'SPAN', className: '', rect: box(200, 307, 40, 12), text: '展开置顶聊天' }]), null);
  assert.equal(chooseArrow([]), null);
});

test('折叠后的「N 个置顶聊天」汇总行与折叠行同等识别', () => {
  assert.equal(isLabel('33个置顶聊天'), true);
  assert.equal(isLabel('1 个置顶聊天'), true);
  assert.equal(isLabel('33个置顶聊天记录'), false);
  assert.equal(isLabel('置顶聊天'), false);
  assert.equal(isLabel('33个'), false);
  assert.equal(isCollapsedLabel('33个置顶聊天'), true);
  assert.equal(isCollapsedLabel('折叠置顶聊天'), false);
});

test('折叠后的汇总行按会话行渲染，但不算「会话行里的预览文字」', () => {
  const summary = { ...row, arrowRect: arrow(256).rect };
  // 折叠行：不能是会话行，否则会被排除。
  assert.equal(chooseRow([{ ...summary, session: true }]), null);
  // 汇总行：session 传 false，仍要命中。
  assert.ok(chooseRow([{ ...summary, session: false }]));
});

test('折叠状态读 aria-expanded：两种状态是同一个节点', () => {
  const bar = expanded => ({ getAttribute: name => (name === 'aria-expanded' ? expanded : null) });
  assert.equal(barState(bar('true'), '折叠置顶聊天'), 'expanded');
  assert.equal(barState(bar('false'), '折叠置顶聊天'), 'collapsed');
  // 读不到属性时按文案判断，两种官方文案都要认。
  const none = { getAttribute: () => null };
  assert.equal(barState(none, '33个置顶聊天'), 'collapsed');
  assert.equal(barState(none, '展开置顶聊天'), 'expanded');
  assert.equal(barState(null, '折叠置顶聊天'), 'expanded');
});

test('头像是图片，不能顶掉右侧箭头', () => {
  const candidates = [
    { tag: 'IMG', className: 'avatar', rect: box(10, 305, 34, 34), text: '' },
    { tag: 'svg', className: '', rect: box(300, 311, 12, 12), text: '' }
  ];
  assert.equal(chooseArrow(candidates).rect.left, 300);
  assert.equal(chooseArrow([{ tag: 'IMG', className: 'avatar', rect: box(10, 305, 34, 34), text: '' }]).rect.left, 10);
});
