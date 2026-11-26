'use client';
// 휴가 모드 at the bottom of the 알림 tab: recurring alerts stay quiet through the chosen date (one-off alerts still go out).
import { useState } from 'react';
import { ChevronRight, TreePalm } from 'lucide-react';
import { kstNow } from '@/lib/alert-logic.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

export default function VacationCard({ until, onChange }: { until: string | null; onChange: (d: string | null) => void }) {
  const t = useT();
  const today = kstNow(new Date()).date;
  const [date, setDate] = useState(today);
  const [open, setOpen] = useState(false);
  if (until && until >= today) return (
    <div className="al-foot">
      <span className="al-fic vac"><TreePalm size={15} aria-hidden /></span>
      <span className="grow">{rich(t('alerts.vac.until', { m: Number(until.slice(5, 7)), d: Number(until.slice(8)) }))}</span>
      <button className="link-btn al-link" onClick={() => onChange(null)}>{t('alerts.turnOn')}</button>
    </div>
  );
  return (
    <>
      <button className="al-foot" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="al-fic vac"><TreePalm size={15} aria-hidden /></span> {t('alerts.vac.title')}<ChevronRight className={`al-chev${open ? ' open' : ''}`} size={16} aria-hidden />
      </button>
      {open && (
        <div className="al-vac">
          <input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} aria-label={t('alerts.vac.lastDay')} />
          <span>{t('alerts.vac.untilWord')}</span>
          <button className="btn" onClick={() => onChange(date)} disabled={!date}>{t('alerts.vac.go')}</button>
        </div>
      )}
    </>
  );
}
