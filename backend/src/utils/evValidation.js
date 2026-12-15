const { normalizeCalendarDate } = require('./cnflParser');

const ALLOWED_CHARGE_TYPES = new Set(['home', 'public']);

function parseOptionalNumber(value) {
  if (value === null || value === undefined || value === '') {
    return { provided: value !== undefined, value: null };
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return { provided: true, invalid: true };
  }
  return { provided: true, value: num };
}

function validateEvLogPayload(body = {}, existing = null) {
  const isUpdate = Boolean(existing);

  // Date
  let date;
  if (body.date !== undefined) {
    date = normalizeCalendarDate(body.date);
    if (!date) return { error: 'Invalid date' };
  } else if (isUpdate) {
    date = existing.date;
  } else {
    return { error: 'Missing required fields: date, kwh' };
  }

  // kWh
  let kwh;
  if (body.kwh !== undefined) {
    const parsed = parseOptionalNumber(body.kwh);
    if (parsed.invalid || parsed.value === null || parsed.value <= 0) {
      return { error: 'Energy charged (kwh) must be a positive number' };
    }
    kwh = parsed.value;
  } else if (isUpdate) {
    kwh = existing.kwh;
  } else {
    return { error: 'Missing required fields: date, kwh' };
  }

  // Charge Type
  let chargeType;
  if (body.chargeType !== undefined && body.chargeType !== null && body.chargeType !== '') {
    if (!ALLOWED_CHARGE_TYPES.has(body.chargeType)) {
      return { error: 'Invalid chargeType: must be "home" or "public"' };
    }
    chargeType = body.chargeType;
  } else if (isUpdate) {
    chargeType = existing.chargeType || 'home';
  } else {
    chargeType = 'home';
  }

  // Billing period (optional legacy field)
  let billingPeriod;
  if (body.billingPeriod !== undefined) {
    billingPeriod = body.billingPeriod ? String(body.billingPeriod).trim() : null;
  } else if (isUpdate) {
    billingPeriod = existing.billingPeriod ?? null;
  } else {
    billingPeriod = null;
  }

  // Odometer (optional >= 0)
  let odometer;
  if (body.odometer !== undefined) {
    const parsed = parseOptionalNumber(body.odometer);
    if (parsed.invalid || (parsed.value !== null && parsed.value < 0)) {
      return { error: 'Odometer must be a non-negative number' };
    }
    odometer = parsed.value;
  } else {
    odometer = isUpdate ? (existing.odometer ?? null) : null;
  }

  // Start SoC (optional 0..100)
  let startSoc;
  if (body.startSoc !== undefined) {
    const parsed = parseOptionalNumber(body.startSoc);
    if (parsed.invalid || (parsed.value !== null && (parsed.value < 0 || parsed.value > 100))) {
      return { error: 'Start SoC must be between 0 and 100' };
    }
    startSoc = parsed.value;
  } else {
    startSoc = isUpdate ? (existing.startSoc ?? null) : null;
  }

  // End SoC (optional 0..100)
  let endSoc;
  if (body.endSoc !== undefined) {
    const parsed = parseOptionalNumber(body.endSoc);
    if (parsed.invalid || (parsed.value !== null && (parsed.value < 0 || parsed.value > 100))) {
      return { error: 'End SoC must be between 0 and 100' };
    }
    endSoc = parsed.value;
  } else {
    endSoc = isUpdate ? (existing.endSoc ?? null) : null;
  }

  if (startSoc !== null && endSoc !== null && endSoc < startSoc) {
    return { error: 'End SoC must be greater than or equal to Start SoC' };
  }

  // Direct cost (public only, >= 0)
  let directCost;
  if (chargeType === 'home') {
    directCost = null;
  } else if (body.directCost !== undefined) {
    const parsed = parseOptionalNumber(body.directCost);
    if (parsed.invalid || (parsed.value !== null && parsed.value < 0)) {
      return { error: 'Direct cost must be a non-negative number' };
    }
    directCost = parsed.value;
  } else {
    directCost = isUpdate ? (existing.directCost ?? null) : null;
  }

  // Note
  let note;
  if (body.note !== undefined) {
    note = body.note ? String(body.note) : null;
  } else {
    note = isUpdate ? (existing.note ?? null) : null;
  }

  return {
    data: {
      date,
      billingPeriod,
      kwh,
      odometer,
      startSoc,
      endSoc,
      chargeType,
      directCost,
      note,
    },
  };
}

function buildSettingsUpdateData(body = {}, existing = {}) {
  const data = {
    defaultCurrency: body.defaultCurrency !== undefined ? body.defaultCurrency : existing.defaultCurrency,
    language: body.language !== undefined ? body.language : existing.language,
    theme: body.theme !== undefined ? body.theme : existing.theme,
    fontFamily: body.fontFamily !== undefined ? body.fontFamily : existing.fontFamily,
    budgetStartDay: body.budgetStartDay !== undefined ? (parseInt(body.budgetStartDay, 10) || 1) : existing.budgetStartDay,
    payFrequency: body.payFrequency !== undefined ? body.payFrequency : existing.payFrequency,
    payDay: body.payDay !== undefined ? (parseInt(body.payDay, 10) || 1) : existing.payDay,
    payDay2: body.payDay2 !== undefined ? (body.payDay2 ? parseInt(body.payDay2, 10) : null) : existing.payDay2,
    payDayOfWeek: body.payDayOfWeek !== undefined
      ? (body.payDayOfWeek !== null && body.payDayOfWeek !== '' ? parseInt(body.payDayOfWeek, 10) : null)
      : existing.payDayOfWeek,
    evBatteryCapacityKwh: existing.evBatteryCapacityKwh ?? null,
    evDefaultTargetSoc: existing.evDefaultTargetSoc ?? 90,
  };

  if (body.evBatteryCapacityKwh !== undefined) {
    const parsed = parseOptionalNumber(body.evBatteryCapacityKwh);
    if (parsed.invalid || (parsed.value !== null && parsed.value <= 0)) {
      return { error: 'EV battery capacity (kWh) must be a positive number' };
    }
    data.evBatteryCapacityKwh = parsed.value;
  }

  if (body.evDefaultTargetSoc !== undefined) {
    const parsed = parseOptionalNumber(body.evDefaultTargetSoc);
    if (
      parsed.invalid ||
      parsed.value === null ||
      !Number.isInteger(parsed.value) ||
      parsed.value < 1 ||
      parsed.value > 100
    ) {
      return { error: 'EV default target SoC must be an integer between 1 and 100' };
    }
    data.evDefaultTargetSoc = parsed.value;
  }

  return { data };
}

module.exports = {
  validateEvLogPayload,
  buildSettingsUpdateData,
};
