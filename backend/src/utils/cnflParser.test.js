const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSpanishDate, normalizeCalendarDate, parseCnflInvoiceText } = require('./cnflParser');

const CNFL_BILL_APR_2026 = `
         FACTURA                                           NISE
        116903557         TARIFA RESIDENCIAL             28053358

 DEPÓSITO DE GARANTÍA DÍAS FACTURADOS FECHA FACTURA ACTUAL FECHA FACTURA ANTERIOR FECHA PRÓXIMA FACTURA FECHA EMISIÓN-PUESTA AL COBRO
         ¢ 32,440.00                 30                  24-ABR-2026                    25-MAR-2026                 25-MAY-2026                         28-ABR-2026

    CONSUMO kWh   CONSUMO DIARIO (kWh)   ALUMBRADO PÚBLICO   LECTURA ACTUAL   LECTURA ANTERIOR   CONSTANTE   RAZÓN ESTIMACIÓN
             416                 13,87              ¢ 3.02            31224              30808           1   NO ESTIMADA

  COD.   DETALLE                     IMPORTE       MES AL COBRO
                                                     04-2026
    1    ENERGÍA                  ¢ 31,260.00
    6    ALUMBRADO PÚBLICO         ¢ 1,255.00
   IVG   IMPUESTO VALOR AGREGADO   ¢ 4,065.00      VENCIMIENTO
   TRB   TRIBUTO BOMBEROS            ¢ 545.00      12-MAY-2026

   TOTAL POR PAGAR
                                  ¢ 37,125.00
`;

const CNFL_BILL_MAY_2026 = `
         FACTURA                                           NISE
        117559317         TARIFA RESIDENCIAL             28053358

 DEPÓSITO DE GARANTÍA DÍAS FACTURADOS FECHA FACTURA ACTUAL FECHA FACTURA ANTERIOR FECHA PRÓXIMA FACTURA FECHA EMISIÓN-PUESTA AL COBRO
         ¢ 32,440.00                 31                25-MAY-2026                    24-ABR-2026                  24-JUN-2026                            28-MAY-2026

    CONSUMO kWh   CONSUMO DIARIO (kWh)   ALUMBRADO PÚBLICO   LECTURA ACTUAL   LECTURA ANTERIOR   CONSTANTE   RAZÓN ESTIMACIÓN
            392                 12,65              ¢ 3.02            31616              31224           1   NO ESTIMADA

  COD.   DETALLE                     IMPORTE       MES AL COBRO
                                                     05-2026
    1    ENERGÍA                  ¢ 29,045.00
    6    ALUMBRADO PÚBLICO         ¢ 1,185.00
   IVG   IMPUESTO VALOR AGREGADO   ¢ 3,775.00      VENCIMIENTO
   TRB   TRIBUTO BOMBEROS            ¢ 510.00      10-JUN-2026

   TOTAL POR PAGAR
                                  ¢ 34,515.00
`;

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
  const parsedApr = parseCnflInvoiceText(CNFL_BILL_APR_2026);
  assert.equal(parsedApr.billingPeriod, '04-2026');
  assert.equal(parsedApr.readingDate.toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(parsedApr.previousReadingDate.toISOString(), '2026-03-25T12:00:00.000Z');
  assert.equal(parsedApr.dueDate.toISOString(), '2026-05-12T12:00:00.000Z');
  assert.equal(parsedApr.consumption, 416);
  assert.equal(parsedApr.amount, 37125);

  const parsedMay = parseCnflInvoiceText(CNFL_BILL_MAY_2026);
  assert.equal(parsedMay.billingPeriod, '05-2026');
  assert.equal(parsedMay.readingDate.toISOString(), '2026-05-25T12:00:00.000Z');
  assert.equal(parsedMay.previousReadingDate.toISOString(), '2026-04-24T12:00:00.000Z');
  assert.equal(parsedMay.dueDate.toISOString(), '2026-06-10T12:00:00.000Z');
  assert.equal(parsedMay.consumption, 392);
  assert.equal(parsedMay.amount, 34515);
});
