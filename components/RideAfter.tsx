'use client';
// 탑승 화면 after getting off: the bus I take → its exits, else the exits by what is outside. Data: /api/subway/exits (lib/subway-exit-info.ts).
import { useEffect, useState, type CSSProperties } from 'react';
import { LineDot } from './RideBits.tsx';
import StationFacts from './StationFacts.tsx';
import type { Fast } from './useFastExits.ts';
import { mySide, type ExitInfo } from '@/lib/subway-exit-info.ts';
import { buzz } from '@/lib/haptics.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName, stationName, stationShort } from '@/lib/station-names.ts';
import { bareName, type RideKept } from '@/lib/subway-ride-page.ts';
import { toneVars } from '@/lib/subway-sign.ts';
import { LINES } from '@/lib/subway.ts';

const SHOWN = 20; // buses before "모두 보기": 강남 has 181

const num = (no: string) => Number(no.split('-')[0]);

export default function RideAfter({ ride, fast, onClose }: { ride: RideKept; fast: Fast; onClose: () => void }) {
  const tr = useT(), lang = useLang();
  const line = LINES[ride.lineId], station = ride.destName;
  const [info, setInfo] = useState<ExitInfo | null>(null);
  const [bus, setBus] = useState<string | null>(null);
  const [all, setAll] = useState(false), [far, setFar] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = (again: number) => fetch(`/api/subway/exits?name=${encodeURIComponent(station)}`).then(r => (r.ok ? r.json() : Promise.reject())) // no signal between stations: try again
      .then(j => { if (alive) setInfo(j); }, () => { if (alive && again) setTimeout(() => load(again - 1), 3000); else if (alive) setInfo({ exits: [], buses: [] }); });
    load(5);
    return () => { alive = false; };
  }, [station]);

  const side = info && mySide(info, ride.lineId), mine = new Set(side?.near.map(e => e.no));
  const onMine = info?.buses.filter(b => b.exits.some(x => mine.has(x))) ?? [], buses = far || !onMine.length ? info?.buses ?? [] : onMine;
  const on = info?.buses.find(b => b.no === bus);
  const exits = [...(side?.near ?? []), ...(far ? side!.far : [])].filter(e => e.at.length);
  const farLines = new Set(side?.far.flatMap(e => e.lines)), [a, z] = [side?.far[0], side?.far.at(-1)];
  const inRow = !!a && !!z && farLines.size === 1 && !side!.near.some(e => num(e.no) > num(a.no) && num(e.no) < num(z.no)); // "3~12번" only when none of mine is among them
  return (
    <div className="page sw rd">
      <header className="rd-head" style={toneVars(line.color) as CSSProperties}>
        <div className="rd-bar"><LineDot id={ride.lineId} /><small>{ride.term && tr('subway.rp.bound', { dest: bareName(stationShort(ride.term, lang)) })} {ride.trainNo}</small><button type="button" onClick={onClose}>{tr('subway.rp.close')}</button></div>
        <h1>{tr('subway.rp.arrived', { name: stationName(station, lang) })}</h1>
      </header>
      {!info ? <div className="skeleton sw-skel" /> : (
        <>
          {buses.length > 0 && (
            <section className="rd-ask">
              <h2>{tr('subway.rp.whichBus')}</h2>
              <p className="rd-ans" role="status">{on ? <><b className={`rd-bn ${on.tone}`}>{on.no}</b><span>{on.exits.map(x => <b key={x} className="rd-ex">{x}</b>)}</span>{tr('subway.rp.exit')}</> : <small>{tr('subway.rp.tapBus')}</small>}</p>
              <div className="rd-buses">{(all ? buses : buses.slice(0, SHOWN)).map(b => <button type="button" key={b.no} className={`${b.tone}${b.no.length > 6 ? ' long' : ''}`} aria-pressed={b.no === bus} onClick={() => { setBus(b.no); buzz(); }}>{b.no.replace('(', '\u200b(')}</button>)}</div>
              {!all && buses.length > SHOWN && <button type="button" className="rd-link" onClick={() => setAll(true)}>{tr('subway.rp.allBuses', { n: buses.length })}</button>}
            </section>
          )}
          {exits.length > 0 && (
            <>
              <h2>{tr('subway.rp.walk')}</h2>
              <ul className="rd-walk">{exits.map(e => <li key={e.no}><b className="rd-ex">{e.no}</b><span>{e.at.join(', ')}</span></li>)}</ul>
              {side!.far.length > 0 && <button type="button" className="rd-link" aria-expanded={far} onClick={() => { setFar(!far); buzz(); }}>
                {far ? tr('subway.rp.nearOnly') : inRow ? tr('subway.rp.farLine', { line: lineName(LINES[[...farLines][0]].name, lang), a: a!.no, b: z!.no }) : tr('subway.rp.far', { n: side!.far.length })}</button>}
            </>
          )}
          {!buses.length && !exits.length && <p className="rd-none">{tr('subway.rp.noExits')}</p>}
        </>
      )}
      <h2>{tr('subway.rp.inside', { name: stationShort(station, lang) })}</h2>
      <div className="sw-rows"><StationFacts fast={fast} station={station} line={line.name} /></div>
      {!!(info?.buses.length || info?.exits.length) && <p className="toilets-src rd-src">{tr('subway.rp.exitSrc')}</p>}
    </div>
  );
}
