import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BatteryCharging, Check, Settings2, X, Info } from 'lucide-react';

export default function EvConfigBar({ settings, onSave }) {
  const { t } = useTranslation();
  const capacityId = useId();
  const targetSocId = useId();

  const [isEditing, setIsEditing] = useState(false);
  const [capacity, setCapacity] = useState('');
  const [targetSoc, setTargetSoc] = useState('90');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(null);

  const currentCapacity = settings?.evBatteryCapacityKwh ?? null;
  const currentTargetSoc = settings?.evDefaultTargetSoc ?? 90;

  const handleStartEdit = () => {
    setCapacity(currentCapacity != null ? String(currentCapacity) : '');
    setTargetSoc(String(currentTargetSoc));
    setError(null);
    setIsEditing(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const trimmedCap = capacity.trim();
    const parsedCap = trimmedCap === '' ? null : Number(trimmedCap);
    const parsedTarget = parseInt(targetSoc, 10);

    if (parsedCap !== null && (!Number.isFinite(parsedCap) || parsedCap <= 0)) {
      setError(t('Battery capacity must be a positive number.'));
      return;
    }
    if (!Number.isInteger(parsedTarget) || parsedTarget < 1 || parsedTarget > 100) {
      setError(t('Default target % must be between 1 and 100.'));
      return;
    }

    setIsSaving(true);
    try {
      const ok = await onSave({
        evBatteryCapacityKwh: parsedCap,
        evDefaultTargetSoc: parsedTarget,
      });
      if (ok) {
        setIsEditing(false);
      } else {
        setError(t('Failed to save vehicle settings.'));
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="glass-card p-4 sm:p-5 border border-brand-600/30 flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gold-400">
            <BatteryCharging className="w-4 h-4 shrink-0" />
            <span>{t('Vehicle Settings')}</span>
          </div>

          {!isEditing && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <span>
                <span className="text-slate-400">{t('Battery Capacity (kWh)')}:</span>{' '}
                <strong className="font-mono text-white">
                  {currentCapacity != null ? `${currentCapacity} kWh` : t('Not set')}
                </strong>
              </span>
              <span className="text-brand-600 hidden sm:inline">|</span>
              <span>
                <span className="text-slate-400">{t('Default Target %')}:</span>{' '}
                <strong className="font-mono text-white">{`${currentTargetSoc}%`}</strong>
              </span>
            </div>
          )}
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={handleStartEdit}
            className="btn-glass px-3 py-1.5 text-xs flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5 text-gold-400" />
            <span>{t('Configure')}</span>
          </button>
        )}
      </div>

      {!isEditing && currentCapacity == null && (
        <div className="flex items-start gap-2 text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 px-3 py-2 rounded-lg">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('Set your usable battery capacity (kWh) to unlock SoC-adjusted efficiency and charging loss metrics.')}</span>
        </div>
      )}

      {isEditing && (
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row sm:items-end gap-3 pt-1">
          <div className="flex-1 min-w-[160px]">
            <label htmlFor={capacityId} className="block text-[10px] font-bold text-slate-400 mb-1 uppercase tracking-wider">
              {t('Battery Capacity (kWh)')}
            </label>
            <input
              id={capacityId}
              name="evBatteryCapacityKwh"
              type="number"
              inputMode="decimal"
              step="any"
              min="0.1"
              value={capacity}
              onChange={(e) => {
                setCapacity(e.target.value);
                setError(null);
              }}
              placeholder="e.g. 64"
              className="w-full p-2 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white text-sm font-mono focus-visible:outline-2 focus-visible:outline-gold-500"
            />
          </div>

          <div className="w-full sm:w-44">
            <label htmlFor={targetSocId} className="block text-[10px] font-bold text-slate-400 mb-1 uppercase tracking-wider">
              {t('Default Target %')}
            </label>
            <input
              id={targetSocId}
              name="evDefaultTargetSoc"
              type="number"
              inputMode="numeric"
              min="1"
              max="100"
              step="1"
              required
              value={targetSoc}
              onChange={(e) => {
                setTargetSoc(e.target.value);
                setError(null);
              }}
              className="w-full p-2 bg-brand-900/50 border border-brand-600/50 rounded-lg text-white text-sm font-mono focus-visible:outline-2 focus-visible:outline-gold-500"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={isSaving}
              className="btn-gold px-4 py-2 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{t('Save')}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="btn-glass px-3 py-2 text-xs flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t('Cancel')}</span>
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}
