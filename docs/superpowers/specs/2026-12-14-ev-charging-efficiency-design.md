# EV Charging Sessions: Auto Bill Matching, Odometer Efficiency & Public Charging Design

**Date:** 2026-12-14  
**Status:** Draft (Pending User Approval)

---

## 1. Intent & Why

Currently, logging an EV charging session in `Services.jsx` requires manually entering a `Billing Period` (`MM-YYYY`) alongside `Date`, `Energy Charged (kWh)`, and `Note`. Because CNFL reads the electric meter on a different day each month (e.g., March 25 → April 24 for `04-2026`, April 24 → May 25 for `05-2026`), guessing which billing period a late-month session belongs to is error-prone and tedious.

At the same time, the user wants to use these logs to track real-world **vehicle efficiency** (`kWh / 100 km`, `km / kWh`, and `¢ / km`) and **charging losses** by recording the car's odometer and battery percentages (`Start %` / `End %`). Because they occasionally charge to 70–80% instead of their usual 90% and occasionally use public chargers on trips, the system needs to:
1. Automatically match **Home** charging sessions to the exact CNFL electricity bill covering that session's date once the bill is uploaded.
2. Allow logging **Public** charging sessions so odometer and efficiency tracking stay continuous, while strictly excluding public kWh from home CNFL electricity share and House vs. EV allocation calculations.
3. Adjust per-session efficiency for changes in `End %` using the vehicle's usable battery capacity so every session (70%, 80%, 90%, 100%, or public) yields an immediate, meaningful efficiency estimate.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Remove manual `Billing Period` entry from the EV charging session form; derive billing period matching dynamically from electricity bill date ranges (`previousReadingDate < sessionDate <= readingDate`).
- Extract `previousReadingDate` (`FECHA FACTURA ANTERIOR`) automatically from uploaded CNFL PDF invoices (already captured by `datesLineRegex` in `serviceConsumptionController.js`, currently discarded) and expose it in the utility add/edit modal.
- Add vehicle telemetry fields to EV sessions: `odometer` (km), `startSoc` (%), `endSoc` (%), `chargeType` (`home` | `public`), and optional `directCost` (for public sessions).
- Store vehicle configuration (`evBatteryCapacityKwh` and `evDefaultTargetSoc`, defaulting to `90`) on `Setting`, editable directly from the EV tab.
- Compute and visualize:
  - Per-session and period/overall driving efficiency (`kWh / 100 km` and `km / kWh`), SoC-adjusted when `evBatteryCapacityKwh` and `endSoc` are present.
  - Cost per km (`¢ / km` and `¢ / 100 km`).
  - Charging efficiency / wall-to-battery loss (`%`) when `startSoc`, `endSoc`, and `evBatteryCapacityKwh` are present.
  - Efficiency trend chart in the EV tab.
- Fix two existing bugs in `Services.jsx`:
  - Broken EV Edit button calling `handleOpenEditEvLog` instead of `handleOpenEditEvModal` (line 1150).
  - UTC-midnight date shift (`new Date(dateStr).toISOString()` on line 316) that shifts Costa Rica (UTC-6) session dates back by 1 day and would misalign bill-boundary matching.
- Maintain full EN/ES i18n coverage in `frontend/src/i18n.js` and non-destructive SQLite schema updates (`prisma db push`).

### Non-Goals
- Multi-vehicle support (single family EV for now).
- Automatic integration with vehicle APIs, OCPP chargers, or creating financial `Transaction` records from public charges.
- Automated PDF parsers for non-CNFL utilities (manual entry of `previousReadingDate` covers any other provider).

### Anti-Goals
- **Public sessions leaking into CNFL bill splits:** Public charging kWh must never be counted in `Avg EV Share`, the Utility Ledger EV badge, or the `EV vs. House (non-EV)` stacked bar chart.
- **Blocking quick logging:** `odometer`, `startSoc`, `endSoc`, and public `directCost` are all optional so users can still log a basic `Date + kWh` session without friction.
- **Data loss on upgrade:** Existing `ServiceConsumption` and `EvChargingLog` rows must remain valid after schema push, with clean fallback matching for historical bills that do not yet have `previousReadingDate`.

---

## 3. Approaches Considered

1. **Approach 1 — Simple Cumulative (Lowest Friction):** Add `odometer`, `chargeType`, and optional public `directCost`; compute only cumulative/period efficiency (`Δkm / total kWh`). Fast entry, but individual sessions look noisy after any 70–80% or public top-up.
2. **Approach 2 — Standard + "Partial Charge" Toggle (Fuelly-style):** Same as Approach 1 plus a `Partial charge` toggle that rolls partial-charge kWh forward until the next 90% session. Accurate cycles without needing battery capacity, but delays per-session efficiency whenever End % differs from 90%.
3. **Approach 3 — Battery % Tracking (`Start %` & `End %` + Usable Battery Capacity) *(Selected)*:** Record `endSoc` (prefilled to `90%`) and optional `startSoc`, plus configure `evBatteryCapacityKwh`. Gives immediate SoC-adjusted efficiency on every single session (including 70%, 80%, 100%, and public top-ups), cancels out to exact wall-to-wheel totals whenever returning to 90%, and unlocks charging-loss tracking when `startSoc` is entered.

**Why Approach 3 was chosen:** The user regularly charges to 90% with occasional 70–80% charges and public top-ups, and explicitly prefers entering battery percentages to get immediate per-session accuracy and charging telemetry.

---

## 4. Data Model & Backend Changes

### 4.1 Prisma Schema (`backend/prisma/schema.prisma`)

All additions are nullable or have defaults so `npx prisma db push` preserves existing SQLite data without data loss.

- **`ServiceConsumption`**
  - Add `previousReadingDate DateTime?` — Start boundary of the billing cycle (`FECHA FACTURA ANTERIOR` on CNFL bills).
- **`EvChargingLog`**
  - Change `billingPeriod String` → `billingPeriod String?` — Deprecated/optional legacy field retained only as a read fallback for pre-existing logs whose bills lack `previousReadingDate`.
  - Add `odometer Float?` — Vehicle odometer in km at charging point.
  - Add `startSoc Float?` — Battery State of Charge (%) before charging (`0–100`).
  - Add `endSoc Float?` — Battery State of Charge (%) after charging (`0–100`).
  - Add `chargeType String @default("home")` — `"home"` or `"public"`.
  - Add `directCost Float?` — Optional actual amount paid in CRC (`¢`) at a public charger (stored only when `chargeType === "public"`, matching the CRC-only currency model of `Services.jsx`).
- **`Setting`**
  - Add `evBatteryCapacityKwh Float?` — Usable battery capacity of the EV in kWh.
  - Add `evDefaultTargetSoc Int @default(90)` — Default `End %` prefilled when opening the Add EV Session modal.

### 4.2 Backend Controllers

- **`serviceConsumptionController.js`**
  - In `parseInvoicePdf`: extract `result.previousReadingDate = parseSpanishDate(datesLineMatch[3])` (`FECHA FACTURA ANTERIOR`) alongside `result.readingDate = parseSpanishDate(datesLineMatch[2])`.
  - In `createConsumption` and `updateConsumption`: accept and persist `previousReadingDate` (optional `DateTime?`, normalized to noon to avoid timezone shifts).
- **`evChargingController.js`**
  - In `createEvLog` and `updateEvLog`:
    - Require only `date` and `kwh` (no longer require `billingPeriod`).
    - Accept and persist `odometer`, `startSoc`, `endSoc`, `chargeType` (validate `"home"` | `"public"`, default `"home"`), `directCost`, `note`, and optional `billingPeriod`.
    - Validation: `kwh > 0`; if `odometer != null`, `odometer >= 0`; if `startSoc != null`, `0 <= startSoc <= 100`; if `endSoc != null`, `0 <= endSoc <= 100`; if both `startSoc` and `endSoc` are provided, `endSoc >= startSoc`; if `chargeType === "home"`, force `directCost = null`.
    - Normalize incoming `YYYY-MM-DD` dates to noon UTC (`YYYY-MM-DDT12:00:00.000Z`) so the calendar date never shifts across timezones.
- **`settingsController.js`**
  - In `updateSettings`: support partial updates or preserve/update `evBatteryCapacityKwh` (nullable positive float) and `evDefaultTargetSoc` (integer `1–100`, default `90`) without breaking callers that only send EV settings or only send general settings.

---

## 5. Core Matching & Efficiency Engine

Implement a pure, unit-tested frontend utility module (e.g., `frontend/src/lib/evUtils.js` + `frontend/src/lib/evUtils.test.js` using Node's built-in `node:test`, matching existing `themeColor.test.js` / `pwaLayout.test.js`).

### 5.1 Calendar-Day Normalization
Extract canonical `YYYY-MM-DD` calendar dates for all comparisons (using UTC date components when stored at noon UTC, or local date components consistently for `parseSpanishDate` values) so billing boundary matching is immune to UTC-6 timezone shifts.

### 5.2 Automatic Bill Matching (`matchEvSessionsToBills`)
1. Filter bills to `serviceType === "electricity"` and sort ascending by `readingDate` calendar day.
2. For each bill `b[i]`, compute its effective start day `startDay(b[i])`:
   - If `b[i].previousReadingDate` is set → use it.
   - Else if `i > 0` → infer from `b[i - 1].readingDate` (seamless backfill for older saved bills).
   - Else (earliest bill with no `previousReadingDate`) → `null`.
3. For each EV session `s`:
   - If `s.chargeType === "public"` → `matchStatus: "public"`, `matchedBill: null`, `effectivePeriod: null`.
   - Else (`"home"`):
     - Find the electricity bill `b[i]` where:
       - If `startDay(b[i]) != null`: `startDay(b[i]) < sessionDay <= endDay(b[i])` (half-open interval `(previousReadingDate, readingDate]`, which matches CNFL's exact `DÍAS FACTURADOS` count with zero overlap and zero gaps).
       - Else (earliest bill without `previousReadingDate`): match if `s.billingPeriod && s.billingPeriod === b[i].billingPeriod`, OR if `sessionDay <= endDay(b[i])` and within 35 days prior to `endDay(b[i])`.
     - If matched → `matchStatus: "matched"`, `matchedBill: b[i]`, `effectivePeriod: b[i].billingPeriod`.
     - Else if `electricityBills.length > 0` and `sessionDay > latestBillEndDay` → `matchStatus: "pending"` ("Pending bill"), `matchedBill: null`.
     - Else → `matchStatus: "unmatched"` ("No bill"), `matchedBill: null`.

### 5.3 Year Filtering Consistency
- A home session matched to a bill belongs to that bill's `billingPeriod` year (so a Dec 28 charge billed on Jan 24 stays grouped with the `01-YYYY` bill in both tabs).
- Pending, unmatched, and public sessions filter by their `session.date` year.

### 5.4 Efficiency, Distance, Cost/km & Charging Loss (`computeEvMetrics`)
Sort **all** EV sessions chronologically ascending (`date` asc, tie-break `odometer` asc, then `createdAt` asc) **before** applying the year filter so the first session in a selected year still calculates `Δkm` from the prior year's last odometer reading.

For each session `B` that has `odometer != null`:
1. Find the immediately preceding session `A` that also has `odometer != null`.
2. If no `A` exists, `B` is the baseline odometer anchor (`deltaKm: null`, `efficiency: null`).
3. Otherwise:
   - `deltaKm = B.odometer - A.odometer`. If `deltaKm <= 0`, treat efficiency as unavailable (`null`) to guard against out-of-order or typo readings.
   - `intervalSessions` = all sessions strictly after `A` up to and including `B` (so if a session between `A` and `B` omitted odometer, its `kwh` is still included in the interval energy rather than dropped).
   - `rawKwh = sum(s.kwh for s in intervalSessions)`.
   - **SoC adjustment:** If `evBatteryCapacityKwh > 0` AND `A.endSoc != null` AND `B.endSoc != null`:
     - `socAdjustmentKwh = ((A.endSoc - B.endSoc) / 100) * evBatteryCapacityKwh`
     - `effectiveKwh = rawKwh + socAdjustmentKwh`
     - `isSocAdjusted = true`
   - Else:
     - `effectiveKwh = rawKwh`
     - `isSocAdjusted = false`
   - If `effectiveKwh > 0`:
     - `kwhPer100Km = (effectiveKwh / deltaKm) * 100`
     - `kmPerKwh = deltaKm / effectiveKwh`
   - Else → `null` (guard against invalid SoC/capacity combination).
4. **Per-session cost (CRC):**
   - Home & matched (with `bill.consumption > 0`): `sessionCost = session.kwh * (bill.amount / bill.consumption)` in `CRC` (or `bill.currency`).
   - Public with `directCost != null`: `sessionCost = session.directCost` in `CRC`.
   - Pending / unmatched / public without cost: `sessionCost = null`.
   - **Interval cost/km:** Only when *every* session in `intervalSessions` has a known `sessionCost` and `deltaKm > 0`, compute `intervalCost = sum(s.sessionCost)` and `costPerKm = intervalCost / deltaKm`.
5. **Charging Efficiency / Loss (per session):**
   - When `evBatteryCapacityKwh > 0`, `startSoc != null`, `endSoc != null`, `endSoc > startSoc`, and `kwh > 0`:
     - `energyIntoBatteryKwh = ((endSoc - startSoc) / 100) * evBatteryCapacityKwh`
     - `chargingEfficiencyPct = (energyIntoBatteryKwh / kwh) * 100`
     - `chargingLossPct = 100 - chargingEfficiencyPct`
6. **Filtered-Period Summary Aggregates:**
   - `totalEvKwh`, `homeEvKwh`, `publicEvKwh`, `totalEvSessions` (over filtered sessions).
   - `totalDistanceKm` = sum of valid `deltaKm` in filtered sessions.
   - `avgKwhPer100Km` & `avgKmPerKwh` = computed from `sum(effectiveKwh)` and `sum(deltaKm)` across valid intervals in filtered sessions (intermediate `End %` adjustments telescope and cancel out cleanly).
   - `avgCostPerKm` = computed from `sum(intervalCost) / sum(deltaKm)` across valid intervals where cost is known (so pending-bill sessions never artificially lower `¢ / km`).
   - `avgChargingEfficiencyPct` = weighted average `sum(energyIntoBatteryKwh) / sum(session.kwh) * 100` across filtered sessions with valid `startSoc` & `endSoc`.
   - `avgEvShare` & CNFL chart series (`evAllocationChartData`, `evCostChartData`, Utility Ledger EV badges) = strictly from **Home** sessions matched to electricity bills.
   - `totalEstCost` = home matched estimated cost + public direct cost (with home vs. public breakdown when public costs exist).

---

## 6. UI / UX Changes

### 6.1 EV Tab (`frontend/src/pages/Services.jsx`)
- **Vehicle Config Strip:** A compact collapsible/inline bar at the top of the EV tab displaying `Battery Capacity (kWh)` and `Default Target %` (e.g., `90%`) with quick edit/save via `updateSettings`. If `evBatteryCapacityKwh` is unset, display a subtle hint noting that setting it enables SoC-adjusted efficiency and charging-loss metrics.
- **KPI Summary Grid (6 cards, responsive 2/3-col grid):**
  1. **Energy Charged** (`kWh`, subtitle showing Home vs. Public split when public sessions exist)
  2. **Distance Tracked** (`km`, subtitle showing session count)
  3. **Avg Efficiency** (`kWh / 100 km`, subtitle showing `km / kWh`)
  4. **Avg Cost / km** (`¢ / km`, subtitle showing `¢ / 100 km`)
  5. **Avg EV Share** (`%` of home electricity bills)
  6. **Total EV Cost** (home matched + public direct cost, plus subtle Avg Charging Efficiency `%` badge when available)
- **Charts:**
  - Keep existing **Energy Allocation (EV vs. House kWh)** and **EV Cost Trend** charts (powered by auto-matched Home sessions only).
  - Add **Vehicle Efficiency Trend** (Line chart of `kWh / 100 km` across sessions with valid efficiency; tooltip displays `kWh / 100 km`, `km / kWh`, `Δkm`, `Start% → End%`, and `Home`/`Public`).
- **Add / Edit EV Session Modal:**
  - Segmented toggle: **Home** (default) | **Public**
  - **Session Date** (required)
  - **Energy Charged (kWh)** (required)
  - **Odometer (km)** (optional; placeholder shows `Last: X km`; non-blocking inline warning if lower than chronologically previous odometer)
  - **Start %** (optional, 0–100) and **End %** (optional, 0–100; prefilled with `settings.evDefaultTargetSoc ?? 90` when adding a new session)
  - **Direct Cost (¢ / CRC)** (optional; visible only when `Public` is selected)
  - **Note** (optional)
  - Remove `Billing Period` input completely.
  - Fix Edit button bug (`handleOpenEditEvModal`).
- **EV History Ledger Table:**
  - Columns: `Session Date`, `Source / Period` (`05-2026` badge for matched Home, amber `Pending bill` badge, muted `No bill` badge, or sky `Public` badge), `Energy (kWh)`, `Odometer` (`18,650 km` + `+230 km` subtitle), `Battery %` (`35% → 90%` + subtle `89% eff.` subtitle when available), `Efficiency` (`16.2 kWh/100km` + `6.2 km/kWh`), `Cost` (`Est.` for home / actual for public / `-` when pending), `Note`, `Actions`.

### 6.2 Utility Consumption Tab (`frontend/src/pages/Services.jsx`)
- Add `Previous Reading Date` input to the Add/Edit Service Log modal (auto-populated from `FECHA FACTURA ANTERIOR` when uploading a CNFL PDF).
- Utility History Ledger EV badges (`kWh EV (%)` and `Est. EV Cost`) use the auto-matched Home EV summary for each bill.

### 6.3 Translations (`frontend/src/i18n.js`)
- Add English and Spanish strings for all new labels, badges, tooltips, and validation/hint messages.

---

## 7. Decisions Left to the Builder

- Exact visual layout/icon choices for the compact Vehicle Config strip, KPI card accents, and Efficiency Trend chart styling (match existing glass-card / gold / sky / emerald palette in `Services.jsx`).
- Exact helper function signatures and internal structure of `frontend/src/lib/evUtils.js`.
- Whether `updateSettings` in `settingsController.js` merges only supplied keys (`!== undefined`) so partial updates from the EV tab never overwrite unrelated settings. *(Recommended: yes, make `updateSettings` handle partial fields safely.)*
- Whether the `Cost / km` KPI card shows `—` when no odometer + matched cost intervals exist yet.
