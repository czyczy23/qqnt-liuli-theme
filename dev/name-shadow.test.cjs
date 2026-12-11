'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, fromSettings, toSettings, toCss } = require('../renderer/name-shadow.js');

test('defaults are backward-compatible, and invalid values recover independently', () => {
  const defaults = { mode: 'default', colorMode: 'auto', color: '#000000', opacity: 55, blur: 3, angle: 45, distance: 1.5 };
  assert.deepEqual(normalize(), defaults);
  assert.deepEqual(normalize({ mode: 'wrong', colorMode: 'named', color: 'red', opacity: Infinity,
    blur: undefined, angle: NaN, distance: null }), defaults);
  const old = { chatStyle: 'classic', blur: 18, opacity: 0.5 };
  const upgraded = { ...old, ...toSettings(fromSettings(old)) };
  assert.deepEqual(fromSettings(upgraded), defaults);
  for (const [key, value] of Object.entries(old)) assert.equal(upgraded[key], value);
});

test('clamps and snaps saved parameters to the supported ranges', () => {
  assert.deepEqual(normalize({ mode: 'custom', colorMode: 'custom', color: ' #Ff6049 ',
    opacity: 1000, blur: -2, angle: 480, distance: '4.2' }),
  { mode: 'custom', colorMode: 'custom', color: '#ff6049', opacity: 100, blur: 0, angle: 360, distance: 4 });
  assert.deepEqual(normalize({ opacity: 18.6, blur: 2.26, angle: 13, distance: 999 }),
    { ...normalize(), opacity: 19, blur: 2.5, angle: 15, distance: 8 });
});

test('default, off and opacity zero have distinct CSS results', () => {
  assert.equal(toCss(), '');
  assert.equal(toCss({ mode: 'off' }), 'none');
  assert.equal(toCss({ mode: 'custom', opacity: 0 }), 'none');
});

test('angles use positive x right and positive y down, with no signed zeros', () => {
  for (const [angle, pixels] of [[0, '4px 0px'], [45, '2.83px 2.83px'], [90, '0px 4px'],
    [135, '-2.83px 2.83px'], [180, '-4px 0px'], [270, '0px -4px'], [360, '4px 0px']]) {
    assert.equal(toCss({ mode: 'custom', angle, distance: 4 }, { dark: true }),
      pixels + ' 3px rgba(0, 0, 0, 0.55)');
  }
});

test('auto follows the active chat style and contrast, custom uses validated RGB', () => {
  const shadow = { mode: 'custom' };
  assert.match(toCss(shadow, { chatStyle: 'classic', dark: false }), /rgba\(0, 0, 0, 0\.55\)/);
  assert.match(toCss(shadow, { chatStyle: 'tg', dark: true }), /rgba\(0, 0, 0, 0\.55\)/);
  assert.match(toCss(shadow, { chatStyle: 'tim', dark: false }), /var\(--ll-halo-rgb, 255, 255, 255\)/);
  assert.equal(toCss({ ...shadow, colorMode: 'custom', color: '#fe4010', blur: 2.5, opacity: 42 },
    { dark: true }), '1.06px 1.06px 2.5px rgba(254, 64, 16, 0.42)');
});

test('presets and reset can merge without rewriting another settings field', () => {
  const before = { blur: 21, opacity: 0.4, nameShadowMode: 'off' };
  const after = { ...before, ...toSettings({ mode: 'custom', blur: 2, distance: 3 }) };
  assert.equal(after.blur, 21);
  assert.equal(after.opacity, 0.4);
  assert.deepEqual(normalize(fromSettings(after)), { ...normalize(), mode: 'custom', blur: 2, distance: 3 });
  assert.deepEqual(fromSettings({ ...after, ...toSettings() }), normalize());
});
