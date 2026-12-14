import test from 'node:test';
import assert from 'node:assert/strict';
import { THEME_COLORS, getThemeColor, syncThemeColorMeta } from './themeColor.js';

test('getThemeColor returns exact hex for emerald, carbon, and alabaster', () => {
  assert.equal(getThemeColor('emerald'), '#050A07');
  assert.equal(getThemeColor('carbon'), '#090D16');
  assert.equal(getThemeColor('alabaster'), '#D6D1C4');
  assert.deepEqual(THEME_COLORS, {
    emerald: '#050A07',
    carbon: '#090D16',
    alabaster: '#D6D1C4',
  });
});

test('getThemeColor falls back to emerald for light, unknown, or missing themes', () => {
  assert.equal(getThemeColor('light'), '#050A07');
  assert.equal(getThemeColor(undefined), '#050A07');
  assert.equal(getThemeColor(''), '#050A07');
  assert.equal(getThemeColor('nonexistent'), '#050A07');
});

test('syncThemeColorMeta updates an existing theme-color meta tag', () => {
  const meta = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const fakeDoc = {
    querySelector(sel) { return sel === 'meta[name="theme-color"]' ? meta : null; },
  };
  const result = syncThemeColorMeta('alabaster', fakeDoc);
  assert.equal(result, '#D6D1C4');
  assert.equal(meta.attrs.content, '#D6D1C4');
});

test('syncThemeColorMeta creates and appends meta tag when absent', () => {
  const appended = [];
  const created = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const fakeDoc = {
    querySelector() { return null; },
    createElement(tag) { assert.equal(tag, 'meta'); return created; },
    head: { appendChild(el) { appended.push(el); } },
  };
  const result = syncThemeColorMeta('carbon', fakeDoc);
  assert.equal(result, '#090D16');
  assert.equal(appended.length, 1);
  assert.equal(created.attrs.name, 'theme-color');
  assert.equal(created.attrs.content, '#090D16');
});
