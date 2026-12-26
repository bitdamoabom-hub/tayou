'use client';
// 하차 알림: "탔어요" on a train → pick where to get off and when to be told. Plan: docs/superpowers/plans/2026-11-17-subway-ride-alert.md
import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { kindText, type SubwayDirection, type SubwayLine, type SubwayTrain } from '@/lib/subway.ts';
import { isExpressKind } from '@/lib/subway-express.ts';
import { recordBoard } from '@/lib/leave-time.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { markTransfer, myRoutines } from '@/lib/routine.ts';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';
import { track } from '@/lib/track.ts';
import { needPass } from '@/lib/pass.ts';
import { PassCard } from './PassGate.tsx';
import { nearestAhead, rideDests } from '@/lib/routine-transfer.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName, stationName } from '@/lib/station-names.ts';
import { signKo } from '@/lib/sign-name.ts';
import { TRIP_KEY, takeStashed } from '@/lib/trip-guide.ts';
import { readRideBefore, saveRideBefore } from '@/lib/prefs.ts';
import type { Before } from '@/lib/subway-ride.ts';
import { keepRide } from '@/lib/subway-ride-page.ts';

export type Ride = { lineId: string; updn: string; trainNo: string; destName: string; before: Before };
export const BEFORE_KEY = { 2: 'bus.before2', 1: 'bus.before1', 0: 'bus.before0' } as const;
/** The same choice for a train: stations, not bus stops (ja 停留所 is a bus stop only). */
export const SUB_BEFORE_KEY = { 3: 'bus.sbefore3', 2: 'bus.sbefore2', 1: 'bus.sbefore1', 0: 'bus.sbefore0' } as const;

/** pre: where to get off, picked for me (길찾기 knows it) when the train stops there. */
type Props = { name: string; line: SubwayLine; dir: SubwayDirection; train: SubwayTrain; from?: string; pre?: string; onClose: () => void; onSaved: (r: Ride) => void };

export default function RideSheet({ name, line, dir, train, from, pre, onClose, onSaved }: Props) {
  const t = useT();
  const lang = useLang();
  const express = isExpressKind(train.kind);
  const [stops, setStops] = useState<string[] | null | undefined>(undefined);
  const [dest, setDest] = useState('');
  const [picked, setPicked] = useState<Before>(readRideBefore);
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
  useEffect(() => { const n = (pre && stops?.includes(pre) ? pre : null) ?? nearestAhead(stops ?? [], mine); if (n) setDest(d => d || n); }, [stops, mine, pre]);

  const at = stops?.indexOf(dest) ?? -1;
  // told after boarding: a ride of 2 stops has 당역 and 1정거장 전 (the server does the same)
  const before = (at < 0 ? picked : Math.min(picked, at)) as Before;

  async function save() {
    if (!dest) return setError(t('bus.sride.pickDest'));
    setBusy(true); setError(null);
    // a 길찾기 way's next ride, stashed by 탔어요 for this train (the server keeps it for subscribers getting off where the way changes)
    let stashed: string | null = null;
    try { stashed = sessionStorage.getItem(TRIP_KEY); } catch { /* private mode */ }
    const transfer = takeStashed(stashed, { lineId: line.id, updn: dir.updn, board: name }) ?? undefined;
    const r = await fetch('/api/subway/rides', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lineId: line.id, updn: dir.updn, trainNo: train.no, board: name, dest, term: train.dest, express, special: train.kind === '특급', before, transfer }),
    }).catch(() => null);
    if (r?.ok) { try { sessionStorage.removeItem(TRIP_KEY); } catch { /* private mode */ } }
    setBusy(false);
    const d = await r?.json().catch(() => null);
    if (r?.ok && !from) recordBoard({ name, lineId: line.id, updn: dir.updn, heading: dir.heading }, kstNow(new Date())); // home offers an alert for a usual train
    if (r?.ok) track('ride_start', { mode: 'subway', transfer: !!d?.transferOff });
    if (r?.ok && d?.transferOff) markTransfer(d.transferOff); // home shows the next ride (lib/routine.ts)
    if (r?.ok) { const ride = { lineId: line.id, updn: dir.updn, trainNo: train.no, destName: dest, before: d?.before ?? before }; keepRide({ ...ride, at: Date.now(), term: train.dest }); return (await needPass()) ? setPassFor(ride) : onSaved(ride); }
    setError(d?.error ?? t('bus.ride.saveFail'));
  }

  if (passFor) return (
    <Sheet label={t('alerts.pass.label')} fit onClose={() => onSaved(passFor)}>
      <PassCard after onPassed={() => onSaved(passFor)} onClose={() => onSaved(passFor)} />
    </Sheet>
  );
  return (
    <Sheet label={t('bus.sride.label')} full onClose={onClose}>
      <h2>{t('bus.sride.title')}</h2>
      <div className="muted">{lineName(line.name, lang)} {t('bus.sride.bound', { dest: stationName(train.dest, lang) })}{express ? ` ${kindText(train.kind, t)}` : ''} · {t('bus.sride.train', { no: train.no })}</div>
      <div className="field rt-form">
        <label id="ride-dest">{t('bus.ride.where')}</label>
        {stops === undefined ? <div className="skeleton pick-skel" />
          : !stops?.length ? <p className="muted">{t('bus.sride.noStops')}</p>
          : ( // the stations ahead as a line, like the bus sheet: names in the screen's language (was a <select> of Korean names)
            <ol className="br-line" aria-labelledby="ride-dest">
              <li className="br-row board"><span className="br-dot" /><span className="br-name">{t('bus.ride.board', { name: stationName(from ?? name, lang) })}</span></li>
              {stops.map((s, i) => {
                const ko = signKo('subway', s, stationName(s, lang)); // the sign's Hangul under a translation
                return (
                  <li key={s} className={`br-row${i === at ? ' on' : at > i ? ' past' : ''}`}>
                    <button aria-pressed={i === at} onClick={() => { setDest(s); setError(null); }}>
                      <span className="br-dot" />
                      <span className="br-name">{stationName(s, lang)}{mine.includes(s) && <span className="br-mark">{t('bus.ride.routine')}</span>}
                        {at >= 0 && before > 0 && i === at - before && <span className="br-mark bell"><Bell size={13} aria-label={t('bus.ride.alertHere')} /></span>}
                        {ko && <span className="br-ko" lang="ko">{ko}</span>}</span>
                      <span className="br-n">{t('bus.sride.nStops', { n: i + 1 })}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
      </div>
      <p className="muted">{t('bus.sride.note')}</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      <div className="sheet-actions br-foot">
        <b>{t('bus.ride.when')}</b>
        <div className="seg pick" role="group" aria-label={t('bus.ride.when')}>
          {([0, 1, 2, 3] as const).map(b => (
            <button key={b} aria-pressed={before === b} disabled={at >= 0 && b > at} onClick={() => { setPicked(b); saveRideBefore(b); }}>{t(SUB_BEFORE_KEY[b])}</button>
          ))}
        </div>
        <p className="br-recap" role="status">
          {at < 0 ? t('bus.sride.pickDest')
            : before === 0 ? rich(t('bus.sride.hint0', { dest: stationName(dest, lang) }))
            : rich(t('bus.sride.hint', { at: stationName(stops![at - before], lang) }))}
        </p>
        {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
        <div className="br-btns">
          <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>{t('bus.cancel')}</button>
          <button className="btn" onClick={save} disabled={busy || !stops?.length} style={{ flex: 2 }}>{t(busy ? 'bus.ride.saving' : 'bus.ride.turnOn')}</button>
        </div>
      </div>
    </Sheet>
  );
}
