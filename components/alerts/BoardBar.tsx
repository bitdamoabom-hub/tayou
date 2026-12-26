'use client';
// Top of the 알림 tab: this phone's push state (a warning when alerts can't ring here) and 휴가 모드 (recurring alerts rest through the chosen date).
import { useState } from 'react';
import Link from 'next/link';
import { BellOff, Smartphone, TreePalm } from 'lucide-react';
import { usePush } from '../usePush.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

/** until: the vacation's last day, null = none. today: "2026-12-30". */
export default function BoardBar({ until, today, onVacation, onMessage }: { until: string | null; today: string; onVacation: (d: string | null) => void; onMessage: (m: string) => void }) {
  const t = useT();
  const { state, enable } = usePush({ onMessage });
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const why = state === 'denied' ? 'alerts.push.denied' : state === 'ios-home' ? 'alerts.push.ios' : 'alerts.push.unsupported';
  return (
    <>
      <div className="al-bar">
        <h1>{t('tab.alerts')}</h1>
        {state !== 'loading' && <Link className="al-tool" href="/me" aria-label={t(state === 'on' ? 'alerts.push.on' : 'alerts.board.pushOff')}><Smartphone size={21} strokeWidth={1.8} aria-hidden /><i className={state === 'on' ? 'ok' : 'bad'} /></Link>}
        <button type="button" className={`al-tool${until ? ' lit' : ''}`} aria-expanded={open} aria-label={t('alerts.vac.title')} onClick={() => setOpen(o => !o)}><TreePalm size={21} strokeWidth={1.8} aria-hidden /></button>
      </div>
      {state === 'off' && <p className="al-note warn"><BellOff size={19} aria-hidden /><span>{t('alerts.board.pushOff')}</span><button type="button" onClick={enable}>{t('alerts.board.pushGo')}</button></p>}
      {(state === 'denied' || state === 'ios-home' || state === 'unsupported') && <Link className="al-note warn" href="/me"><BellOff size={19} aria-hidden /><span>{t(why)}</span></Link>}
      {open && (
        <div className="al-note">
          <span>{t('alerts.vac.title')}
            <span className="al-vac"><input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} aria-label={t('alerts.vac.lastDay')} />{t('alerts.vac.untilWord')}
              <button type="button" disabled={!date} onClick={() => { onVacation(date); setOpen(false); }}>{t('alerts.vac.go')}</button></span></span>
        </div>
      )}
      {until && <p className="al-note"><TreePalm size={19} aria-hidden /><span>{rich(t('alerts.vac.until', { m: Number(until.slice(5, 7)), d: Number(until.slice(8)) }))}</span><button type="button" onClick={() => onVacation(null)}>{t('alerts.turnOn')}</button></p>}
    </>
  );
}
