const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseSpanishDate, normalizeCalendarDate, parseCnflInvoiceText } = require('./cnflParser');

test('parseSpanishDate returns noon UTC for Spanish month abbreviations', () => {
  const d = parseSpanishDate('24-ABR-2026');
  assert.equal(d.toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(parseSpanishDate('25-MAR-2026').toISOString(), '2026-03-25T12:00:00.000Z');
  assert.equal(parseSpanishDate('invalid'), null);
});

test('normalizeCalendarDate keeps YYYY-MM-DD at noon UTC to prevent UTC-6 day shift', () => {
  assert.equal(normalizeCalendarDate('2026-04-24').toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(normalizeCalendarDate('2026-04-24T00:00:00.000Z').toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(normalizeCalendarDate(''), null);
  assert.equal(normalizeCalendarDate(null), null);
});

test('parseCnflInvoiceText extracts both readingDate and previousReadingDate from CNFL 04-2026 & 05-2026 bills', () => {
  const billApr = fs.readFileSync(path.resolve(__dirname, '../../../tmp/ECO_FACTURA_CNFL_ENERGIA_202604_layout.txt'), 'utf8');
  const parsedApr = parseCnflInvoiceText(billApr);
  assert.equal(parsedApr.billingPeriod, '04-2026');
  assert.equal(parsedApr.readingDate.toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(parsedApr.previousReadingDate.toISOString(), '2026-03-25T12:00:00.000Z');
  assert.equal(parsedApr.consumption, 416);
  assert.equal(parsedApr.amount, 37125);

  const billMay = fs.readFileSync(path.resolve(__dirname, '../../../tmp/ECO_FACTURA_CNFL_ENERGIA_202605_layout.txt'), 'utf8');
  const parsedMay = parseCnflInvoiceText(billMay);
  assert.equal(parsedMay.billingPeriod, '05-2026');
  assert.equal(parsedMay.readingDate.toISOString(), '2026-05-25T12:00:00.000Z');
  assert.equal(parsedMay.previousReadingDate.toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(parsedMay.consumption, 392);
  assert.equal(parsedMay.amount, 34515);
});
