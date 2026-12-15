const test = require('node:test');
const assert = require('node:assert/strict');
const { validateEvLogPayload, buildSettingsUpdateData } = require('./evValidation');

test('validateEvLogPayload accepts date + kwh without billingPeriod and defaults chargeType to home', () => {
  const res = validateEvLogPayload({ date: '2026-04-24', kwh: '32.5', odometer: '18500', startSoc: '35', endSoc: '90' });
  assert.equal(res.error, undefined);
  assert.equal(res.data.date.toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(res.data.billingPeriod, null);
  assert.equal(res.data.kwh, 32.5);
  assert.equal(res.data.odometer, 18500);
  assert.equal(res.data.startSoc, 35);
  assert.equal(res.data.endSoc, 90);
  assert.equal(res.data.chargeType, 'home');
  assert.equal(res.data.directCost, null);
});

test('validateEvLogPayload preserves directCost for public and clears directCost when switching back to home', () => {
  const pub = validateEvLogPayload({ date: '2026-05-01', kwh: 20, chargeType: 'public', directCost: 6500 });
  assert.equal(pub.data.chargeType, 'public');
  assert.equal(pub.data.directCost, 6500);

  const switched = validateEvLogPayload({ chargeType: 'home' }, pub.data);
  assert.equal(switched.data.chargeType, 'home');
  assert.equal(switched.data.directCost, null);
});

test('validateEvLogPayload rejects invalid kwh, chargeType, or SoC bounds', () => {
  assert.ok(validateEvLogPayload({ date: '2026-04-24', kwh: 0 }).error);
  assert.ok(validateEvLogPayload({ date: '2026-04-24', kwh: 20, chargeType: 'supercharger' }).error);
  assert.ok(validateEvLogPayload({ date: '2026-04-24', kwh: 20, startSoc: 80, endSoc: 70 }).error);
  assert.ok(validateEvLogPayload({ date: '2026-04-24', kwh: 20, endSoc: 105 }).error);
  assert.ok(validateEvLogPayload({ date: '2026-04-24', kwh: 20, odometer: -10 }).error);
});

test('buildSettingsUpdateData supports partial EV-only update without overwriting general settings', () => {
  const existing = {
    defaultCurrency: 'CRC',
    language: 'es-CR',
    theme: 'emerald',
    fontFamily: 'Outfit',
    budgetStartDay: 15,
    payFrequency: 'twice_a_month',
    payDay: 15,
    payDay2: 30,
    payDayOfWeek: null,
    evBatteryCapacityKwh: null,
    evDefaultTargetSoc: 90,
  };
  const res = buildSettingsUpdateData({ evBatteryCapacityKwh: '64.8', evDefaultTargetSoc: '85' }, existing);
  assert.equal(res.error, undefined);
  assert.equal(res.data.evBatteryCapacityKwh, 64.8);
  assert.equal(res.data.evDefaultTargetSoc, 85);
  assert.equal(res.data.defaultCurrency, 'CRC');
  assert.equal(res.data.language, 'es-CR');
  assert.equal(res.data.payDay, 15);
  assert.equal(res.data.payDay2, 30);
  assert.equal(res.data.budgetStartDay, 15);
});

test('buildSettingsUpdateData rejects invalid EV battery capacity or target SoC', () => {
  const existing = { defaultCurrency: 'CRC', language: 'en-US', theme: 'light', fontFamily: 'Outfit', budgetStartDay: 1, payFrequency: 'monthly', payDay: 15, payDay2: null, payDayOfWeek: null, evBatteryCapacityKwh: 60, evDefaultTargetSoc: 90 };
  assert.ok(buildSettingsUpdateData({ evBatteryCapacityKwh: -5 }, existing).error);
  assert.ok(buildSettingsUpdateData({ evDefaultTargetSoc: 0 }, existing).error);
  assert.ok(buildSettingsUpdateData({ evDefaultTargetSoc: 101 }, existing).error);
  assert.equal(buildSettingsUpdateData({ evBatteryCapacityKwh: '' }, existing).data.evBatteryCapacityKwh, null);
});
