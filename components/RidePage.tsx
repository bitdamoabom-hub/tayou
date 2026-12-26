'use client';
// 탑승 화면: what a rider needs after 탔어요, in place of the station screen. Moving: the line's panel with my train on it, the door to stand at, the car
// strip. A minute before: the station's sign and the door number, big. Got off: RideAfter.tsx. Rules: lib/subway-ride-page.ts.
// Design: docs/design/ride-samples-2026-12-26 (1 while riding, 2 after getting off). CSS: .rd-* in app/globals.css
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Bell, MessageSquareText, Phone } from 'lucide-react';
import { useLineView, type LineView } from './useLineView.ts';
import { useFastExits } from './useFastExits.ts';
import { useAccessible } from './useAccessible.ts';
import { SUB_BEFORE_KEY } from './RideSheet.tsx';
import { Glyph } from './PlatformView.tsx';
import StationFacts from './StationFacts.tsx';
import ComplaintSheet from './ComplaintSheet.tsx';
import RideAfter from './RideAfter.tsx';
import { LineDot, TrainSide } from './RideBits.tsx';
import { FACILITIES, FACILITY_KEY } from '@/lib/fast-info.ts';
import { buzz } from '@/lib/haptics.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import type { Lang, Tr } from '@/lib/i18n/index.ts';
import { kindIcon } from '@/lib/platform-view.ts';
import { lineName, stationName, stationShort } from '@/lib/station-names.ts';
import { complaintDesk, telHref } from '@/lib/subway-complaint.ts';
import { alive, bareName, carsOf, doorWords, leftMin, nearestDoor, rideGoals, ridePhase, type Goal, type RideKept } from '@/lib/subway-ride-page.ts';
import { nameLines, toneVars } from '@/lib/subway-sign.ts';
import { LINES } from '@/lib/subway.ts';

const IC = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const;
const X0 = 20, GAP = 20, ME = 84; // % of the panel's width: my train, one station on, my station while it is far

const doorNo = (d: { car: number; door: number }) => `${d.car}-${d.door}`;
const goalName = (g: Goal, tr: Tr, lang: Lang) => (g.facility ? tr(FACILITY_KEY[g.facility]) : g.toward?.length ? `${lineName(g.line!, lang)} ${g.toward.map(n => stationShort(n, lang)).join('·')}` : tr('subway.rp.xfer', { line: lineName(g.line!, lang) }));
const lines = (n: string, lang: Lang, max: number) => (lang === 'ko' ? nameLines(bareName(n), max) : [stationShort(n, lang)]).map((x, i) => <Fragment key={i}>{i > 0 && <br />}{x}</Fragment>);

/** My train stands still at the left and the stations come to it; my station waits at the right edge until it is near. */
function Track({ view, p, open }: { view: LineView | null; p: number | null; open: boolean }) {
  const lang = useLang();
  if (!view) return <div className="rd-trk" aria-hidden="true"><i className="rd-lane" /></div>;
  const from = p === null ? view.mine : Math.max(0, Math.floor(p) - 1), here = p ?? view.mine - 4;
  return (
    <div className="rd-trk" aria-hidden="true">
      <i className="rd-lane" />
      {view.rows.slice(from, Math.min(view.mine, from + 7)).map((n, k) => {
        const x = X0 + (from + k - here) * GAP;
        return <span key={from + k} className="rd-st" style={{ left: `${x}%`, opacity: x < 8 || x > ME - 22 ? 0 : 1 }}><i /><b>{lines(n, lang, 5)}</b></span>;
      })}
      <span className={`rd-st me${view.mine - here > 2.8 ? ' skip' : ''}`} style={{ left: `${Math.min(ME, X0 + (view.mine - here) * GAP)}%` }}><b>{lines(view.rows[view.mine], lang, 5)}</b></span>
      {p !== null && (
        <span className={`rd-train${open ? ' open' : ''}`} style={{ left: `${X0}%` }}>
          <TrainSide />
        </span>
      )}
    </div>
  );
}

/** onSave keeps the ride (this phone); onStop turns the 하차 알림 off too; onEnd: got off and done; onStation: the station screen, the ride goes on. */
export default function RidePage({ ride, notices, onSave, onStop, onEnd, onStation }: {
  ride: RideKept; notices?: ReactNode; onSave: (r: RideKept) => void; onStop: () => void; onEnd: () => void; onStation: () => void;
}) {
  const tr = useT(), lang = useLang();
  const line = LINES[ride.lineId], station = ride.destName;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()); }, 1000); return () => clearInterval(t); }, []);
  const { view, error, place } = useLineView(ride.done ? '' : ride.lineId, station, ride.updn, 0, ride.trainNo);
  const fast = useFastExits(station);
  const [accessible] = useAccessible();
  const [picked, setPicked] = useState<string | null>(null); // the way out tapped (Goal.key)
  const [sms, setSms] = useState(false);

  const look = view?.ride ?? null, phase = ridePhase(ride, look, now, !!(view || error));
  const train = view?.trains.find(t => t.no === ride.trainNo), p = train && view ? Math.min(view.mine, place(train, now)) : null;
  const at = view && p !== null ? view.rows[Math.round(p)] : null, seen = useRef(at); // seen: a train that left the feed is still on that desk's stretch
  if (at) seen.current = at;
  const save = useRef(onSave); save.current = onSave;
  useEffect(() => { if (phase === 'after' && !ride.done) { save.current({ ...ride, done: Date.now() }); scrollTo(0, 0); } }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = !alive(ride, now);
  useEffect(() => { if (over) onEnd(); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps

  const goals = view ? rideGoals(fast.exits, fast.transfers, { line: line.name, updn: ride.updn, next: view.after?.[0], prev: view.rows[view.mine - 1] }) : [];
  const goal = goals.find(g => g.key === picked) ?? (accessible ? goals.find(g => g.facility === FACILITIES[0]) : undefined) ?? goals[0];
  const cars = carsOf(line.name, station, goals.flatMap(g => g.doors));
  const door = goal && nearestDoor(goal.doors, ride.car), others = goal?.doors.filter(d => d !== door) ?? [];
  const out: RideKept['out'] = goal && door && [goalName(goal, tr, lang), doorNo(door)];
  useEffect(() => { // what the phone still knows when the network or the train's row is gone, and what the band shows
    const next = { ...ride, due: look && !look.there ? look.due : ride.due, term: train?.dest ?? ride.term, out: out ?? ride.out };
    if (phase !== 'after' && (Math.abs((next.due ?? 0) - (ride.due ?? 0)) > 3000 || next.term !== ride.term || `${next.out}` !== `${ride.out}`)) save.current(next);
  }, [view, `${out}`]); // eslint-disable-line react-hooks/exhaustive-deps -- once per answer or door
  if (phase === 'after') return <RideAfter ride={ride} fast={fast} onClose={onEnd} />;

  const step = door && ride.car ? door.car - ride.car : null;
  const move = step === null ? null : step === 0 ? tr('subway.rp.carHere') : tr(step > 0 ? 'subway.rp.back' : 'subway.rp.ahead', { n: Math.abs(step) });
  const orDoors = others.length > 0 && tr('subway.rp.or', { doors: others.map(doorNo).join(', ') });
  const pick = (g: Goal) => { setPicked(g.key); buzz(); };
  const icon = (g: Goal) => <Glyph icon={kindIcon(g.facility ?? g.line!)} />;

  const leg = train?.leg, stands = !!leg && ('at' in leg || now < leg.t);
  const spot = view && leg ? view.rows[stands ? ('at' in leg ? leg.at : leg.a) : (leg as { b: number }).b] : null;
  const min = leftMin(ride, look, now), term = train?.dest ?? ride.term;
  const desk = complaintDesk(ride.lineId, seen.current);
  const [, name, bracket] = /^(.+?)(?:\((.+)\))?$/.exec(stationName(station, lang))!;

  return (
    <div className="page sw rd">
      <section className={`sw-panel rd-panel ${phase}`} style={toneVars(line.color) as CSSProperties}>
        <div className="rd-bar">
          <LineDot id={ride.lineId} /><h1>{term ? tr('subway.rp.bound', { dest: bareName(stationShort(term, lang)) }) : lineName(line.name, lang)}</h1><small>{ride.trainNo}</small>
          <span className="rd-bell"><Bell {...IC} size={14} />{tr(SUB_BEFORE_KEY[ride.before])}</span>
          <button type="button" onClick={onStop}>{tr('subway.ride.stop')}</button>
        </div>
        {phase === 'ride' ? (
          <>
            <Track view={view} p={p} open={stands} />
            <div className="rd-now"><p>{look && !look.there ? rich(tr('subway.rp.stops', { n: look.stops })) : name}</p><p>{min !== null && tr(min <= 1 ? 'subway.rp.minSoon' : 'subway.rp.min', { n: min })}</p></div>
            <p className="rd-next">{spot ? tr(stands ? 'subway.rp.at' : 'subway.rp.next', { name: stationShort(spot, lang) }) : view && ride.due ? tr('subway.rp.lost') : error ?? tr('subway.rp.finding')}</p>
          </>
        ) : (
          <>
            <div className="rd-plate">
              <span>{view?.rows[view.mine - 1] && lines(view.rows[view.mine - 1], lang, 6)}</span><b>{name}{bracket && <small>{bracket}</small>}</b><span>{view?.after?.[0] && lines(view.after[0], lang, 6)}</span>
              <i style={{ transform: `scaleX(${0.5 + (view && p !== null ? Math.max(0, p - view.mine + 1) : 0.5) / 2})` }} />
            </div>
            <p className="rd-off" role="status">{tr('subway.rp.offHere')}</p>
          </>
        )}
      </section>

      {notices}
      {goal && door && (phase === 'ride' ? (
        <>
          <h2>{tr('subway.rp.doors')}</h2>
          <div className={`rd-pick${goals.length > 3 ? ' many' : ''}`} role="group" aria-label={tr('subway.plat.goals')}>
            {goals.map(g => <button type="button" key={g.key} aria-pressed={g === goal} onClick={() => pick(g)}><strong>{doorNo(nearestDoor(g.doors, ride.car))}</strong><span>{icon(g)}{goalName(g, tr, lang)}</span></button>)}
          </div>
          {cars && (
            <>
              <div className="rd-cars" role="group" aria-label={tr('subway.rp.smsCar')} style={{ '--n': cars } as CSSProperties}>
                {Array.from({ length: cars }, (_, i) => i + 1).map(c => (
                  <button type="button" key={c} className={c === door.car ? 'to' : others.some(d => d.car === c) ? 'or' : undefined} aria-pressed={c === ride.car} aria-label={tr('subway.rp.car', { n: c })}
                    onClick={() => { onSave({ ...ride, car: c === ride.car ? undefined : c }); buzz(); }}><i>{c}</i></button>
                ))}
              </div>
              <p className="rd-ends" aria-hidden="true"><span>{tr('subway.rp.front')}</span><span>{tr('subway.rp.rear')}</span></p>
            </>
          )}
          <p className="rd-say" role="status">{move && <b>{move}</b>}{doorWords(door, cars)}{orDoors && <small>{orDoors}</small>}{cars && !move && <small>{tr('subway.rp.tapCar')}</small>}</p>
        </>
      ) : (
        <>
          <div className="rd-huge"><strong className={door.car > 9 ? 'long' : undefined}>{doorNo(door)}</strong><p>{icon(goal)}{goalName(goal, tr, lang)}</p><small>{[doorWords(door, cars), step ? move : null].filter(Boolean).join(' · ')}</small>{orDoors && <small>{orDoors}</small>}</div>
          {goals.length > 1 && <div className="rd-other" role="group" aria-label={tr('subway.rp.otherDoors')}>{goals.filter(g => g !== goal).map(g => <button type="button" key={g.key} onClick={() => pick(g)}>{icon(g)}{goalName(g, tr, lang)}<b>{doorNo(nearestDoor(g.doors, ride.car))}</b></button>)}</div>}
        </>
      ))}
      {phase === 'near' && <button type="button" className="sw-cta rd-wide" onClick={() => { onSave({ ...ride, done: Date.now() }); buzz(); scrollTo(0, 0); }}>{tr('subway.rp.gotOff')}</button>}
      {desk && (desk.sms
        ? <button type="button" className="sw-soft rd-wide" aria-haspopup="dialog" onClick={() => { setSms(true); buzz(); }}><MessageSquareText {...IC} />{tr('subway.rp.sms')}</button>
        : <a className="sw-soft rd-wide" href={telHref(desk.no)}><Phone {...IC} />{tr('subway.rp.tel')}<small>{desk.no}</small></a>)}

      <h2>{tr('subway.rp.inside', { name: stationShort(station, lang) })}</h2>
      <div className="sw-rows"><StationFacts fast={fast} station={station} line={line.name} /></div>
      <button type="button" className="rd-link" onClick={onStation}>{tr('subway.rp.station')}</button>
      {sms && desk && <ComplaintSheet desk={desk} line={line.name} dest={term} trainNo={ride.trainNo} at={at} car={ride.car} onCar={car => onSave({ ...ride, car })} onClose={() => setSms(false)} />}
    </div>
  );
}
