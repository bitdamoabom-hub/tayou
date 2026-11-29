'use client';
// 하차 알림: "탔어요" on a train → pick where to get off and when to be told. Plan: docs/superpowers/plans/2026-11-17-subway-ride-alert.md
import { useEffect, useState } from 'react';
import { kindText, type SubwayDirection, type SubwayLine, type SubwayTrain } from '@/lib/subway.ts';
import { isExpressKind } from '@/lib/subway-express.ts';
import { markTransfer, myRoutines } from '@/lib/routine.ts';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';
import { track } from '@/lib/track.ts';
import { needPass } from '@/lib/pass.ts';
import { PassCard } from './PassGate.tsx';
import { nearestAhead, rideDests } from '@/lib/routine-transfer.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName, stationName } from '@/lib/station-names.ts';
import { TRIP_KEY, takeStashed } from '@/lib/trip-guide.ts';

export type Ride = { lineId: string; updn: string; trainNo: string; destName: string; before: 0 | 1 | 2 };
export const BEFORE_KEY = { 2: 'bus.before2', 1: 'bus.before1', 0: 'bus.before0' } as const;

type Props = { name: string; line: SubwayLine; dir: SubwayDirection; train: SubwayTrain; from?: string; onClose: () => void; onSaved: (r: Ride) => void };

export default function RideSheet({ name, line, dir, train, from, onClose, onSaved }: Props) {
  const t = useT();
  const lang = useLang();
  const express = isExpressKind(train.kind);
  const [stops, setStops] = useState<string[] | null | undefined>(undefined);
  const [dest, setDest] = useState('');
  const [before, setBefore] = useState<0 | 1 | 2>(1);
  const [passFor, setPassFor] = useState<Ride | null>(null); // saved; today's pass card shows before closing
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams({ line: line.id, updn: dir.updn, board: name, term: train.dest, express: express ? '1' : '0', special: train.kind === '특급' ? '1' : '0' });
    // A train that already left (from = where it is now): only the stations still ahead of it.
    const ahead = (xs: string[]) => (from && xs.includes(from) ? xs.slice(xs.indexOf(from) + 1) : xs);
    fetch(`/api/subway/ride-stops?${q}`).then(r => r.json()).then(d => setStops(d.stops ? ahead(d.stops) : null), () => setStops(null));
  }, [line.id, dir.updn, name, train.dest, express, train.kind, from]);
  const [mine, setMine] = useState<string[]>([]); // where my routines get off this line and direction, picked for me
  useEffect(() => {
    myRoutines().then(rs => setMine(rideDests(rs, { kind: 'subway', lineId: line.id, updn: dir.updn }).map(d => d.name)));
  }, [line.id, dir.updn]);
  useEffect(() => { const n = nearestAhead(stops ?? [], mine); if (n) setDest(d => d || n); }, [stops, mine]);

  async function save() {
    if (!dest) return setError(t('bus.sride.pickDest'));
    setBusy(true); setError(null);
    // a 길찾기 way's next ride, stashed by 탔어요 for this train (the server keeps it for subscribers getting off where the way changes)
    const transfer = takeStashed(sessionStorage.getItem(TRIP_KEY), { lineId: line.id, updn: dir.updn, board: name }) ?? undefined;
    const r = await fetch('/api/subway/rides', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lineId: line.id, updn: dir.updn, trainNo: train.no, board: name, dest, term: train.dest, express, special: train.kind === '특급', before, transfer }),
    }).catch(() => null);
    if (r?.ok) sessionStorage.removeItem(TRIP_KEY);
    setBusy(false);
    const d = await r?.json().catch(() => null);
    if (r?.ok) track('ride_start', { mode: 'subway', transfer: !!d?.transferOff });
    if (r?.ok && d?.transferOff) markTransfer(d.transferOff); // home shows the next ride (lib/routine.ts)
    if (r?.ok) { const ride = { lineId: line.id, updn: dir.updn, trainNo: train.no, destName: dest, before }; return (await needPass()) ? setPassFor(ride) : onSaved(ride); }
    setError(d?.error ?? t('bus.ride.saveFail'));
  }

  if (passFor) return (
    <Sheet label={t('alerts.pass.label')} onClose={() => onSaved(passFor)}>
      <PassCard after onPassed={() => onSaved(passFor)} onClose={() => onSaved(passFor)} />
    </Sheet>
  );
  return (
    <Sheet label={t('bus.sride.label')} full onClose={onClose}>
      <h2>{t('bus.sride.title')}</h2>
      <div className="muted">{lineName(line.name, lang)} {t('bus.sride.bound', { dest: stationName(train.dest, lang) })}{express ? ` ${kindText(train.kind, t)}` : ''} · {t('bus.sride.train', { no: train.no })}</div>
      <div className="field rt-form">
        <label htmlFor="ride-dest">{t('bus.ride.where')}</label>
        {stops === undefined ? <div className="skeleton pick-skel" />
          : !stops?.length ? <p className="muted">{t('bus.sride.noStops')}</p>
          : (
            <select id="ride-dest" value={dest} onChange={e => setDest(e.target.value)}>
              <option value="" disabled>{t('bus.sride.pick')}</option>
              {stops.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
      </div>
      <div className="field">
        <label>{t('bus.ride.when')}</label>
        <div className="seg">
          {([2, 1, 0] as const).map(b => <button key={b} aria-pressed={before === b} onClick={() => setBefore(b)}>{t(BEFORE_KEY[b])}</button>)}
        </div>
        <p className="when-hint">{t(before === 0 ? 'bus.sride.hint0' : 'bus.sride.hint')}</p>
      </div>
      <p className="muted">{t('bus.sride.note')}</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>{t('bus.cancel')}</button>
        <button className="btn" onClick={save} disabled={busy || !stops?.length} style={{ flex: 2 }}>{t(busy ? 'bus.ride.saving' : 'bus.ride.turnOn')}</button>
      </div>
    </Sheet>
  );
}
