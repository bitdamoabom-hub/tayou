'use client';
import { DEFAULT_STOPS, MAX_STOPS, MIN_STOPS } from '@/lib/alert-logic.ts';
import { etaBand, recommendStops } from '@/lib/eta.ts';
import { Footprints, MapPin } from 'lucide-react';
import { rich, useT } from '@/lib/i18n/client.tsx';

// "언제 알려드릴까요?": N stops before (3~10), or "걸어서 N분" (time to walk to the stop); seat condition when the bus reports seats.
export type When = { threshold: number; leadMin: number | null; minSeats: number | null };
export const DEFAULT_WHEN: When = { threshold: DEFAULT_STOPS, leadMin: null, minSeats: null };

const SEATS = [null, 1, 5, 10] as const;

type Props = {
  value: When; onChange: (w: When) => void; seats: boolean;
  /** Seconds per stop for this route now (lib/eta.ts stopsPace) and the stop's saved walk time: turn "N정거장 전" into minutes. */
  pace: { pace: number; estimated: boolean }; walkMin: number | null;
};

export default function WhenField({ value, onChange, seats, pace, walkMin }: Props) {
  const t = useT();
  const set = (p: Partial<When>) => onChange({ ...value, ...p });
  const n = value.threshold;
  const rec = walkMin ? recommendStops(pace.pace, walkMin * 60) : null;
  const band = etaBand(n * pace.pace, null)!, lo = Math.floor(band.early / 60), hi = Math.max(lo + 1, Math.ceil(band.late / 60)); // as lib/eta.ts rangeText
  return (
    <>
      <div className="field">
        <label>{t('alerts.when.title')}</label>
        <div className="seg">
          <button aria-pressed={!value.leadMin} onClick={() => set({ leadMin: null })}><MapPin size={15} aria-hidden /> {t('alerts.when.byStops')}</button>
          <button aria-pressed={!!value.leadMin} onClick={() => set({ leadMin: value.leadMin ?? 5 })}><Footprints size={15} aria-hidden /> {t('alerts.when.byLeave')}</button>
        </div>
        {value.leadMin === null && (
          <div className="stepper" role="group" aria-label={t('alerts.when.stepper')}>
            <button className="tap" onClick={() => set({ threshold: Math.max(MIN_STOPS, value.threshold - 1) })} disabled={value.threshold <= MIN_STOPS} aria-label={t('alerts.when.less')}>−</button>
            <output aria-live="polite">{rich(t('alerts.when.stopsBold', { n: value.threshold }))}</output>
            <button className="tap" onClick={() => set({ threshold: Math.min(MAX_STOPS, value.threshold + 1) })} disabled={value.threshold >= MAX_STOPS} aria-label={t('alerts.when.more')}>+</button>
          </div>
        )}
        {value.leadMin === null && (
          <p className="when-hint">
            {t('alerts.when.hint', { n, m: Math.max(1, Math.round((n * pace.pace) / 60)), lo, hi })}
            {pace.estimated ? ` ${t('alerts.when.avg')}` : ''}
            {rec !== null && (
              <span className="rec">
                <span>{rich(t('alerts.when.rec', { w: walkMin!, r: rec }))}</span>
                {rec !== n && <button className="pill tap-pill on" onClick={() => set({ threshold: rec })}>{t('alerts.when.useRec')}</button>}
              </span>
            )}
          </p>
        )}
        {value.leadMin !== null && (
          <div className="times" style={{ marginTop: 8 }}>
            <span>{t('alerts.when.walkTo')}</span>
            <input type="number" inputMode="numeric" min={1} max={30} value={value.leadMin} aria-label={t('alerts.when.walkAria')} style={{ width: 72 }}
              onChange={e => set({ leadMin: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} />
            <span>{t('alerts.when.walkThen')}</span>
          </div>
        )}
        {value.leadMin !== null && <p className="when-hint">{t('alerts.when.leaveHint')}</p>}
      </div>
      {seats && (
        <div className="field">
          <label>{t('alerts.when.seatsLabel')}</label>
          <div className="seg">
            {SEATS.map(n => <button key={n ?? 0} aria-pressed={value.minSeats === n} onClick={() => set({ minSeats: n })}>{n ? t('alerts.when.seatsMin', { n }) : t('alerts.when.any')}</button>)}
          </div>
        </div>
      )}
    </>
  );
}
