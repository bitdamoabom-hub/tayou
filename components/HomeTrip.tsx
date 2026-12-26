'use client';
// 외출 홈 with a destination: the two soonest ways (the 길찾기 engine, lib/use-trip.ts), the first as steps. No way to the door
// (국립현대미술관 과천): the way to the nearest station, and how far it is from there.
import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { Place } from '@/lib/attractions.ts';
import { formatDist, type LatLng } from '@/lib/geo.ts';
import { walkHint } from '@/lib/route-hints.ts';
import { lineName, stationName } from '@/lib/station-names.ts';
import { LINES, type SubwayStation } from '@/lib/subway.ts';
import { guideSteps } from '@/lib/trip-guide.ts';
import type { TripOption } from '@/lib/trip-options.ts';
import { useTrip } from '@/lib/use-trip.ts';
import { clock } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { mapTo } from './HomeOut.tsx';
import { stationPlace } from './search-rows.tsx';
import Tick from './Tick.tsx';
import WalkMap from './WalkMap.tsx';
import { boardName, Chips, firstText, offName, secsOf } from './TripSheet.tsx';

const mins = (s: number) => Math.max(1, Math.round(s / 60));

/** A place I walk to: the time and where it is. */
export function HomeWalk({ from, to, sec }: { from: LatLng; to: Place; sec: number }) {
  const t = useT();
  return <><div className="htr-next"><b>{t('route.walkAll', { n: mins(sec) })}</b></div><WalkMap from={from} to={to} href={mapTo(to)} /></>;
}

export default function HomeTrip({ from: here, to }: { from: LatLng; to: Place }) {
  const [from] = useState(here); // the ways found stay while I walk them
  const t = useT();
  const lang = useLang();
  const door = useTrip(from, to);
  const noWay = door.state === 'done' && !door.options.length && door.walk === null && !door.err;
  const [near, setNear] = useState<(SubwayStation & { dist: number }) | null | undefined>(undefined); // the station nearest to it
  useEffect(() => {
    if (!noWay) return;
    const c = new AbortController();
    fetch(`/api/subway/stations?near=${to.lng},${to.lat}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null))
      .then(d => setNear(d?.stations?.[0] ?? null), () => c.signal.aborted || setNear(null));
    return () => c.abort();
  }, [noWay, to.lng, to.lat]);
  const station = noWay && near && to.id !== `sub:${near.name}` ? stationPlace(near, t, lang) : null;
  const viaStation = useTrip(station && from, station);
  const trip = station ? viaStation : door;
  if (trip.state !== 'done' || (noWay && near === undefined)) return <div className="skeleton ho-skel" role="status" aria-label={t('route.finding')} />;

  const [first, second] = trip.options;
  const found = !!first || trip.walk !== null;
  return (
    <div className="htr">
      {station && found && <p className="htr-note">{t('home.trip.via', { name: to.name, station: station.name, d: formatDist(near!.dist) })}</p>}
      {trip.walk !== null && (first ? <div className="htr-next"><b>{t('route.walkAll', { n: mins(trip.walk) })}</b></div> : <HomeWalk from={from} to={station ?? to} sec={trip.walk} />)}
      {first && <First o={first} to={station ?? to} />}
      {second && (
        <div className="htr-next">
          <b>{t('route.total', { n: mins(secsOf(second)) })}</b>
          <span><Chips rides={second.rides} /><small>{t('route.getOn', { name: boardName(second.rides[0], lang) })}</small></span>
        </div>
      )}
      {!found && <p className="htr-note" role={trip.err ? 'alert' : undefined}>{trip.err ?? t('home.trip.none')}</p>}
      {(first || trip.walk === null) && <Link className="htr-map" href={mapTo(station && found ? station : to)}>{t('home.trip.map')}<ChevronRight size={18} aria-hidden /></Link>}
    </div>
  );
}

function First({ o, to }: { o: TripOption; to: Place }) {
  const t = useT();
  const lang = useLang();
  const sec = secsOf(o), changes = o.rides.length - 1;
  return (
    <div>
      <div className="htr-sum">
        <b><Tick>{t('route.total', { n: mins(sec) })}</Tick></b>
        <span>{t('route.arrive', { time: clock(lang, Date.now() + sec * 1000) })} · {changes ? t('home.trip.change', { n: changes }) : t('home.trip.noChange')}</span>
      </div>
      <ol className="ts-steps">
        {guideSteps(o, to).map((s, i) => {
          if (s.kind === 'end') return null;
          if (s.kind === 'walk') {
            const h = walkHint(o.rides, s.next, to.id.startsWith('sub:'));
            const exits = [
              h.leaveExit && t('route.leaveExit', { no: h.leaveExit }),
              h.enterExit && t('route.enterExit', { no: h.enterExit }),
            ].filter(Boolean).join(' · ');
            const walkLine = h.xfer
              ? `${t('route.xferTo', { line: lineName(LINES[h.xfer.toLineId]?.name ?? '', lang) })} · ${t('route.walkAll', { n: mins(s.sec) })}`
              : t('route.walkAll', { n: mins(s.sec) });
            return (
              <li key={i} className="walk">
                {exits && <span className="ts-xfer-hint">{exits}</span>}
                <span>{walkLine}</span>
                {h.xfer?.door && <span className="ts-xfer-hint">{t('route.fastXfer', h.xfer.door)}</span>}
              </li>
            );
          }
          const r = o.rides[s.ride], color = { '--c': r.color ?? 'var(--c-bus)' } as CSSProperties;
          return s.kind === 'board' ? (
            <li key={i} className="ride" style={color}>
              <b>{t('route.getOn', { name: boardName(r, lang) })}</b>
              <span className="htr-ride">
                <Chips rides={[r]} />
                {r.board.kind === 'subway' && r.board.heading && <small>{t('alerts.toward', { name: stationName(r.board.heading, lang) })}</small>}
                {s.ride === 0 && (o.first === null ? <small>{firstText(t, null)}</small> : <b className="eta"><Tick>{firstText(t, o.first)}</Tick></b>)}
              </span>
            </li>
          ) : <li key={i} className="off" style={color}><b>{t('route.getOff', { name: offName(r, lang) })}</b></li>;
        })}
      </ol>
    </div>
  );
}
