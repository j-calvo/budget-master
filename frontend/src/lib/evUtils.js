export function toCalendarDay(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toISOString().slice(0, 10);
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  return null;
}

export function extractBillingPeriodYear(billingPeriod, fallbackDate) {
  if (billingPeriod && typeof billingPeriod === 'string') {
    const parts = billingPeriod.split('-');
    const yr = parts.length > 1 ? parts[1] : parts[0];
    if (yr && yr.length === 4) return yr;
  }
  const day = toCalendarDay(fallbackDate);
  return day ? day.slice(0, 4) : null;
}

function subtractDays(dayStr, days) {
  const [y, m, d] = dayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export function matchEvSessionsToBills(evLogs = [], serviceLogs = []) {
  const electricityBills = serviceLogs
    .filter((l) => l.serviceType === 'electricity' && toCalendarDay(l.readingDate))
    .map((bill) => ({
      bill,
      endDay: toCalendarDay(bill.readingDate),
      explicitStartDay: toCalendarDay(bill.previousReadingDate),
    }))
    .sort((a, b) => a.endDay.localeCompare(b.endDay));

  const billWindows = electricityBills.map((entry, idx) => ({
    bill: entry.bill,
    startDay: entry.explicitStartDay || (idx > 0 ? electricityBills[idx - 1].endDay : null),
    endDay: entry.endDay,
  }));

  const latestBillEndDay = billWindows.length > 0 ? billWindows[billWindows.length - 1].endDay : null;
  const result = new Map();

  for (const session of evLogs) {
    const chargeType = session.chargeType === 'public' ? 'public' : 'home';
    const sessionDay = toCalendarDay(session.date);
    const fallbackYear = sessionDay ? sessionDay.slice(0, 4) : extractBillingPeriodYear(session.billingPeriod, null);

    if (chargeType === 'public') {
      result.set(session.id, {
        matchStatus: 'public',
        matchedBill: null,
        effectivePeriod: null,
        effectiveYear: fallbackYear,
      });
      continue;
    }

    let matched = null;
    if (sessionDay) {
      for (const win of billWindows) {
        if (win.startDay) {
          if (sessionDay > win.startDay && sessionDay <= win.endDay) {
            matched = win.bill;
            break;
          }
        } else {
          const legacyPeriodMatch = Boolean(
            session.billingPeriod &&
            session.billingPeriod === win.bill.billingPeriod &&
            sessionDay <= win.endDay
          );
          const windowMatch = sessionDay <= win.endDay && sessionDay > subtractDays(win.endDay, 35);
          if (legacyPeriodMatch || windowMatch) {
            matched = win.bill;
            break;
          }
        }
      }
    }

    if (matched) {
      result.set(session.id, {
        matchStatus: 'matched',
        matchedBill: matched,
        effectivePeriod: matched.billingPeriod,
        effectiveYear: extractBillingPeriodYear(matched.billingPeriod, matched.readingDate),
      });
    } else if (latestBillEndDay && sessionDay && sessionDay > latestBillEndDay) {
      result.set(session.id, {
        matchStatus: 'pending',
        matchedBill: null,
        effectivePeriod: null,
        effectiveYear: fallbackYear,
      });
    } else {
      result.set(session.id, {
        matchStatus: 'unmatched',
        matchedBill: null,
        effectivePeriod: null,
        effectiveYear: fallbackYear,
      });
    }
  }

  return result;
}

function compareSessionsAsc(a, b) {
  const dayA = toCalendarDay(a.date) || '';
  const dayB = toCalendarDay(b.date) || '';
  if (dayA !== dayB) return dayA.localeCompare(dayB);

  const odoA = a.odometer != null ? Number(a.odometer) : Number.POSITIVE_INFINITY;
  const odoB = b.odometer != null ? Number(b.odometer) : Number.POSITIVE_INFINITY;
  if (odoA !== odoB) return odoA - odoB;

  const createdA = a.createdAt ? String(a.createdAt) : '';
  const createdB = b.createdAt ? String(b.createdAt) : '';
  return createdA.localeCompare(createdB);
}

export function analyzeEvData({
  evLogs = [],
  serviceLogs = [],
  selectedYear = 'ALL',
  evBatteryCapacityKwh = null,
} = {}) {
  const capacity = evBatteryCapacityKwh != null && Number(evBatteryCapacityKwh) > 0
    ? Number(evBatteryCapacityKwh)
    : null;

  const matchMap = matchEvSessionsToBills(evLogs, serviceLogs);
  const sortedAsc = [...evLogs].sort(compareSessionsAsc);

  let lastAnchor = null;
  let pendingIntervalSessions = [];

  const enrichedAsc = sortedAsc.map((session) => {
    const match = matchMap.get(session.id) || {
      matchStatus: 'unmatched',
      matchedBill: null,
      effectivePeriod: null,
      effectiveYear: toCalendarDay(session.date)?.slice(0, 4) || null,
    };

    const chargeType = session.chargeType === 'public' ? 'public' : 'home';
    const kwh = Number(session.kwh) || 0;
    const odometer = session.odometer != null && Number.isFinite(Number(session.odometer))
      ? Number(session.odometer)
      : null;
    const startSoc = session.startSoc != null && Number.isFinite(Number(session.startSoc))
      ? Number(session.startSoc)
      : null;
    const endSoc = session.endSoc != null && Number.isFinite(Number(session.endSoc))
      ? Number(session.endSoc)
      : null;
    const directCost = chargeType === 'public' && session.directCost != null && Number.isFinite(Number(session.directCost))
      ? Number(session.directCost)
      : null;

    // Session cost (CRC)
    let sessionCost = null;
    if (chargeType === 'home' && match.matchedBill && match.matchedBill.consumption > 0) {
      const rate = match.matchedBill.amount / match.matchedBill.consumption;
      sessionCost = kwh * rate;
    } else if (chargeType === 'public' && directCost != null) {
      sessionCost = directCost;
    }

    // Charging efficiency & wall-to-battery loss
    let energyIntoBatteryKwh = null;
    let chargingEfficiencyPct = null;
    let chargingLossPct = null;
    if (capacity && startSoc != null && endSoc != null && endSoc > startSoc && kwh > 0) {
      energyIntoBatteryKwh = ((endSoc - startSoc) / 100) * capacity;
      chargingEfficiencyPct = (energyIntoBatteryKwh / kwh) * 100;
      chargingLossPct = 100 - chargingEfficiencyPct;
    }

    const baseEnriched = {
      ...session,
      chargeType,
      calendarDay: toCalendarDay(session.date),
      matchStatus: match.matchStatus,
      matchedBill: match.matchedBill,
      effectivePeriod: match.effectivePeriod,
      effectiveYear: match.effectiveYear,
      sessionCost,
      energyIntoBatteryKwh,
      chargingEfficiencyPct,
      chargingLossPct,
      deltaKm: null,
      rawIntervalKwh: null,
      effectiveKwh: null,
      isSocAdjusted: false,
      kwhPer100Km: null,
      kmPerKwh: null,
      intervalCost: null,
      costPerKm: null,
    };

    if (odometer == null) {
      if (lastAnchor) {
        pendingIntervalSessions.push(baseEnriched);
      }
      return baseEnriched;
    }

    if (!lastAnchor) {
      lastAnchor = baseEnriched;
      pendingIntervalSessions = [];
      return baseEnriched;
    }

    const deltaKm = odometer - Number(lastAnchor.odometer);
    if (deltaKm <= 0) {
      // Invalid/decreasing odometer typo: do not advance anchor, keep kwh in pending pool
      pendingIntervalSessions.push(baseEnriched);
      return baseEnriched;
    }

    const intervalSessions = [...pendingIntervalSessions, baseEnriched];
    const rawIntervalKwh = intervalSessions.reduce((sum, s) => sum + (Number(s.kwh) || 0), 0);

    let effectiveKwh = rawIntervalKwh;
    let isSocAdjusted = false;
    if (capacity && lastAnchor.endSoc != null && endSoc != null) {
      const socAdjustmentKwh = ((Number(lastAnchor.endSoc) - endSoc) / 100) * capacity;
      effectiveKwh = rawIntervalKwh + socAdjustmentKwh;
      isSocAdjusted = true;
    }

    let kwhPer100Km = null;
    let kmPerKwh = null;
    if (effectiveKwh > 0 && Number.isFinite(effectiveKwh)) {
      kwhPer100Km = (effectiveKwh / deltaKm) * 100;
      kmPerKwh = deltaKm / effectiveKwh;
    }

    let intervalCost = null;
    let costPerKm = null;
    if (intervalSessions.every((s) => s.sessionCost != null)) {
      intervalCost = intervalSessions.reduce((sum, s) => sum + s.sessionCost, 0);
      costPerKm = intervalCost / deltaKm;
    }

    baseEnriched.deltaKm = deltaKm;
    baseEnriched.rawIntervalKwh = rawIntervalKwh;
    baseEnriched.effectiveKwh = effectiveKwh > 0 ? effectiveKwh : null;
    baseEnriched.isSocAdjusted = isSocAdjusted;
    baseEnriched.kwhPer100Km = kwhPer100Km;
    baseEnriched.kmPerKwh = kmPerKwh;
    baseEnriched.intervalCost = intervalCost;
    baseEnriched.costPerKm = costPerKm;

    lastAnchor = baseEnriched;
    pendingIntervalSessions = [];
    return baseEnriched;
  });

  // Home summary by billing period (strictly Home & matched sessions)
  const homeSummaryByPeriod = {};
  for (const s of enrichedAsc) {
    if (s.chargeType === 'home' && s.matchStatus === 'matched' && s.effectivePeriod) {
      if (!homeSummaryByPeriod[s.effectivePeriod]) {
        homeSummaryByPeriod[s.effectivePeriod] = { kwh: 0, sessions: 0 };
      }
      homeSummaryByPeriod[s.effectivePeriod].kwh += Number(s.kwh) || 0;
      homeSummaryByPeriod[s.effectivePeriod].sessions += 1;
    }
  }

  // Filter sessions & electricity bills by selectedYear
  const filteredAsc = selectedYear === 'ALL'
    ? enrichedAsc
    : enrichedAsc.filter((s) => s.effectiveYear === selectedYear);

  const filteredSessions = [...filteredAsc].reverse();

  const filteredElectricityBills = serviceLogs
    .filter((l) => {
      if (l.serviceType !== 'electricity') return false;
      if (selectedYear === 'ALL') return true;
      return extractBillingPeriodYear(l.billingPeriod, l.readingDate) === selectedYear;
    })
    .sort((a, b) => (toCalendarDay(a.readingDate) || '').localeCompare(toCalendarDay(b.readingDate) || ''));

  // Aggregate KPI stats
  let totalEvKwh = 0;
  let homeEvKwh = 0;
  let publicEvKwh = 0;
  let homeSessions = 0;
  let publicSessions = 0;
  let homeEstCost = 0;
  let publicDirectCost = 0;

  let totalDistanceKm = 0;
  let efficiencyDistanceKm = 0;
  let totalEfficiencyKwh = 0;
  let costIntervalCostSum = 0;
  let costIntervalKmSum = 0;
  let chargingBatteryKwhSum = 0;
  let chargingWallKwhSum = 0;

  for (const s of filteredAsc) {
    const kwh = Number(s.kwh) || 0;
    totalEvKwh += kwh;
    if (s.chargeType === 'public') {
      publicEvKwh += kwh;
      publicSessions += 1;
      if (s.sessionCost != null) publicDirectCost += s.sessionCost;
    } else {
      homeEvKwh += kwh;
      homeSessions += 1;
      if (s.sessionCost != null) homeEstCost += s.sessionCost;
    }

    if (s.deltaKm != null && s.deltaKm > 0) {
      totalDistanceKm += s.deltaKm;
      if (s.effectiveKwh != null && s.effectiveKwh > 0) {
        efficiencyDistanceKm += s.deltaKm;
        totalEfficiencyKwh += s.effectiveKwh;
      }
    }

    if (s.deltaKm != null && s.deltaKm > 0 && s.intervalCost != null) {
      costIntervalCostSum += s.intervalCost;
      costIntervalKmSum += s.deltaKm;
    }

    if (s.energyIntoBatteryKwh != null && kwh > 0) {
      chargingBatteryKwhSum += s.energyIntoBatteryKwh;
      chargingWallKwhSum += kwh;
    }
  }

  let shareSum = 0;
  let shareCount = 0;
  for (const bill of filteredElectricityBills) {
    const homeInfo = homeSummaryByPeriod[bill.billingPeriod];
    if (homeInfo && homeInfo.kwh > 0 && bill.consumption > 0) {
      shareSum += (homeInfo.kwh / bill.consumption) * 100;
      shareCount += 1;
    }
  }

  const avgEvShare = shareCount > 0 ? shareSum / shareCount : 0;
  const avgKwhPer100Km = efficiencyDistanceKm > 0 && totalEfficiencyKwh > 0
    ? (totalEfficiencyKwh / efficiencyDistanceKm) * 100
    : null;
  const avgKmPerKwh = efficiencyDistanceKm > 0 && totalEfficiencyKwh > 0
    ? efficiencyDistanceKm / totalEfficiencyKwh
    : null;
  const avgCostPerKm = costIntervalKmSum > 0 ? costIntervalCostSum / costIntervalKmSum : null;
  const avgChargingEfficiencyPct = chargingWallKwhSum > 0
    ? (chargingBatteryKwhSum / chargingWallKwhSum) * 100
    : null;

  // Charts
  const allocationChartData = filteredElectricityBills.map((bill) => {
    const totalKwh = bill.consumption || 0;
    const evKwh = homeSummaryByPeriod[bill.billingPeriod]?.kwh || 0;
    return {
      period: bill.billingPeriod,
      EV: parseFloat(evKwh.toFixed(2)),
      House: parseFloat(Math.max(0, totalKwh - evKwh).toFixed(2)),
    };
  });

  const costChartData = filteredElectricityBills.map((bill) => {
    const totalBill = bill.amount || 0;
    const totalKwh = bill.consumption || 0;
    const evKwh = homeSummaryByPeriod[bill.billingPeriod]?.kwh || 0;
    const rate = totalKwh > 0 ? totalBill / totalKwh : 0;
    return {
      period: bill.billingPeriod,
      evCost: parseFloat((evKwh * rate).toFixed(2)),
      totalBill,
    };
  });

  const efficiencyChartData = filteredAsc
    .filter((s) => s.kwhPer100Km != null)
    .map((s) => ({
      id: s.id,
      date: s.calendarDay,
      kwhPer100Km: parseFloat(s.kwhPer100Km.toFixed(2)),
      kmPerKwh: parseFloat(s.kmPerKwh.toFixed(2)),
      deltaKm: s.deltaKm,
      startSoc: s.startSoc,
      endSoc: s.endSoc,
      chargeType: s.chargeType,
      isSocAdjusted: s.isSocAdjusted,
    }));

  // Latest valid odometer across all sessions
  const latestOdometer = lastAnchor ? Number(lastAnchor.odometer) : null;

  // Available years across utility bills and EV sessions
  const yearSet = new Set([new Date().getFullYear().toString()]);
  for (const l of serviceLogs) {
    const yr = extractBillingPeriodYear(l.billingPeriod, l.readingDate);
    if (yr) yearSet.add(yr);
  }
  for (const s of enrichedAsc) {
    if (s.effectiveYear) yearSet.add(s.effectiveYear);
  }
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  return {
    enrichedAll: enrichedAsc,
    filteredSessions,
    stats: {
      totalEvKwh,
      homeEvKwh,
      publicEvKwh,
      totalEvSessions: filteredAsc.length,
      homeSessions,
      publicSessions,
      totalDistanceKm,
      avgKwhPer100Km,
      avgKmPerKwh,
      avgCostPerKm,
      avgChargingEfficiencyPct,
      avgEvShare,
      totalEstCost: homeEstCost + publicDirectCost,
      homeEstCost,
      publicDirectCost,
    },
    homeSummaryByPeriod,
    efficiencyChartData,
    allocationChartData,
    costChartData,
    latestOdometer,
    availableYears,
  };
}
