import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '..');

function extractTranslationKeys(source) {
  const keys = new Set();
  const regex = /\bt\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match;
  while ((match = regex.exec(source)) !== null) {
    keys.add(match[1]);
  }
  return Array.from(keys);
}

test('all t() keys in EvConfigBar and EvSessionModal exist in both en-US and es translations', () => {
  const i18nSource = fs.readFileSync(path.join(srcDir, 'i18n.js'), 'utf8');
  const esMarker = i18nSource.indexOf("'es':");
  assert.ok(esMarker > 0, 'Expected es translation block in i18n.js');

  const enBlock = i18nSource.slice(0, esMarker);
  const esBlock = i18nSource.slice(esMarker);

  const files = ['components/EvConfigBar.jsx', 'components/EvSessionModal.jsx'];
  const missingEn = [];
  const missingEs = [];

  for (const rel of files) {
    const code = fs.readFileSync(path.join(srcDir, rel), 'utf8');
    for (const key of extractTranslationKeys(code)) {
      const needle = `"${key}":`;
      if (!enBlock.includes(needle)) missingEn.push(`${rel}: ${key}`);
      if (!esBlock.includes(needle)) missingEs.push(`${rel}: ${key}`);
    }
  }

  assert.deepEqual(missingEn, [], `Missing EN keys: ${missingEn.join(', ')}`);
  assert.deepEqual(missingEs, [], `Missing ES keys: ${missingEs.join(', ')}`);
});

test('EvSessionModal allows vertical scrolling on short viewports and has readable Public toggle contrast', () => {
  const modalSource = fs.readFileSync(path.join(srcDir, 'components/EvSessionModal.jsx'), 'utf8');
  assert.equal(modalSource.includes('overflow-visible'), false, 'dialog should not disable scrolling with overflow-visible');
  assert.ok(modalSource.includes('overflow-y-auto'), 'modal card must support vertical scrolling on short viewports');
  assert.equal(modalSource.includes('bg-sky-500 text-brand-900'), false, 'Public active toggle must not use low-contrast text-brand-900');
});
