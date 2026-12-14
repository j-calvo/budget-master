import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendSrc = path.resolve(__dirname, '..');

test('sticky GlobalHeader is not broken by overflow:hidden ancestors and sets scroll-padding-top', () => {
  const css = fs.readFileSync(path.join(frontendSrc, 'index.css'), 'utf8');
  const app = fs.readFileSync(path.join(frontendSrc, 'App.jsx'), 'utf8');

  const bodyBlock = css.match(/body\s*\{[^}]*\}/);
  assert.ok(bodyBlock, 'body rule should exist in index.css');
  assert.doesNotMatch(bodyBlock[0], /overflow-x:\s*hidden/, 'body must not use overflow-x: hidden (breaks position: sticky)');
  assert.match(bodyBlock[0], /overflow-x:\s*clip/, 'body should use overflow-x: clip');
  assert.match(css, /scroll-padding-top:\s*calc\([^)]*env\(safe-area-inset-top/, 'html should set scroll-padding-top with safe-area-inset-top');

  const layoutMatch = app.match(/<div className="([^"]*main-pb-safe[^"]*)">\s*<GlobalHeader/);
  assert.ok(layoutMatch, 'Layout wrapper around GlobalHeader should exist');
  assert.doesNotMatch(layoutMatch[1], /\boverflow-hidden\b/, 'Layout wrapper must not use overflow-hidden (breaks sticky GlobalHeader)');
  assert.match(layoutMatch[1], /\boverflow-x-clip\b/, 'Layout wrapper should use overflow-x-clip');
});

test('Sidebar, GlobalHeader, main, and QuickAdd modal apply landscape left/right safe-area insets', () => {
  const css = fs.readFileSync(path.join(frontendSrc, 'index.css'), 'utf8');
  const app = fs.readFileSync(path.join(frontendSrc, 'App.jsx'), 'utf8');
  const quickAdd = fs.readFileSync(path.join(frontendSrc, 'components/QuickAddTransaction.jsx'), 'utf8');

  assert.match(css, /@utility pl-safe-sidebar[\s\S]*safe-area-inset-left/, 'index.css should define pl-safe-sidebar utility');
  assert.match(css, /@utility px-safe-header[\s\S]*safe-area-inset-left[\s\S]*safe-area-inset-right/, 'index.css should define px-safe-header utility');
  assert.match(css, /@utility px-safe-main[\s\S]*safe-area-inset-left[\s\S]*safe-area-inset-right/, 'index.css should define px-safe-main utility');
  assert.match(css, /@utility px-safe-modal[\s\S]*safe-area-inset-left[\s\S]*safe-area-inset-right/, 'index.css should define px-safe-modal utility');

  assert.match(app, /Sidebar[\s\S]*?pl-safe-sidebar/, 'Sidebar should apply pl-safe-sidebar');
  assert.match(app, /<header[\s\S]*?px-safe-header/, 'GlobalHeader should apply px-safe-header');
  assert.match(app, /<main[^>]*px-safe-main/, 'main should apply px-safe-main');
  assert.match(quickAdd, /Quick Add[\s\S]*?px-safe-modal/, 'QuickAdd modal should apply px-safe-modal');
});
