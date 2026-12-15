import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Home, MapPin, X } from 'lucide-react';
import AmountInput from './AmountInput';
import { toCalendarDay } from '../lib/evUtils';

function getTodayCalendarDay() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function EvSessionForm({
  editingEvLog,
  defaultTargetSoc,
  latestOdometer,
  allEvLogs,
  onClose,
  onSubmit,
  titleId,
}) {
  const { t } = useTranslation();
  const idPrefix = useId();

  const [chargeType, setChargeType] = useState(
    editingEvLog ? (editingEvLog.chargeType === 'public' ? 'public' : 'home') : 'home'
  );
  const [date, setDate] = useState(
    editingEvLog?.date ? (toCalendarDay(editingEvLog.date) || getTodayCalendarDay()) : getTodayCalendarDay()
  );
  const [kwh, setKwh] = useState(
    editingEvLog?.kwh != null ? String(editingEvLog.kwh) : ''
  );
  const [odometer, setOdometer] = useState(
    editingEvLog?.odometer != null ? String(editingEvLog.odometer) : ''
  );
  const [startSoc, setStartSoc] = useState(
    editingEvLog?.startSoc != null ? String(editingEvLog.startSoc) : ''
  );
  const [endSoc, setEndSoc] = useState(
    editingEvLog
      ? (editingEvLog.endSoc != null ? String(editingEvLog.endSoc) : '')
      : String(defaultTargetSoc ?? 90)
  );
  const [directCost, setDirectCost] = useState(
    editingEvLog?.directCost != null ? String(editingEvLog.directCost) : ''
  );
  const [note, setNote] = useState(editingEvLog?.note || '');
  const [validationError, setValidationError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Closest earlier-dated session with an odometer reading (excluding the session being edited)
  const previousOdometerForDate = useMemo(() => {
    if (!date || !Array.isArray(allEvLogs)) return null;
    let best = null;
    for (const log of allEvLogs) {
      if (editingEvLog && log.id === editingEvLog.id) continue;
      if (log.odometer == null) continue;
      const logDay = toCalendarDay(log.date);
      if (!logDay || logDay > date) continue;
      if (
        !best ||
        logDay > best.day ||
        (logDay === best.day && Number(log.odometer) > best.odometer)
      ) {
        best = { day: logDay, odometer: Number(log.odometer) };
      }
    }
    return best ? best.odometer : null;
  }, [allEvLogs, date, editingEvLog]);

  const showOdometerWarning = useMemo(() => {
    if (odometer.trim() === '' || previousOdometerForDate == null) return false;
    const num = Number(odometer);
    return Number.isFinite(num) && num < previousOdometerForDate;
  }, [odometer, previousOdometerForDate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setValidationError(null);

    const parsedKwh = Number(kwh);
    if (!Number.isFinite(parsedKwh) || parsedKwh <= 0) {
      setValidationError(t('Energy charged must be greater than 0.'));
      return;
    }

    const parsedStart = startSoc.trim() === '' ? null : Number(startSoc);
    const parsedEnd = endSoc.trim() === '' ? null : Number(endSoc);
    if (parsedStart !== null && (parsedStart < 0 || parsedStart > 100)) {
      setValidationError(t('Start % must be between 0 and 100.'));
      return;
    }
    if (parsedEnd !== null && (parsedEnd < 0 || parsedEnd > 100)) {
      setValidationError(t('End % must be between 0 and 100.'));
      return;
    }
    if (parsedStart !== null && parsedEnd !== null && parsedEnd < parsedStart) {
      setValidationError(t('End % must be greater than or equal to Start %.'));
      return;
    }

    const payload = {
      date,
      chargeType,
      kwh: parsedKwh,
      odometer: odometer.trim() === '' ? null : Number(odometer),
      startSoc: parsedStart,
      endSoc: parsedEnd,
      directCost: chargeType === 'public' && directCost.trim() !== '' ? Number(directCost) : null,
      note: note.trim() || null,
    };

    setIsSubmitting(true);
    try {
      await onSubmit(payload);
    } catch (err) {
      setValidationError(err?.response?.data?.error || t('Failed to save EV charging log.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const dateId = `${idPrefix}-date`;
  const kwhId = `${idPrefix}-kwh`;
  const odometerId = `${idPrefix}-odometer`;
  const odometerWarnId = `${idPrefix}-odometer-warn`;
  const startSocId = `${idPrefix}-start-soc`;
  const endSocId = `${idPrefix}-end-soc`;
  const directCostId = `${idPrefix}-direct-cost`;
  const noteId = `${idPrefix}-note`;
  const errorId = `${idPrefix}-error`;

  return (
    <div className="glass-card p-6 sm:p-8 w-full max-w-md shadow-2xl border border-white/10 relative max-h-[90dvh] overflow-y-auto custom-scrollbar">
      <div className="absolute top-0 right-0 w-32 h-32 bg-gold-500/10 rounded-full blur-2xl -z-10 mix-blend-screen" />

      <div className="flex justify-between items-center mb-6">
        <h1 id={titleId} className="text-2xl font-serif text-white tracking-wide relative">
          {editingEvLog ? t('Edit EV Session') : t('Add EV Session')}
          <span className="absolute -bottom-2 left-0 w-12 h-[2px] bg-gold-500/50" />
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('Close')}
          className="text-slate-400 hover:text-white transition-colors p-1 rounded-full hover:bg-white/5 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} aria-labelledby={titleId} className="space-y-4">
        {/* Charge Type Segmented Radio Group */}
        <fieldset className="border-0 p-0 m-0">
          <legend className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
            {t('Charge Source')}
          </legend>
          <div className="grid grid-cols-2 gap-2 p-1 bg-brand-900/60 border border-brand-600/40 rounded-xl">
            <label
              className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                chargeType === 'home'
                  ? 'bg-gold-500 text-brand-900 shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <input
                type="radio"
                name="chargeType"
                value="home"
                checked={chargeType === 'home'}
                onChange={() => setChargeType('home')}
                className="sr-only"
              />
              <Home className="w-3.5 h-3.5" />
              <span>{t('Home')}</span>
            </label>
            <label
              className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                chargeType === 'public'
                  ? 'bg-sky-500 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <input
                type="radio"
                name="chargeType"
                value="public"
                checked={chargeType === 'public'}
                onChange={() => setChargeType('public')}
                className="sr-only"
              />
              <MapPin className="w-3.5 h-3.5" />
              <span>{t('Public')}</span>
            </label>
          </div>
          {chargeType === 'public' && (
            <p className="text-[11px] text-sky-400/90 mt-1.5">
              {t('Excluded from home CNFL bill calculations; included in vehicle efficiency.')}
            </p>
          )}
        </fieldset>

        {/* Date & Energy Charged */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor={dateId} className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
              {t('Session Date')}
            </label>
            <input
              id={dateId}
              name="date"
              required
              autoFocus
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full p-2.5 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white transition-all text-sm focus-visible:outline-2 focus-visible:outline-gold-500"
            />
          </div>

          <div>
            <label htmlFor={kwhId} className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
              {t('Energy Charged (kWh)')}
            </label>
            <input
              id={kwhId}
              name="kwh"
              required
              type="number"
              inputMode="decimal"
              step="any"
              min="0.01"
              value={kwh}
              onChange={(e) => {
                setKwh(e.target.value);
                setValidationError(null);
              }}
              className="w-full p-2.5 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white transition-all text-sm font-mono focus-visible:outline-2 focus-visible:outline-gold-500"
              placeholder="0.00"
            />
          </div>
        </div>

        {/* Odometer */}
        <div>
          <label htmlFor={odometerId} className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
            {t('Odometer (km)')} <span className="text-slate-500 font-normal">({t('Optional')})</span>
          </label>
          <input
            id={odometerId}
            name="odometer"
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            value={odometer}
            onChange={(e) => setOdometer(e.target.value)}
            aria-describedby={showOdometerWarning ? odometerWarnId : undefined}
            className="w-full p-2.5 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white transition-all text-sm font-mono focus-visible:outline-2 focus-visible:outline-gold-500"
            placeholder={
              latestOdometer != null
                ? `${t('Last')}: ${latestOdometer.toLocaleString()} km`
                : '18420'
            }
          />
          {showOdometerWarning && (
            <p id={odometerWarnId} className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {`${t('Lower than previous odometer reading')} (${previousOdometerForDate.toLocaleString()} km).`}
              </span>
            </p>
          )}
        </div>

        {/* Start % & End % */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={startSocId} className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
              {t('Start %')} <span className="text-slate-500 font-normal">({t('Optional')})</span>
            </label>
            <div className="relative">
              <input
                id={startSocId}
                name="startSoc"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                max="100"
                value={startSoc}
                onChange={(e) => {
                  setStartSoc(e.target.value);
                  setValidationError(null);
                }}
                aria-invalid={Boolean(validationError)}
                className="w-full p-2.5 pr-7 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white transition-all text-sm font-mono focus-visible:outline-2 focus-visible:outline-gold-500"
                placeholder="35"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">%</span>
            </div>
          </div>

          <div>
            <label htmlFor={endSocId} className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
              {t('End %')} <span className="text-slate-500 font-normal">({t('Optional')})</span>
            </label>
            <div className="relative">
              <input
                id={endSocId}
                name="endSoc"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                max="100"
                value={endSoc}
                onChange={(e) => {
                  setEndSoc(e.target.value);
                  setValidationError(null);
                }}
                aria-invalid={Boolean(validationError)}
                className="w-full p-2.5 pr-7 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white transition-all text-sm font-mono focus-visible:outline-2 focus-visible:outline-gold-500"
                placeholder={String(defaultTargetSoc ?? 90)}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">%</span>
            </div>
          </div>
        </div>

        {/* Direct Cost (Public only, CRC) */}
        {chargeType === 'public' && (
          <div>
            <label htmlFor={directCostId} className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
              {`${t('Direct Cost')} (CRC)`} <span className="text-slate-500 font-normal">{`(${t('Optional')})`}</span>
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-serif">¢</span>
              <AmountInput
                id={directCostId}
                name="directCost"
                value={directCost}
                onChange={(e) => setDirectCost(e.target.value)}
                className="w-full pl-7 pr-3 py-2.5 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white transition-all text-sm font-serif focus-visible:outline-2 focus-visible:outline-gold-500"
                placeholder="0.00"
              />
            </div>
          </div>
        )}

        {/* Note */}
        <div>
          <label htmlFor={noteId} className="block text-[10px] font-bold text-slate-400 mb-1.5 uppercase tracking-wider">
            {t('Note (optional)')}
          </label>
          <input
            id={noteId}
            name="note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full p-2.5 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white transition-all text-sm font-serif focus-visible:outline-2 focus-visible:outline-gold-500"
            placeholder={t('e.g. trip to beach')}
          />
        </div>

        {validationError && (
          <p id={errorId} role="alert" className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-lg">
            {validationError}
          </p>
        )}

        {/* Action Buttons */}
        <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-brand-600/30">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            {t('Cancel')}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-gold px-6 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {t('Save Log')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function EvSessionModal({
  isOpen,
  editingEvLog,
  defaultTargetSoc,
  latestOdometer,
  allEvLogs,
  onClose,
  onSubmit,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="bg-transparent p-4 m-auto max-w-md w-full backdrop:bg-brand-900/80 backdrop:backdrop-blur-md"
    >
      {isOpen && (
        <EvSessionForm
          key={editingEvLog?.id || 'new'}
          editingEvLog={editingEvLog}
          defaultTargetSoc={defaultTargetSoc}
          latestOdometer={latestOdometer}
          allEvLogs={allEvLogs}
          onClose={onClose}
          onSubmit={onSubmit}
          titleId={titleId}
        />
      )}
    </dialog>
  );
}
