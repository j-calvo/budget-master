import test from 'node:test';
import assert from 'node:assert/strict';
import { toCalendarDay, matchEvSessionsToBills, analyzeEvData } from './evUtils.js';

const bills = [
  { id: 'b1', serviceType: 'electricity', billingPeriod: '04-2026', previousReadingDate: '2026-03-25T12:00:00.000Z', readingDate: '2026-04-24T12:00:00.000Z', consumption: 416, amount: 37125, currency: 'CRC' },
  { id: 'b2', serviceType: 'electricity', billingPeriod: '05-2026', previousReadingDate: '2026-04-24T12:00:00.000Z', readingDate: '2026-05-25T12:00:00.000Z', consumption: 392, amount: 34515, currency: 'CRC' },
];

test('toCalendarDay extracts YYYY-MM-DD cleanly without timezone shifts', () => {
  assert.equal(toCalendarDay('2026-04-24'), '2026-04-24');
  assert.equal(toCalendarDay('2026-04-24T12:00:00.000Z'), '2026-04-24');
  assert.equal(toCalendarDay(new Date('2026-04-24T12:00:00.000Z')), '2026-04-24');
  assert.equal(toCalendarDay(null), null);
});

test('matchEvSessionsToBills enforces (previousReadingDate, readingDate] boundaries and pending/public statuses', () => {
  const sessions = [
    { id: 's1', date: '2026-04-24T12:00:00.000Z', kwh: 30, chargeType: 'home' },
    { id: 's2', date: '2026-04-25T12:00:00.000Z', kwh: 25, chargeType: 'home' },
    { id: 's3', date: '2026-05-28T12:00:00.000Z', kwh: 20, chargeType: 'home' },
    { id: 's4', date: '2026-05-10T12:00:00.000Z', kwh: 40, chargeType: 'public', directCost: 8000 },
  ];
  const map = matchEvSessionsToBills(sessions, bills);
  assert.equal(map.get('s1').effectivePeriod, '04-2026');
  assert.equal(map.get('s2').effectivePeriod, '05-2026');
  assert.equal(map.get('s3').matchStatus, 'pending');
  assert.equal(map.get('s3').matchedBill, null);
  assert.equal(map.get('s4').matchStatus, 'public');
  assert.equal(map.get('s4').matchedBill, null);
});

test('matchEvSessionsToBills infers start date from prior bill when previousReadingDate is missing', () => {
  const legacyBills = [
    { id: 'b1', serviceType: 'electricity', billingPeriod: '04-2026', previousReadingDate: null, readingDate: '2026-04-24T12:00:00.000Z', consumption: 400, amount: 36000, currency: 'CRC' },
    { id: 'b2', serviceType: 'electricity', billingPeriod: '05-2026', previousReadingDate: null, readingDate: '2026-05-25T12:00:00.000Z', consumption: 400, amount: 36000, currency: 'CRC' },
  ];
  const sessions = [
    { id: 's1', date: '2026-04-10T12:00:00.000Z', billingPeriod: '04-2026', kwh: 20, chargeType: 'home' },
    { id: 's2', date: '2026-05-02T12:00:00.000Z', billingPeriod: null, kwh: 20, chargeType: 'home' },
  ];
  const map = matchEvSessionsToBills(sessions, legacyBills);
  assert.equal(map.get('s1').effectivePeriod, '04-2026');
  assert.equal(map.get('s2').effectivePeriod, '05-2026');
});

test('matchEvSessionsToBills does not trap a migrated late-month session on earliest bill after readingDate', () => {
  const earliestOnly = [
    { id: 'b1', serviceType: 'electricity', billingPeriod: '04-2026', previousReadingDate: null, readingDate: '2026-04-24T12:00:00.000Z', consumption: 400, amount: 36000, currency: 'CRC' },
  ];
  const twoBills = [
    ...earliestOnly,
    { id: 'b2', serviceType: 'electricity', billingPeriod: '05-2026', previousReadingDate: null, readingDate: '2026-05-25T12:00:00.000Z', consumption: 400, amount: 36000, currency: 'CRC' },
  ];
  const migratedLateSession = [
    { id: 'late', date: '2026-04-28T12:00:00.000Z', billingPeriod: '04-2026', kwh: 25, chargeType: 'home' },
  ];

  // When 05-2026 exists, 2026-04-28 must match 05-2026, not 04-2026
  assert.equal(matchEvSessionsToBills(migratedLateSession, twoBills).get('late').effectivePeriod, '05-2026');
  // When only 04-2026 exists, 2026-04-28 must be pending, not trapped on 04-2026
  assert.equal(matchEvSessionsToBills(migratedLateSession, earliestOnly).get('late').matchStatus, 'pending');
});

test('analyzeEvData computes SoC-adjusted efficiency, telescope cancellation, charging loss, and skipped-odometer accumulation', () => {
  const sessions = [
    { id: 's1', date: '2026-04-01T12:00:00.000Z', kwh: 30, odometer: 10000, startSoc: 45, endSoc: 90, chargeType: 'home' },
    // Skipped odometer session — its 10 kWh must roll into s3's interval
    { id: 's2', date: '2026-04-05T12:00:00.000Z', kwh: 10, odometer: null, startSoc: null, endSoc: null, chargeType: 'home' },
    // Partial charge to 75% (owes 15% of 60 kWh = +9 kWh)
    { id: 's3', date: '2026-04-10T12:00:00.000Z', kwh: 21, odometer: 10200, startSoc: 45, endSoc: 75, chargeType: 'home' },
    // Return to 90% (-9 kWh adjustment cancels s3's +9 kWh)
    { id: 's4', date: '2026-04-18T12:00:00.000Z', kwh: 39, odometer: 10400, startSoc: 35, endSoc: 90, chargeType: 'home' },
  ];
  const result = analyzeEvData({ evLogs: sessions, serviceLogs: bills, selectedYear: '2026', evBatteryCapacityKwh: 60 });
  const byId = Object.fromEntries(result.filteredSessions.map(s => [s.id, s]));

  // s3: deltaKm = 200, rawKwh = 10 + 21 = 31, socAdj = (90 - 75)/100 * 60 = +9 -> effectiveKwh = 40 -> 20 kWh/100km
  assert.equal(byId.s3.deltaKm, 200);
  assert.ok(Math.abs(byId.s3.kwhPer100Km - 20) < 0.01);
  assert.ok(Math.abs(byId.s3.kmPerKwh - 5) < 0.01);

  // s4: deltaKm = 200, rawKwh = 39, socAdj = (75 - 90)/100 * 60 = -9 -> effectiveKwh = 30 -> 15 kWh/100km
  assert.equal(byId.s4.deltaKm, 200);
  assert.ok(Math.abs(byId.s4.kwhPer100Km - 15) < 0.01);

  // Overall average: totalDistance = 400, totalEffectiveKwh = 40 + 30 = 70 (exact raw sum 10+21+39) -> 17.5 kWh/100km
  assert.equal(result.stats.totalDistanceKm, 400);
  assert.ok(Math.abs(result.stats.avgKwhPer100Km - 17.5) < 0.01);

  // Charging efficiency on s1: (90-45)% * 60 = 27 kWh into battery / 30 kWh wall = 90%
  assert.ok(Math.abs(byId.s1.chargingEfficiencyPct - 90) < 0.01);
  assert.ok(Math.abs(byId.s1.chargingLossPct - 10) < 0.01);
});

test('analyzeEvData isolates public sessions from CNFL share and excludes pending bills from avgCostPerKm', () => {
  const sessions = [
    { id: 's1', date: '2026-04-01T12:00:00.000Z', kwh: 20, odometer: 10000, endSoc: 90, chargeType: 'home' },
    { id: 's2', date: '2026-04-15T12:00:00.000Z', kwh: 40, odometer: 10200, endSoc: 90, chargeType: 'public', directCost: 10000 },
    { id: 's3', date: '2026-05-30T12:00:00.000Z', kwh: 30, odometer: 10400, endSoc: 90, chargeType: 'home' }, // pending bill
  ];
  const result = analyzeEvData({ evLogs: sessions, serviceLogs: bills, selectedYear: '2026', evBatteryCapacityKwh: 60 });
  // CNFL 04-2026 home summary must contain ONLY s1 (20 kWh), NOT s2 (40 kWh public)
  assert.equal(result.homeSummaryByPeriod['04-2026'].kwh, 20);
  assert.equal(result.stats.homeEvKwh, 50);
  assert.equal(result.stats.publicEvKwh, 40);
  // avgCostPerKm uses only s2's interval (10000 CRC / 200 km = 50 CRC/km); s3 pending interval excluded
  assert.ok(Math.abs(result.stats.avgCostPerKm - 50) < 0.01);
});

test('analyzeEvData preserves cross-year odometer anchor and Dec->Jan bill year grouping, and guards invalid readings', () => {
  const crossBills = [
    { id: 'b0', serviceType: 'electricity', billingPeriod: '01-2026', previousReadingDate: '2025-12-24T12:00:00.000Z', readingDate: '2026-01-24T12:00:00.000Z', consumption: 400, amount: 40000, currency: 'CRC' },
  ];
  const sessions = [
    { id: 'prev', date: '2025-12-15T12:00:00.000Z', kwh: 25, odometer: 9800, endSoc: 50, chargeType: 'home' },
    { id: 'decBillJan', date: '2025-12-28T12:00:00.000Z', kwh: 30, odometer: 10000, endSoc: 50, chargeType: 'home' },
    // Decreasing odometer typo -> must yield null
    { id: 'badOdo', date: '2026-01-05T12:00:00.000Z', kwh: 10, odometer: 9950, endSoc: 50, chargeType: 'home' },
    // Aggressive End% jump (50 -> 100 = -30 kWh adj with only 2 kWh charged => effectiveKwh <= 0) & startSoc === endSoc
    { id: 'badSoc', date: '2026-01-10T12:00:00.000Z', kwh: 2, odometer: 10050, startSoc: 100, endSoc: 100, chargeType: 'home' },
  ];
  const result = analyzeEvData({ evLogs: sessions, serviceLogs: crossBills, selectedYear: '2026', evBatteryCapacityKwh: 60 });
  const byId = Object.fromEntries(result.filteredSessions.map(s => [s.id, s]));

  // Dec 28 session matched to 01-2026 appears in 2026 filter and gets deltaKm = 200 from Dec 15 anchor
  assert.ok(byId.decBillJan);
  assert.equal(byId.decBillJan.deltaKm, 200);
  assert.equal(byId.badOdo.deltaKm, null);
  assert.equal(byId.badOdo.kwhPer100Km, null);
  assert.equal(byId.badSoc.kwhPer100Km, null);
  assert.equal(byId.badSoc.chargingEfficiencyPct, null);
  assert.equal(Number.isNaN(result.stats.avgKwhPer100Km), false);
});
