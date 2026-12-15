# EV Charging Sessions: Auto Bill Matching, Odometer Efficiency & Public Charging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove manual Billing Period entry from EV charging sessions by auto-matching Home sessions to CNFL electricity bill date ranges, add Public charging support excluded from home CNFL splits, and track SoC-adjusted vehicle efficiency, cost/km, and charging efficiency using odometer and Start/End battery %.

**Architecture:** Extend the Prisma SQLite schema non-destructively (`previousReadingDate` on `ServiceConsumption`, telemetry/type fields + nullable `billingPeriod` on `EvChargingLog`, and EV battery settings on `Setting`). Extract pure, unit-tested Node (`node:test`) modules for CNFL PDF text parsing (`backend/src/utils/cnflParser.js`), EV/settings validation (`backend/src/utils/evValidation.js`), and bill-matching + efficiency math (`frontend/src/lib/evUtils.js`), then wire them into modular UI components (`EvConfigBar.jsx`, `EvSessionModal.jsx`) inside `Services.jsx` with full EN/ES i18n.

**Tech Stack:** Node 22 (`node --test`), Express 5, Prisma 7 (`@prisma/adapter-better-sqlite3`, SQLite), React 19, Vite 7, Tailwind CSS 4, Recharts 3, i18next.

**Spec:** [docs/superpowers/specs/2026-12-14-ev-charging-efficiency-design.md](file:///Users/jonathan.calvo/.gemini/antigravity/scratch/personal-finance-app/docs/superpowers/specs/2026-12-14-ev-charging-efficiency-design.md)

## Global Constraints

- **Non-destructive SQLite schema:** All new Prisma columns must be nullable or have defaults so `npx prisma db push` preserves existing rows.
- **Public charging isolation:** Sessions with `chargeType === "public"` must never enter home CNFL `Avg EV Share`, `EV vs. House (non-EV)` allocation charts, `EV Cost Trend`, or Utility Ledger EV badges.
- **Public cost currency:** `directCost` is CRC-only (`¢`), matching the rest of `Services.jsx`.
- **Optional telemetry:** `odometer`, `startSoc`, `endSoc`, and public `directCost` remain optional so basic `date + kwh` logging still works.
- **Calendar-day consistency:** Store and compare dates at noon (`12:00:00Z` / `YYYY-MM-DD`) so Costa Rica (UTC-6) never suffers off-by-one day shifts at billing boundaries.
- **Bilingual UI:** Every new user-facing string must use `t(...)` and have both English and Spanish entries in `frontend/src/i18n.js`.
- **Existing bugs fixed:** Repair `handleOpenEditEvLog` → `handleOpenEditEvModal` in `Services.jsx` and UTC-midnight date saving.

## Review Focus

1. **Meter-reading boundary day in UTC-6:** A session logged on `2026-04-24` (same day as `04-2026` `readingDate` and `05-2026` `previousReadingDate`) must belong exclusively to `04-2026`, while `2026-04-25` belongs to `05-2026`, with no timezone shift. *(Pinned in Task 2 & Task 4)*
2. **Partial `PUT /api/settings` wiping general settings:** Saving only `{ evBatteryCapacityKwh, evDefaultTargetSoc }` from the EV tab must leave `defaultCurrency`, `language`, `payDay`, `budgetStartDay`, and `theme` untouched. *(Pinned in Task 3)*
3. **Invalid odometer or SoC math producing `NaN`/`Infinity`/negative efficiency:** Decreasing/duplicate odometer readings, `effectiveKwh <= 0` from aggressive SoC drops, or `startSoc === endSoc` must gracefully yield `null` rather than breaking KPIs or Recharts. *(Pinned in Task 4)*
4. **Cross-year odometer and billing continuity:** Filtering to `2026` must still compute `Δkm` for the first 2026 session using the last 2025 odometer anchor, and must assign a Dec 28 charge covered by a `01-2026` bill to year `2026`. *(Pinned in Task 4)*
5. **Public session isolation & `chargeType` toggle cleanup:** Public sessions must never leak into CNFL bill splits, and editing a session from `public` back to `home` must clear `directCost` to `null`. *(Pinned in Task 3 & Task 4)*

---

## File Structure

- `backend/prisma/schema.prisma` — Schema additions on `ServiceConsumption`, `EvChargingLog`, and `Setting`.
- `backend/src/utils/cnflParser.js` + `backend/src/utils/cnflParser.test.js` — Pure CNFL PDF text parser (now extracting `previousReadingDate`) and calendar-date normalization.
- `backend/src/controllers/serviceConsumptionController.js` — Uses `cnflParser.js`; persists `previousReadingDate` in create/update.
- `backend/src/utils/evValidation.js` + `backend/src/utils/evValidation.test.js` — Pure validation & normalization for EV session payloads and partial settings updates.
- `backend/src/controllers/evChargingController.js` — Uses `evValidation.js`; removes required `billingPeriod`; persists new telemetry fields.
- `backend/src/controllers/settingsController.js` — Uses partial-update helper to safely persist `evBatteryCapacityKwh` and `evDefaultTargetSoc`.
- `frontend/src/lib/evUtils.js` + `frontend/src/lib/evUtils.test.js` — Pure bill matching, year filtering, SoC-adjusted efficiency, charging loss, cost/km, and CNFL home summary engine.
- `frontend/src/components/EvConfigBar.jsx` — Inline vehicle battery capacity (`kWh`) and default target SoC (`%`) configuration bar for the EV tab.
- `frontend/src/components/EvSessionModal.jsx` — Redesigned Add/Edit EV Session modal (Home/Public toggle, Date, kWh, Odometer with last-reading hint & soft warning, Start/End %, Public CRC Cost, Note).
- `frontend/src/pages/Services.jsx` — Integrates `evUtils.js`, `EvConfigBar`, `EvSessionModal`, `Previous Reading Date` on Utility modal, 6 EV KPI cards, Efficiency Trend chart, updated EV ledger, and bug fixes.
- `frontend/src/i18n.js` — EN & ES translation keys.

---

### Task 1: Prisma Schema Update & Client Generation

**Files:**
- Modify: `backend/prisma/schema.prisma:197-213` (`Setting`), `backend/prisma/schema.prisma:328-373` (`ServiceConsumption`, `EvChargingLog`)

**Interfaces:**
- Produces Prisma client fields:
  - `Setting`: `evBatteryCapacityKwh: Float?`, `evDefaultTargetSoc: Int @default(90)`
  - `ServiceConsumption`: `previousReadingDate: DateTime?`
  - `EvChargingLog`: `billingPeriod: String?`, `odometer: Float?`, `startSoc: Float?`, `endSoc: Float?`, `chargeType: String @default("home")`, `directCost: Float?`

- [ ] **Step 1: Update `backend/prisma/schema.prisma`**

Add the nullable/defaulted fields to `Setting`, `ServiceConsumption`, and `EvChargingLog` per Spec Section 4.1, changing `EvChargingLog.billingPeriod` from `String` to `String?`.

- [ ] **Step 2: Generate Prisma client and push schema to SQLite**

Run:
```bash
cd backend && npx prisma generate && npx prisma db push
```
Expected: `Generated Prisma Client` and `Your database is now in sync with your Prisma schema` with zero errors or data-loss prompts.

- [ ] **Step 3: Verify Prisma client exposes the new fields**

Run:
```bash
node -e "const d = require('./backend/src/generated/prisma').Prisma.dmmf.datamodel.models; const byName = Object.fromEntries(d.map(m => [m.name, m.fields.map(f => f.name)])); console.log({ Setting: byName.Setting.filter(n => n.startsWith('ev')), ServiceConsumption: byName.ServiceConsumption.filter(n => n.includes('ReadingDate')), EvChargingLog: byName.EvChargingLog });"
```
Expected output includes `evBatteryCapacityKwh`, `evDefaultTargetSoc`, `previousReadingDate`, `odometer`, `startSoc`, `endSoc`, `chargeType`, `directCost`.

- [ ] **Step 4: Commit**

```bash
git add backend/prisma/schema.prisma
git commit -m "feat(ev): extend prisma schema for bill date ranges and EV telemetry"
```

---

### Task 2: CNFL Invoice Parser (`previousReadingDate`) & Service Consumption Controller

**Files:**
- Create: `backend/src/utils/cnflParser.js`
- Test: `backend/src/utils/cnflParser.test.js`
- Modify: `backend/src/controllers/serviceConsumptionController.js:1-306`

**Interfaces:**
- Consumes: `ServiceConsumption.previousReadingDate` from Task 1.
- Produces in `backend/src/utils/cnflParser.js`:
  - `parseSpanishDate(dateStr: string) -> Date | null` (noon UTC: `Date.UTC(year, month, day, 12, 0, 0)`)
  - `normalizeCalendarDate(value: string | Date | null | undefined) -> Date | null` (parses `YYYY-MM-DD` or ISO/Date into noon UTC `Date`, or `null`)
  - `parseCnflInvoiceText(text: string) -> { serviceType, provider, currency, unit, invoiceNumber?, nise?, readingDate?, previousReadingDate?, consumption?, currentReading?, previousReading?, billingPeriod?, energyCost, publicLighting, tax, otherCharges, dueDate?, amount? }`

- [ ] **Step 1: Write the failing tests in `backend/src/utils/cnflParser.test.js`**

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test backend/src/utils/cnflParser.test.js`
Expected: FAIL with `Cannot find module './cnflParser'`.

- [ ] **Step 3: Implement `backend/src/utils/cnflParser.js`**

Move `parseSpanishDate` and the regex extraction logic out of `serviceConsumptionController.js`, using `new Date(Date.UTC(year, month, day, 12, 0, 0))` for noon UTC normalization, and add `result.previousReadingDate = parseSpanishDate(datesLineMatch[3])`. Implement `normalizeCalendarDate(value)` so both `YYYY-MM-DD` strings and ISO strings/Date objects normalize cleanly to noon UTC (returning `null` on empty/invalid values).

- [ ] **Step 4: Wire `cnflParser.js` into `backend/src/controllers/serviceConsumptionController.js`**

Update `createConsumption` and `updateConsumption` to accept `previousReadingDate` (normalized via `normalizeCalendarDate`, preserving `existing.previousReadingDate` when `undefined`, clearing to `null` when explicitly `null`/`''`) and normalize `readingDate` and `dueDate` with `normalizeCalendarDate`. Replace the inline regex block in `parseInvoicePdf` with `parseCnflInvoiceText(stdout)`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test backend/src/utils/cnflParser.test.js`
Expected: PASS (3/3 tests passing).

- [ ] **Step 6: Commit**

```bash
git add backend/src/utils/cnflParser.js backend/src/utils/cnflParser.test.js backend/src/controllers/serviceConsumptionController.js
git commit -m "feat(services): extract and persist previousReadingDate from CNFL bills"
```

---

### Task 3: EV Charging & Settings Backend Validation and Controllers

**Files:**
- Create: `backend/src/utils/evValidation.js`
- Test: `backend/src/utils/evValidation.test.js`
- Modify: `backend/src/controllers/evChargingController.js:1-99`
- Modify: `backend/src/controllers/settingsController.js:38-64`

**Interfaces:**
- Consumes: `EvChargingLog` and `Setting` fields from Task 1; `normalizeCalendarDate` from Task 2.
- Produces in `backend/src/utils/evValidation.js`:
  - `validateEvLogPayload(body, existing?) -> { data } | { error: string }`
  - `buildSettingsUpdateData(body, existing) -> { data } | { error: string }`

- [ ] **Step 1: Write the failing tests in `backend/src/utils/evValidation.test.js`**

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test backend/src/utils/evValidation.test.js`
Expected: FAIL with `Cannot find module './evValidation'`.

- [ ] **Step 3: Implement `backend/src/utils/evValidation.js`**

Implement `validateEvLogPayload(body, existing)` and `buildSettingsUpdateData(body, existing)` enforcing Spec Sections 4.2 & 7:
- `kwh > 0`; `date` required on create (normalized with `normalizeCalendarDate`); `billingPeriod` optional (preserved on update if omitted, `null` on create if omitted); `odometer >= 0` when non-null; `startSoc` and `endSoc` within `[0, 100]` and `endSoc >= startSoc` when both present; `chargeType` in `['home', 'public']` (default `'home'`); `directCost` forced to `null` whenever resolved `chargeType === 'home'`, and validated `>= 0` when provided on `'public'`.
- `buildSettingsUpdateData` merges only keys present (`!== undefined`) in `body` onto `existing`, validates `evBatteryCapacityKwh` (`null` or finite `> 0`) and `evDefaultTargetSoc` (integer `1..100`).

- [ ] **Step 4: Wire validation into `evChargingController.js` and `settingsController.js`**

- In `evChargingController.js`: replace manual field extraction in `createEvLog` and `updateEvLog` with `validateEvLogPayload`, returning HTTP `400` on `{ error }`.
- In `settingsController.js`: fetch `existing` via `prisma.setting.findUnique({ where: { familyId: req.user.familyId } })` in `updateSettings`, call `buildSettingsUpdateData(req.body, existing)`, return `400` on `{ error }`, and pass `data` to `prisma.setting.update`.

- [ ] **Step 5: Run backend tests**

Run: `node --test backend/src/utils/cnflParser.test.js backend/src/utils/evValidation.test.js`
Expected: PASS (all tests passing).

- [ ] **Step 6: Commit**

```bash
git add backend/src/utils/evValidation.js backend/src/utils/evValidation.test.js backend/src/controllers/evChargingController.js backend/src/controllers/settingsController.js
git commit -m "feat(ev): update EV charging and settings controllers for telemetry and partial updates"
```

---

### Task 4: EV Bill-Matching, Efficiency & Cost/km Engine (`evUtils.js`)

**Files:**
- Create: `frontend/src/lib/evUtils.js`
- Test: `frontend/src/lib/evUtils.test.js`

**Interfaces:**
- Consumes: API objects shaped per Task 1–3 (`ServiceConsumption` with `previousReadingDate`, `readingDate`, `billingPeriod`, `consumption`, `amount`, `currency`, `serviceType`; `EvChargingLog` with `id`, `date`, `billingPeriod`, `kwh`, `odometer`, `startSoc`, `endSoc`, `chargeType`, `directCost`, `note`, `createdAt`).
- Produces in `frontend/src/lib/evUtils.js`:
  - `toCalendarDay(value: string | Date | null | undefined) -> string | null` (`"YYYY-MM-DD"`)
  - `matchEvSessionsToBills(evLogs, serviceLogs) -> Map<sessionId, { matchStatus: 'matched' | 'pending' | 'unmatched' | 'public', matchedBill: object | null, effectivePeriod: string | null, effectiveYear: string | null }>`
  - `analyzeEvData({ evLogs, serviceLogs, selectedYear, evBatteryCapacityKwh }) -> { enrichedAll: Array, filteredSessions: Array, stats: { totalEvKwh, homeEvKwh, publicEvKwh, totalEvSessions, homeSessions, publicSessions, totalDistanceKm, avgKwhPer100Km, avgKmPerKwh, avgCostPerKm, avgChargingEfficiencyPct, avgEvShare, totalEstCost, homeEstCost, publicDirectCost }, homeSummaryByPeriod: Record<string, { kwh: number, sessions: number }>, efficiencyChartData: Array, allocationChartData: Array, costChartData: Array, latestOdometer: number | null, availableYears: string[] }`

- [ ] **Step 1: Write the failing tests in `frontend/src/lib/evUtils.test.js`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { toCalendarDay, matchEvSessionsToBills, analyzeEvData } from './evUtils.js';

const bills = [
  { id: 'b1', serviceType: 'electricity', billingPeriod: '04-2026', previousReadingDate: '2026-03-25T12:00:00.000Z', readingDate: '2026-04-24T12:00:00.000Z', consumption: 416, amount: 37125, currency: 'CRC' },
  { id: 'b2', serviceType: 'electricity', billingPeriod: '05-2026', previousReadingDate: '2026-04-24T12:00:00.000Z', readingDate: '2026-05-25T12:00:00.000Z', consumption: 392, amount: 34515, currency: 'CRC' },
];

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
    { id: 'prev', date: '2025-12-15T12:00:00.000Z', kwh: 25, odometer: 9800, endSoc: 90, chargeType: 'home' },
    { id: 'decBillJan', date: '2025-12-28T12:00:00.000Z', kwh: 30, odometer: 10000, endSoc: 90, chargeType: 'home' },
    // Decreasing odometer typo & impossible SoC jump -> must yield null, never NaN/negative
    { id: 'badOdo', date: '2026-01-05T12:00:00.000Z', kwh: 10, odometer: 9950, endSoc: 90, chargeType: 'home' },
    { id: 'badSoc', date: '2026-01-10T12:00:00.000Z', kwh: 2, odometer: 10050, startSoc: 90, endSoc: 90, chargeType: 'home' },
  ];
  const result = analyzeEvData({ evLogs: sessions, serviceLogs: crossBills, selectedYear: '2026', evBatteryCapacityKwh: 60 });
  const byId = Object.fromEntries(result.filteredSessions.map(s => [s.id, s]));

  // Dec 28 session matched to 01-2026 appears in 2026 filter and gets deltaKm = 200 from Dec 15 anchor
  assert.ok(byId.decBillJan);
  assert.equal(byId.decBillJan.deltaKm, 200);
  assert.equal(byId.badOdo.deltaKm, null);
  assert.equal(byId.badOdo.kwhPer100Km, null);
  assert.equal(byId.badSoc.chargingEfficiencyPct, null);
  assert.equal(Number.isNaN(result.stats.avgKwhPer100Km), false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test frontend/src/lib/evUtils.test.js`
Expected: FAIL with module not found error.

- [ ] **Step 3: Implement `frontend/src/lib/evUtils.js`**

Implement `toCalendarDay`, `matchEvSessionsToBills`, and `analyzeEvData` following Spec Section 5 exactly:
- Sort all EV sessions ascending (`date` calendar day, tie-break `odometer`, then `createdAt`) before computing odometer anchors and intervals, then present `filteredSessions` in descending date order for the ledger table and ascending for `efficiencyChartData`.
- Ignore decreasing/equal odometer readings as valid intervals (and do not let an obviously regressed odometer overwrite the running `lastValidOdometer` anchor if needed — wait: simply update `lastOdometerAnchor = session` when `session.odometer != null`, or only advance anchor when `deltaKm > 0`? Update anchor whenever `session.odometer != null` AND `deltaKm > 0` (or first anchor), so a single typo entry like `9950` after `10000` doesn't break the next valid `10050` entry!).
- Compute `homeSummaryByPeriod`, `allocationChartData`, and `costChartData` strictly from matched `home` sessions against filtered electricity bills.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test frontend/src/lib/evUtils.test.js`
Expected: PASS (5/5 tests passing).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/evUtils.js frontend/src/lib/evUtils.test.js
git commit -m "feat(ev): add bill-date matching, SoC efficiency, and cost/km analytics engine"
```

---

### Task 5: Services UI, EV Config Bar, EV Session Modal & Translations

**Files:**
- Create: `frontend/src/components/EvConfigBar.jsx`
- Create: `frontend/src/components/EvSessionModal.jsx`
- Modify: `frontend/src/pages/Services.jsx:34-69`, `Services.jsx:101-155`, `Services.jsx:175-353`, `Services.jsx:355-548`, `Services.jsx:896-1176`, `Services.jsx:1352-1387`, `Services.jsx:1465-1554`
- Modify: `frontend/src/i18n.js` (EN & ES EV/Services sections)

**Interfaces:**
- Consumes: `analyzeEvData` from Task 4 (`frontend/src/lib/evUtils.js`); `useSettings().updateSettings` from `SettingsContext.jsx`; updated `/api/ev-charging`, `/api/service-consumption`, and `/api/settings` endpoints from Tasks 2–3.
- Produces:
  - `EvConfigBar({ settings, onSave })`: displays current `evBatteryCapacityKwh` and `evDefaultTargetSoc`, setup prompt if battery capacity is unset, inline edit/save form calling `onSave({ evBatteryCapacityKwh, evDefaultTargetSoc })`.
  - `EvSessionModal({ isOpen, editingEvLog, defaultTargetSoc, latestOdometer, allEvLogs, onClose, onSubmit })`: Home/Public segmented toggle, Date, Energy (kWh), Odometer (km, optional, with `Last: X km` placeholder and non-blocking warning if lower than the closest earlier-dated session's odometer in `allEvLogs`), Start % (optional), End % (optional, prefilled with `defaultTargetSoc` on create), Direct Cost in CRC (shown only when `chargeType === 'public'`), Note; no Billing Period input.

- [ ] **Step 1: Create `frontend/src/components/EvConfigBar.jsx`**

Implement the compact glass-card vehicle configuration bar matching `Services.jsx`'s styling (`glass-card`, `gold-400`, `brand-900`), showing `Battery Capacity (kWh)` and `Default Target Charge (%)`, with an inline Edit/Save toggle and a subtle hint banner when `evBatteryCapacityKwh` is not configured yet.

- [ ] **Step 2: Create `frontend/src/components/EvSessionModal.jsx`**

Implement the Add/Edit EV Session modal per Spec Section 6.1:
- Segmented `Home` / `Public` toggle.
- Fields: `Session Date` (required), `Energy Charged (kWh)` (required), `Odometer (km)` (optional), `Start %` (optional), `End %` (optional, prefilled with `defaultTargetSoc ?? 90` when creating), `Direct Cost (¢)` (optional, rendered only when `chargeType === 'public'`), `Note (optional)`.
- Client-side validation for `End % >= Start %` when both are provided, and a non-blocking amber inline warning if `odometer` is lower than the closest earlier-dated session's odometer in `allEvLogs` (excluding `editingEvLog?.id`).
- Submit raw `YYYY-MM-DD` date string (never `new Date(date).toISOString()`) so the backend normalizes it to noon UTC cleanly.

- [ ] **Step 3: Update `frontend/src/pages/Services.jsx`**

1. Add `previousReadingDate` to Utility `formData`, `handleOpenAddModal`, `handleOpenEditModal`, `handleUploadAndParse` (populated from `parsed.previousReadingDate`), `handleSubmit`, and the Utility Add/Edit modal's Group 4 Dates section.
2. Replace the legacy EV `useMemo` blocks and `handleEvDateChange` with `analyzeEvData({ evLogs, serviceLogs: logs, selectedYear, evBatteryCapacityKwh: settings?.evBatteryCapacityKwh })`.
3. Update Utility Ledger rows (`filteredLogs.map`) to read `homeSummaryByPeriod[log.billingPeriod]` so only auto-matched Home sessions appear in Utility EV badges.
4. Update the EV tab:
   - Render `<EvConfigBar />` at the top (calling `updateSettings`).
   - Update the KPI grid to 6 cards: `Energy Charged (kWh)`, `Distance Tracked (km)`, `Avg Efficiency (kWh/100km & km/kWh)`, `Avg Cost / km (¢/km & ¢/100km)`, `Avg EV Share (%)`, `Total EV Cost` (with Home/Public split and subtle Avg Charging Efficiency `%` subtitle when available).
   - Keep `Energy Allocation` and `EV Cost Trend` charts (now driven by `allocationChartData` and `costChartData` from `analyzeEvData`) and add the full-width **Vehicle Efficiency Trend** LineChart (`efficiencyChartData`, plotting `kwhPer100Km` with tooltip showing `km/kWh`, `Δkm`, `Start% → End%`, and `Home`/`Public`).
   - Update the EV History Ledger columns (`Session Date`, `Source / Period`, `Energy (kWh)`, `Odometer`, `Battery %`, `Efficiency`, `Cost`, `Note`, `Actions`) and **fix line 1150 (`handleOpenEditEvLog` → `handleOpenEditEvModal`)**.
   - Replace the inline EV modal markup with `<EvSessionModal />`.

- [ ] **Step 4: Add EN and ES translations in `frontend/src/i18n.js`**

Add matching English and Spanish translations for all new keys used in `EvConfigBar.jsx`, `EvSessionModal.jsx`, and `Services.jsx` (`Previous Reading Date`, `Home`, `Public`, `Pending bill`, `No bill`, `Odometer (km)`, `Start %`, `End %`, `Battery %`, `Direct Cost`, `Distance Tracked`, `Avg Efficiency`, `Avg Cost / km`, `Vehicle Efficiency Trend`, `Battery Capacity (kWh)`, `Default Target %`, `Vehicle Settings`, `Charging Efficiency`, etc.).

- [ ] **Step 5: Run all unit tests, frontend lint, and production build**

Run:
```bash
node --test backend/src/utils/cnflParser.test.js backend/src/utils/evValidation.test.js frontend/src/lib/evUtils.test.js && (cd frontend && npm run lint && npm run build)
```
Expected: All unit tests PASS, `eslint` passes with zero errors, and `vite build` succeeds cleanly.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/EvConfigBar.jsx frontend/src/components/EvSessionModal.jsx frontend/src/pages/Services.jsx frontend/src/i18n.js
git commit -m "feat(ev): integrate auto bill matching, efficiency analytics, and public charging UI"
```
