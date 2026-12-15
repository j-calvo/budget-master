function parseSpanishDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.trim().split('-');
  if (parts.length !== 3) return null;

  const day = parseInt(parts[0], 10);
  const monthAbbr = parts[1].toUpperCase();
  const year = parseInt(parts[2], 10);

  const months = {
    ENE: 0, FEB: 1, MAR: 2, ABR: 3, MAY: 4, JUN: 5,
    JUL: 6, AGO: 7, SET: 8, SEP: 8, OCT: 9, NOV: 10, DIC: 11,
  };

  const month = months[monthAbbr];
  if (month === undefined || Number.isNaN(day) || Number.isNaN(year)) return null;

  return new Date(Date.UTC(year, month, day, 12, 0, 0));
}

function normalizeCalendarDate(value) {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (dateOnlyMatch) {
      const year = parseInt(dateOnlyMatch[1], 10);
      const month = parseInt(dateOnlyMatch[2], 10) - 1;
      const day = parseInt(dateOnlyMatch[3], 10);
      return new Date(Date.UTC(year, month, day, 12, 0, 0));
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 12, 0, 0));
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 12, 0, 0));
  }

  return null;
}

function parseCnflInvoiceText(text) {
  const result = {
    serviceType: 'electricity',
    provider: 'CNFL',
    currency: 'CRC',
    unit: 'kWh',
  };

  // 1. Invoice & NISE
  const invoiceNiseRegex = /\b(11\d{7})\b.*\b(\d{8})\b/;
  const invoiceNiseMatch = text.match(invoiceNiseRegex);
  if (invoiceNiseMatch) {
    result.invoiceNumber = invoiceNiseMatch[1];
    result.nise = invoiceNiseMatch[2];
  }

  // 2. Dates line: DÍAS FACTURADOS | FECHA FACTURA ACTUAL | FECHA FACTURA ANTERIOR | PRÓXIMA | EMISIÓN
  const datesLineRegex = /¢\s*[\d,.]+\s+(\d+)\s+(\d{1,2}-[A-Z]{3}-\d{4})\s+(\d{1,2}-[A-Z]{3}-\d{4})\s+(\d{1,2}-[A-Z]{3}-\d{4})\s+(\d{1,2}-[A-Z]{3}-\d{4})/;
  const datesLineMatch = text.match(datesLineRegex);
  if (datesLineMatch) {
    result.readingDate = parseSpanishDate(datesLineMatch[2]);
    result.previousReadingDate = parseSpanishDate(datesLineMatch[3]);
  }

  // 3. Readings & Consumption
  const readingsRegex = /\s*(\d+)\s+([\d,.]+)\s+¢\s*[\d,.]+\s+(\d+)\s+(\d+)\s+(\d+)\s+(NO ESTIMADA|ESTIMADA)/;
  const readingsMatch = text.match(readingsRegex);
  if (readingsMatch) {
    result.consumption = parseInt(readingsMatch[1], 10);
    result.currentReading = parseInt(readingsMatch[3], 10);
    result.previousReading = parseInt(readingsMatch[4], 10);
  }

  // 4. Billing period (MM-YYYY)
  const periodRegex = /\b(\d{2}-\d{4})\b/;
  const periodMatch = text.match(periodRegex);
  if (periodMatch) {
    result.billingPeriod = periodMatch[1];
  }

  // 5. Cost breakdowns using specific codes
  const energyMatch = text.match(/\b1\s+ENERGÍA\s+¢\s*([\d,.]+)/);
  result.energyCost = energyMatch ? parseFloat(energyMatch[1].replace(/,/g, '')) : null;

  const publicLightingMatch = text.match(/\b6\s+ALUMBRADO PÚBLICO\s+¢\s*([\d,.]+)/);
  result.publicLighting = publicLightingMatch ? parseFloat(publicLightingMatch[1].replace(/,/g, '')) : null;

  const taxMatch = text.match(/IVG\s+IMPUESTO VALOR AGREGADO\s+¢\s*([\d,.]+)/);
  result.tax = taxMatch ? parseFloat(taxMatch[1].replace(/,/g, '')) : null;

  const firefightersMatch = text.match(/TRB\s+TRIBUTO BOMBEROS\s+¢\s*([\d,.]+)/);
  result.otherCharges = firefightersMatch ? parseFloat(firefightersMatch[1].replace(/,/g, '')) : null;

  // 6. Due Date
  const dueDateRegex = /TRIBUTO BOMBEROS.*\s+(\d{1,2}-[A-Z]{3}-\d{4})\b/;
  const dueDateMatch = text.match(dueDateRegex);
  if (dueDateMatch) {
    result.dueDate = parseSpanishDate(dueDateMatch[1]);
  }

  // 7. Total Amount
  const totalAmountRegex = /TOTAL POR PAGAR[\s\S]*?¢\s*([\d,.]+)/i;
  const totalAmountMatch = text.match(totalAmountRegex);
  if (totalAmountMatch) {
    result.amount = parseFloat(totalAmountMatch[1].replace(/,/g, ''));
  }

  return result;
}

module.exports = {
  parseSpanishDate,
  normalizeCalendarDate,
  parseCnflInvoiceText,
};
