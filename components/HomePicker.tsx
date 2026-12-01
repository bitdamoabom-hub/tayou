'use client';
// Home (design 2026-12-01, user: "시안 그대로"): the photo header with the 버스·지하철 switch, search and shortcuts, then "내 알림 N개",
// a ride in progress, the "지금" card (notice / last train), then favorites, 길 위 소식 and the routine suggestion — or, logged out,
// what tayou does. Live arrivals live on the bus and subway screens now, not here.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, ChevronRight } from 'lucide-react';
import { KEEP_STALE_MS } from '@/lib/stale.ts';
import { useFavorites, favLabel } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel } from '@/lib/subway-favorites.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { nowKind } from '@/lib/home-now.ts';
import { minutesUntil } from '@/lib/subway-tt.ts';
import { loadAlerts, loadMe, loadSubwayAlerts, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { pollVisible } from '@/lib/poll.ts';
import { suggestRoutine, ROUTINE_LOG_KEY, ROUTINE_NO_KEY, type Routine } from '@/lib/routine.ts';
import { myPlaces } from '@/lib/community.ts';
import FavRow from './FavRow.tsx';
import FavEditSheet from './FavEditSheet.tsx';
import HomeIntro from './HomeIntro.tsx';
import LoadError from './LoadError.tsx';
import { NowLast, NowNotice, type NoticeNow } from './HomeNow.tsx';
import HomeHero from './HomeHero.tsx';
import HomeExtras from './HomeExtras.tsx';
import HomeRideCard from './HomeRideCard.tsx';
import { MyRoadNews } from './MyRoadNews.tsx';
import { useT } from '@/lib/i18n/client.tsx';
import { useStopNames } from '@/lib/use-stop-names.ts';

const REFRESH_MS = 30_000;

/** Polls a JSON url while the page is visible; null url = nothing to show. */
function useLive<T>(url: string | null, pick: (d: any) => T | null): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  const okAt = useRef(0);
  useEffect(() => {
    setV(undefined);
    if (!url) return;
    return pollVisible(async () => {
      const d = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (d) okAt.current = Date.now();
      setV(p => (d ? pick(d) : p != null && Date.now() - okAt.current < KEEP_STALE_MS ? p : null)); // a failed refresh keeps the last value a while
      return REFRESH_MS;
    });
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps -- pick is a pure mapper
  return v;
}

export default function HomePicker() {
  const t = useT();
  useStopNames();
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [editFavs, setEditFavs] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [subAlerts, setSubAlerts] = useState<SubwayAlertItem[]>([]);
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [suggest, setSuggest] = useState<ReturnType<typeof suggestRoutine>>(null);
  const busFavs = useFavorites();
  const subFavs = useSubwayFavorites();

  const [loadErr, setLoadErr] = useState(false); // login or my alerts failed: say so, not "logged out" / "no alerts"
  const loadMine = () => {
    setLoadErr(false);
    loadMe().then(async u => {
      setMe(u);
      if (!u) return;
      fetch('/api/routines').then(r => (r.ok ? r.json() : { routines: [] })).then(d => setRoutines(d.routines), () => setRoutines([]));
      const [b, s] = await Promise.all([loadAlerts(), loadSubwayAlerts()]);
      setAlerts(b); setSubAlerts(s);
    }).catch(() => setLoadErr(true));
  };
  useEffect(loadMine, []);

  // "평일 8시쯤 자주 보시네요": from this device's open log (lib/routine.ts recordOpen), favorites only, once per place.
  useEffect(() => {
    // Only before the first commute set; the button opens the 알림 tab, where sets are made.
    if (!me || !busFavs || !subFavs || !routines || routines.length) return setSuggest(null);
    try {
      const fav = new Set([...busFavs.map(f => `bus:${f.region}:${f.id}`), ...subFavs.map(s => `subway:${s.name}`)]);
      const log = JSON.parse(localStorage.getItem(ROUTINE_LOG_KEY) ?? '[]'), no = JSON.parse(localStorage.getItem(ROUTINE_NO_KEY) ?? '[]');
      setSuggest(suggestRoutine((Array.isArray(log) ? log : []).filter(e => fav.has(e?.key)), kstNow(new Date()).date,
        [...(Array.isArray(no) ? no : []), ...routines.map(r => `${r.kind}:${r.target}`)]));
    } catch { setSuggest(null); }
  }, [me, busFavs, subFavs, routines]);
  const sayNo = (key: string) => {
    try { localStorage.setItem(ROUTINE_NO_KEY, JSON.stringify([...JSON.parse(localStorage.getItem(ROUTINE_NO_KEY) ?? '[]'), key])); } catch { /* private mode */ }
    setSuggest(null);
  };
  const suggestName = suggest && (suggest.key.startsWith('bus:')
    ? (f => f && favLabel(f))(busFavs?.find(f => `bus:${f.region}:${f.id}` === suggest.key))
    : (f => f && subwayFavLabel(f))(subFavs?.find(f => `subway:${f.name}` === suggest.key)));

  // "지금": a 지연·무정차 notice on my first favorite station's lines → tonight's last train (from a 막차 alert). Spec: 2026-11-15-home-now-design.md.
  const myStation = me ? subFavs?.[0] ?? null : null;
  const notice = useLive(myStation ? `/api/subway/notices?name=${encodeURIComponent(myStation.name)}` : null,
    d => ((d.notices ?? []) as NoticeNow[]).sort((x, y) => Number(y.here) - Number(x.here))[0] ?? null);
  const clock = kstNow(new Date()).time;
  const lastAlert = subAlerts.find(a => a.kind === 'last' && a.active);
  const night = clock >= '21:00' || clock < '02:00'; // shortcut: fixed window; trains past 02:00 never show, fine for Seoul
  const last = useLive(lastAlert && night ? `/api/subway/last?name=${encodeURIComponent(lastAlert.name)}&line=${lastAlert.line_id}&updn=${encodeURIComponent(lastAlert.updn)}` : null,
    d => (d.last ? (d.last.time as string) : null));
  const lastMin = last ? minutesUntil(last, clock) : null;
  const kind = me ? nowKind({ notice, lastMin, bus: false }) : null;
  const nowCard = kind === 'notice' ? <NowNotice station={myStation!.name} notice={notice!} />
    : kind === 'last' ? <NowLast last={{ name: lastAlert!.name, lineId: lastAlert!.line_id, heading: lastAlert!.heading, time: last!, minutes: lastMin!,
      walkMin: subFavs?.find(f => f.name === lastAlert!.name)?.walkMin ?? null }} />
    : null;
  const nAlerts = alerts.length + subAlerts.length;

  return (
    <div className="page">
      <HomeHero>
        {loadErr ? <LoadError what={t('home.err.myAlerts')} onRetry={loadMine} /> : (
          <Link className="card home-alert" href="/alerts">
            <span className="home-alert-ic" aria-hidden><Bell size={20} fill="currentColor" /></span>
            <span className="grow">
              <b>{nAlerts ? t('home.v2.alerts', { n: nAlerts }) : t('home.v2.noAlerts')}</b>
              <small>{nAlerts ? t('home.v2.alertsSub') : t('home.v2.noAlertsSub')}</small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        )}
        {me && <HomeRideCard loggedIn />}
        {nowCard}
        <div className="section-title home-enjoy"><span>{t('home.v2.enjoy')} ✈️</span></div>
        <HomeExtras />
        {me && <FavRow bus={busFavs ?? []} subway={subFavs ?? []} onEdit={() => setEditFavs(true)} />}
        {me && busFavs && subFavs && <MyRoadNews places={myPlaces(busFavs, subFavs, alerts, subAlerts)} />}
        {suggest && suggestName && (
          <div className="card rt-suggest" role="status">
            <p><b>{suggestName}</b> · {t('home.pick.suggest', { h: Number(suggest.startTime.slice(0, 2)) + 1 })}<br />
              <span className="muted">{t('home.pick.suggestWhy')}</span></p>
            <div className="rt-actions">
              <button className="btn ghost" onClick={() => sayNo(suggest.key)} style={{ flex: 1 }}>{t('home.pick.no')}</button>
              <a className="btn" href="/alerts" onClick={() => sayNo(suggest.key)} style={{ flex: 2 }}>{t('home.pick.makeRoutine')}</a>
            </div>
          </div>
        )}
        {me === null && <HomeIntro />}
        {editFavs && <FavEditSheet onClose={() => setEditFavs(false)} />}
      </HomeHero>
    </div>
  );
}
