'use client';
// 외출 홈 "가까운 정류장": who knows the way only wants to see which buses come. The first stop (a favorite, else the nearest) shows its
// next three with live times; the others only their bus numbers (DB), so the home asks for one stop's arrivals. A tap opens the stop.
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Star } from 'lucide-react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { LatLng } from '@/lib/geo.ts';
import { stopCards, type NearStop, type StopCard } from '@/lib/near-stops.ts';
import { useFavorites } from '@/lib/favorites.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { arrivalPollMs } from '@/lib/poll.ts';
import { useLive } from '@/lib/use-live.ts';
import { walkSec } from '@/lib/direct-route.ts';
import { useNow } from '@/lib/use-now.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Tr } from '@/lib/i18n/index.ts';
import { hubLabel } from './HomeOut.tsx';
import type { Station } from './StationSheet.tsx';
import Tick from './Tick.tsx';

const FIRST = 3, NEXT = 3, NOS = 6;
const whenText = (sec: number, t: Tr) => (sec < 60 ? t('home.soon') : t('home.out.in', { n: Math.round(sec / 60) }));

type Live = { arrivals: Arrival[]; at: number };

let kept: { near: string; stops: NearStop[] } | null = null; // the last answer: the home slides back in with its stops on it

/** The stops within 400 m (CDN a day): null while loading, none when it can't be loaded (offline too). */
export function useNearStops(near: string | null): NearStop[] | null {
  const [stops, setStops] = useState<NearStop[] | null>(() => (kept?.near === near ? kept.stops : null));
  useEffect(() => {
    if (near && kept?.near === near) return setStops(kept.stops);
    setStops(null);
    if (!near) return;
    const c = new AbortController();
    fetch(`/api/places/stops?near=${near}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.stops) kept = { near, stops: d.stops }; setStops(d?.stops ?? []); }, () => c.signal.aborted || setStops([]));
    return () => c.abort();
  }, [near]);
  return stops;
}

/** paused: a stop's sheet is open and asks for its own arrivals. */
export default function HomeStops({ me, stops, paused, onOpen }: { me: LatLng; stops: NearStop[]; paused: boolean; onOpen: (s: Station) => void }) {
  const t = useT();
  const favs = useFavorites();
  const [all, setAll] = useState(false);
  const cards = useMemo(() => stopCards(me, stops, new Set(favs?.map(f => f.id))), [me, stops, favs]);
  const first = favs && cards[0]; // favorites decide which stop is first: wait for them, or two stops are asked
  const live = useLive<Live>(first && !paused ? `/api/stations/${first.region}/${first.id}/arrivals` : null,
    d => ({ arrivals: d.arrivals, at: dataTime(Date.now(), d.age) }), d => arrivalPollMs(d.arrivals));
  const shown = all ? cards : cards.slice(0, FIRST);
  return (
    <>
      <h2 className="ho-label">{t('home.stops.title')}</h2>
      <div className="nst">
        {shown.map(c => (
          <button key={c.id} type="button" className="nst-stop" onClick={() => onOpen(c)}>
            <Head c={c} />
            {c === first ? <Next c={c} live={live} /> : <Nos c={c} />}
          </button>
        ))}
        {cards.length > FIRST && !all && (
          <button type="button" className="nst-rest" onClick={() => setAll(true)}>{t('home.stops.rest')}<ChevronDown size={18} aria-hidden /></button>
        )}
      </div>
    </>
  );
}

function Head({ c }: { c: StopCard }) {
  const t = useT();
  const lang = useLang();
  const n = Math.max(1, Math.round(walkSec(c.d) / 60));
  return (
    <span className="nst-head">
      <span className="nst-name">{c.fav && <Star size={15} fill="currentColor" aria-label={t('home.stops.fav')} />}<b>{stopLabel(c.name)}</b></span>
      <span className="nst-walk">{c.across === null ? t('home.stops.walk', { n }) : t(c.across ? 'home.out.across' : 'home.out.here', { n })}</span>
      {(c.hubs.length > 0 || c.toward) && (
        <span className="nst-to">{c.hubs.length ? t('home.stops.side', { names: c.hubs.map(h => hubLabel(h, lang)).join('·') }) : t('home.stops.toward', { name: stopLabel(c.toward!) })}</span>
      )}
    </span>
  );
}

function Nos({ c }: { c: StopCard }) {
  const t = useT();
  return (
    <span className="nst-nos">
      {c.routes.slice(0, NOS).map(r => <b key={r.id}>{r.no}</b>)}
      {c.routes.length > NOS && <small>{t('home.stops.more', { n: c.routes.length - NOS })}</small>}
    </span>
  );
}

function Next({ c, live }: { c: StopCard; live: Live | null | undefined }) {
  const t = useT();
  const now = useNow(10_000);
  const next = live?.arrivals.filter(a => a.predictTimeSec1 !== null).sort((a, b) => a.predictTimeSec1! - b.predictTimeSec1!).slice(0, NEXT);
  return (
    <span className="nst-next">
      {live === undefined ? <span className="skeleton nst-skel" />
        : !live || !next?.length ? <><span className="nst-none">{t(live ? 'home.stops.noBus' : 'home.stops.fail')}</span><Nos c={c} /></>
        : next.map(a => (
          <span key={`${a.routeId}-${a.staOrder}`} className="nst-bus">
            <b className="nst-no">{a.routeName}</b>
            <span className="ellipsis">{t('home.stops.toward', { name: stopLabel(a.routeDestName) })}</span>
            <b className="nst-when"><Tick>{whenText(secLeft(a.predictTimeSec1!, live.at, now), t)}</Tick></b>
          </span>
        ))}
      <span className="nst-all">{t('home.stops.all', { n: Math.max(c.routes.length, new Set(live?.arrivals.map(a => a.routeId)).size) })}<ChevronRight size={18} aria-hidden /></span>
    </span>
  );
}
