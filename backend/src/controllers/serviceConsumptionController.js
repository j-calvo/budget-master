const prisma = require('../db');
const { execFile } = require('child_process');
const fs = require('fs');
const { normalizeCalendarDate, parseCnflInvoiceText } = require('../utils/cnflParser');

// GET /api/service-consumption
exports.getConsumptions = async (req, res) => {
  try {
    const familyId = req.user.familyId;
    const records = await prisma.serviceConsumption.findMany({
      where: { familyId },
      orderBy: { readingDate: 'desc' }
    });
    res.json(records);
  } catch (error) {
    console.error('getConsumptions error:', error);
    res.status(500).json({ error: 'Failed to fetch service consumption logs' });
  }
};

// POST /api/service-consumption
exports.createConsumption = async (req, res) => {
  try {
    const familyId = req.user.familyId;
    const {
      serviceType,
      provider,
      nise,
      meterNumber,
      invoiceNumber,
      billingPeriod,
      previousReadingDate,
      readingDate,
      dueDate,
      previousReading,
      currentReading,
      consumption,
      unit,
      amount,
      currency,
      energyCost,
      publicLighting,
      tax,
      otherCharges,
      isPaid
    } = req.body;

    const normalizedReadingDate = normalizeCalendarDate(readingDate);
    const normalizedDueDate = normalizeCalendarDate(dueDate);
    if (!billingPeriod || !normalizedReadingDate || !normalizedDueDate || consumption === undefined || !amount) {
      return res.status(400).json({ error: 'Missing required consumption log fields' });
    }

    const record = await prisma.serviceConsumption.create({
      data: {
        familyId,
        serviceType: serviceType || 'electricity',
        provider: provider || 'CNFL',
        nise: nise || null,
        meterNumber: meterNumber || null,
        invoiceNumber: invoiceNumber || null,
        billingPeriod,
        previousReadingDate: normalizeCalendarDate(previousReadingDate),
        readingDate: normalizedReadingDate,
        dueDate: normalizedDueDate,
        previousReading: previousReading !== undefined ? parseFloat(previousReading) : null,
        currentReading: currentReading !== undefined ? parseFloat(currentReading) : null,
        consumption: parseFloat(consumption),
        unit: unit || 'kWh',
        amount: parseFloat(amount),
        currency: currency || 'CRC',
        energyCost: energyCost !== undefined ? parseFloat(energyCost) : null,
        publicLighting: publicLighting !== undefined ? parseFloat(publicLighting) : null,
        tax: tax !== undefined ? parseFloat(tax) : null,
        otherCharges: otherCharges !== undefined ? parseFloat(otherCharges) : null,
        isPaid: !!isPaid
      }
    });

    res.status(201).json(record);
  } catch (error) {
    console.error('createConsumption error:', error);
    res.status(500).json({ error: 'Failed to save service consumption log' });
  }
};

// PUT /api/service-consumption/:id
exports.updateConsumption = async (req, res) => {
  try {
    const { id } = req.params;
    const familyId = req.user.familyId;

    const existing = await prisma.serviceConsumption.findFirst({
      where: { id, familyId }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Record not found or unauthorized' });
    }

    const {
      serviceType,
      provider,
      nise,
      meterNumber,
      invoiceNumber,
      billingPeriod,
      previousReadingDate,
      readingDate,
      dueDate,
      previousReading,
      currentReading,
      consumption,
      unit,
      amount,
      currency,
      energyCost,
      publicLighting,
      tax,
      otherCharges,
      isPaid
    } = req.body;

    const record = await prisma.serviceConsumption.update({
      where: { id },
      data: {
        serviceType: serviceType !== undefined ? serviceType : existing.serviceType,
        provider: provider !== undefined ? provider : existing.provider,
        nise: nise !== undefined ? nise : existing.nise,
        meterNumber: meterNumber !== undefined ? meterNumber : existing.meterNumber,
        invoiceNumber: invoiceNumber !== undefined ? invoiceNumber : existing.invoiceNumber,
        billingPeriod: billingPeriod !== undefined ? billingPeriod : existing.billingPeriod,
        previousReadingDate: previousReadingDate !== undefined ? normalizeCalendarDate(previousReadingDate) : existing.previousReadingDate,
        readingDate: readingDate !== undefined ? (normalizeCalendarDate(readingDate) || existing.readingDate) : existing.readingDate,
        dueDate: dueDate !== undefined ? (normalizeCalendarDate(dueDate) || existing.dueDate) : existing.dueDate,
        previousReading: previousReading !== undefined ? parseFloat(previousReading) : existing.previousReading,
        currentReading: currentReading !== undefined ? parseFloat(currentReading) : existing.currentReading,
        consumption: consumption !== undefined ? parseFloat(consumption) : existing.consumption,
        unit: unit !== undefined ? unit : existing.unit,
        amount: amount !== undefined ? parseFloat(amount) : existing.amount,
        currency: currency !== undefined ? currency : existing.currency,
        energyCost: energyCost !== undefined ? parseFloat(energyCost) : existing.energyCost,
        publicLighting: publicLighting !== undefined ? parseFloat(publicLighting) : existing.publicLighting,
        tax: tax !== undefined ? parseFloat(tax) : existing.tax,
        otherCharges: otherCharges !== undefined ? parseFloat(otherCharges) : existing.otherCharges,
        isPaid: isPaid !== undefined ? !!isPaid : existing.isPaid
      }
    });

    res.json(record);
  } catch (error) {
    console.error('updateConsumption error:', error);
    res.status(500).json({ error: 'Failed to update service consumption log' });
  }
};

// DELETE /api/service-consumption/:id
exports.deleteConsumption = async (req, res) => {
  try {
    const { id } = req.params;
    const familyId = req.user.familyId;

    const existing = await prisma.serviceConsumption.findFirst({
      where: { id, familyId }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Record not found or unauthorized' });
    }

    await prisma.serviceConsumption.delete({
      where: { id }
    });

    res.json({ success: true, message: 'Consumption log deleted successfully' });
  } catch (error) {
    console.error('deleteConsumption error:', error);
    res.status(500).json({ error: 'Failed to delete service consumption log' });
  }
};

// POST /api/service-consumption/parse
exports.parseInvoicePdf = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No PDF file uploaded' });
  }

  const pdfPath = req.file.path;

  // Ensure file is deleted after request resolves or errors
  const cleanup = () => {
    try {
      if (fs.existsSync(pdfPath)) {
        fs.unlinkSync(pdfPath);
      }
    } catch (err) {
      console.error('Error cleaning up temp upload:', err);
    }
  };

  try {
    // Run pdftotext -layout <path> - to get layout formatted text directly in stdout
    execFile('pdftotext', ['-layout', pdfPath, '-'], { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
      if (error) {
        console.error('pdftotext exec error:', error);
        cleanup();
        return res.status(500).json({ error: 'Failed to extract text from PDF. Make sure poppler-utils is installed.' });
      }

      try {
        const result = parseCnflInvoiceText(stdout);

        cleanup();
        res.json(result);
      } catch (err) {
        console.error('Error parsing extracted text:', err);
        cleanup();
        res.status(500).json({ error: 'Error parsing invoice details from text' });
      }
    });
  } catch (err) {
    console.error('execFile setup error:', err);
    cleanup();
    res.status(500).json({ error: 'Failed to initialize PDF extraction tool' });
  }
};
