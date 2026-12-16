'use client';
// TAYOU v3 Scene 07: Seoul / Korea City Companion Home.
// Features: Namsan Sky Header, 2026 trending spot chips, Back-to-Hotel live KST last-train countdown + 1-tap ShowCard,
// compact 4-icon Survival Kit, Live Nearby Subway/Bus, 3-photo Bento Local Food Collections, and 2026 Hacks.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bus,
  ChevronRight,
  CreditCard,
  DollarSign,
  MapPin,
  MessageSquareText,
  Moon,
  Phone,
  Search,
  TrainFront,
  X,
} from 'lucide-react';
import { byDistance, distM, formatDist, snapNear, type LatLng } from '@/lib/geo.ts';
import { sceneAt, skyWeather, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';
import { convertFromKrw, fxRateLabel, type CurrencyCode } from '@/lib/travel/icn-data.ts';
import { HOTEL_TAXI_PREFIX_KO } from '@/lib/i18n/korean-cards.ts';
import { nearbySights, TRENDING_SPOTS, type Spot } from '@/lib/tour-spots.ts';
import {
  computeLastTrainCountdown,
  LOCAL_COLLECTIONS,
  picksForCollection,
} from '@/lib/travel/v3-plan.ts';
import { secondsLeft, type SubwayLine, type SubwayStation } from '@/lib/subway.ts';
import { stationLabel, stationName } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { useLive } from '@/lib/use-live.ts';
import { useNow } from '@/lib/use-now.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherWord } from '@/lib/weather.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';
import type { HomePlace } from '@/lib/prefs.ts';
import type { GeoState } from '@/lib/nearby.ts';
import type { GeoError } from '@/lib/use-geo.ts';
import type { Place } from '@/lib/attractions.ts';
import lockersJson from '@/lib/subway-lockers.json' with { type: 'json' };
import toiletsJson from '@/lib/subway-toilets.json' with { type: 'json' };
import escalatorsJson from '@/lib/subway-escalators.json' with { type: 'json' };
import HomeSearchSheet from '../HomeSearchSheet.tsx';
import HomeTrip from '../HomeTrip.tsx';
import HomePlaceSearch from '../HomePlaceSearch.tsx';
import StationSheet, { type Station } from '../StationSheet.tsx';
import Sheet from '../Sheet.tsx';
import ShowCard, { type ShowCardData } from '../ShowCard.tsx';
import TravelHacksStrip from './TravelHacksStrip.tsx';

const LOCKERS = lockersJson as Record<string, unknown>;
const TOILETS = toiletsJson as Record<string, unknown>;
const ESCALATORS = escalatorsJson as Record<string, unknown>;

const SEOUL_FALLBACK: LatLng = { lat: 37.56084, lng: 126.98574 }; // Myeongdong

const mapTo = (p: LatLng & { name: string }) => `/map?to=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}`;

export default function TravelHome({
  pos,
  geo,
  hotel,
  currency,
  tripDay,
  onSaveHotel,
  onSwitchToAirport,
}: {
  pos: LatLng | null;
  geo: { state: GeoState; error?: GeoError | null; loading?: boolean; ask: () => void };
  hotel: HomePlace | null;
  currency: CurrencyCode;
  tripDay: number;
  onSaveHotel: (p: HomePlace) => void;
  onSwitchToAirport: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  useStopNames();
  const now = useNow(30_000);
  const [scene, setScene] = useState<Scene | null>(null);
  useEffect(() => setScene(sceneAt(new Date(now))), [now]);

  const refPos = pos ?? SEOUL_FALLBACK;
  const weather = useWeather(refPos);
  const wx = skyWeather(weather);
  const svg = useMemo(() => (scene ? skySvg(scene, wx) : ''), [scene, wx]);
  const wxWord = weather && weatherWord(weather, t);

  const [find, setFind] = useState(false);
  const [dest, setDest] = useState<Place | null>(null);
  const [hotelSheet, setHotelSheet] = useState(false);
  const [openStop, setOpenStop] = useState<Station | null>(null);
  const [showCard, setShowCard] = useState<ShowCardData | null>(null);

  const [nearStop, setNearStop] = useState<(Station & { dist: number }) | null | undefined>(undefined);
  const [nearStation, setNearStation] = useState<(SubwayStation & { dist: number }) | null | undefined>(undefined);

  useEffect(() => {
    if (!pos) return;
    const ac = new AbortController();
    const q = snapNear(pos);
    fetch(`/api/stations?near=${q.lng},${q.lat}&r=1000`, { signal: ac.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!ac.signal.aborted) setNearStop(d ? (byDistance(pos, (d.stations ?? []) as Station[])[0] ?? null) : null); }, () => { if (!ac.signal.aborted) setNearStop(null); });
    fetch(`/api/subway/stations?near=${q.lng},${q.lat}`, { signal: ac.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!ac.signal.aborted) setNearStation(d ? (byDistance(pos, (d.stations ?? []) as SubwayStation[])[0] ?? null) : null); }, () => { if (!ac.signal.aborted) setNearStation(null); });
    return () => ac.abort();
  }, [pos]);

  const trainLive = useLive(nearStation ? `/api/subway/arrivals?name=${encodeURIComponent(nearStation.name)}` : null, d => {
    const ts = Date.now();
    let best: { sec: number; line: SubwayLine; heading: string } | null = null;
    for (const l of (d.lines ?? []) as SubwayLine[]) {
      for (const dir of l.directions) {
        for (const tr of dir.trains) {
          const s = secondsLeft(tr, ts);
          if (s.sec !== null && !s.stale && (!best || s.sec < best.sec)) {
            best = { sec: s.sec, line: l, heading: dir.heading };
          }
        }
      }
    }
    return best;
  });

  const lastTrain = useMemo(() => computeLastTrainCountdown(new Date(now), '23:38'), [now]);
  const lastTrainText = useMemo(() => {
    if (lastTrain.state === 'ended') return t('v3.city.lastEnded');
    if (lastTrain.state === 'urgent') {
      const h = Math.floor(lastTrain.minsLeft / 60);
      const m = lastTrain.minsLeft % 60;
      return h > 0
        ? t('v3.city.lastUrgent', { time: lastTrain.cutoffHHMM, h, m })
        : t('v3.city.lastUrgentMin', { time: lastTrain.cutoffHHMM, m });
    }
    return t('v3.city.lastOk', { time: lastTrain.cutoffHHMM });
  }, [lastTrain, t]);

  const greetKey = scene === 'dawn' ? 'city.greetMorning'
    : scene === 'day' ? 'city.greetDay'
      : scene === 'dusk' ? 'city.greetEvening'
        : 'city.greetNight';

  const exploreSpots = useMemo(() => nearbySights(refPos, [], 50_000, 5) as Spot[], [refPos]);

  const goPlace = (p: Place) => {
    if (!pos) {
      router.push(mapTo(p));
      return;
    }
    setDest(p);
    setFind(false);
  };

  const goSpot = (s: Spot) => goPlace({
    id: `spot:${s.key}`, name: s.name[lang], addr: '', cat: '', lng: s.lng, lat: s.lat, dist: pos ? Math.round(distM(pos, s)) : null,
  });

  const goHotel = () => {
    if (!hotel) return setHotelSheet(true);
    goPlace({ id: 'hotel', name: hotel.name, addr: hotel.addr ?? '', cat: '', lng: hotel.lng, lat: hotel.lat, dist: pos ? Math.round(distM(pos, hotel)) : null });
  };

  const openHotelCard = () => {
    if (!hotel) return setHotelSheet(true);
    setShowCard({ prompt: HOTEL_TAXI_PREFIX_KO, ko: hotel.addr || hotel.name, sub: hotel.name });
  };

  const hasLocker = !!(nearStation && LOCKERS[nearStation.name]);
  const hasToilet = !!(nearStation && TOILETS[nearStation.name]);
  const hasEsc = !!(nearStation && ESCALATORS[nearStation.name]);

  return (
    <div className="page tr-page">
      {/* Signature Namsan + N Seoul Tower Dynamic Sky Header */}
      <header className={`hh tr-sky${scene ? ` sky-${scene}` : ''}${wx === 'clear' ? '' : ' wet'}`}>
        {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="hh-top">
          <span className="hh-logo" aria-label="TAYOU">TA Y<em>O</em>U</span>
          <div className="tr-top-right">
            <button type="button" className="tr-mode-pill" onClick={onSwitchToAirport}>
              ✈️ {t('tr.airportMode')}
            </button>
            {weather && (
              <div className="hh-wx">
                <b>{Math.round(weather.t1h) || 0}°</b>
                {wxWord && <span>{wxWord}</span>}
              </div>
            )}
          </div>
        </div>
        <div className="hh-hello tr-hello">
          <div className="tr-status-chip static">
            <span>📍 {t('tr.dayBadge', { n: tripDay })} · {fxRateLabel(currency)}</span>
          </div>
          <h1>{t(greetKey)}</h1>
        </div>
      </header>

      <div className="tr-body">
        {/* Floating Hero Card: Search + 2026 Trending Spots + Back to Hotel (Live Last Train + 1-Tap Card) */}
        <section className="tr-hero" aria-label={t('city.searchPh')}>
          <div className="tr-search-row">
            <button type="button" className="tr-search-btn" onClick={() => setFind(true)}>
              <Search size={18} aria-hidden />
              <span className="ellipsis">{dest ? dest.name : t('city.searchPh')}</span>
            </button>
            {dest && (
              <button type="button" className="tr-clear" onClick={() => setDest(null)} aria-label={t('tr.close')}>
                <X size={18} aria-hidden />
              </button>
            )}
          </div>

          {!dest ? (
            <>
              <div className="tr-chips tr-chips-sm">
                {TRENDING_SPOTS.map(s => (
                  <button key={s.key} type="button" className="tr-chip sm" onClick={() => goSpot(s)}>
                    {s.name[lang]}
                  </button>
                ))}
              </div>
              <div className="tr-hotel-row">
                <button type="button" className="tr-hotel-info" onClick={goHotel}>
                  <span className="tr-ico">🏨</span>
                  <div className="grow">
                    <b className="ellipsis">{hotel ? `${t('city.hotelTitle')} · ${hotel.name}` : t('city.hotelSet')}</b>
                    {hotel ? (
                      <span className={`v3-last-pill ${lastTrain.state}`}>
                        <Moon size={12} aria-hidden /> {lastTrainText}
                      </span>
                    ) : (
                      <span className="muted">{t('city.hotelSetDesc')}</span>
                    )}
                  </div>
                </button>
                <div className="v3-hotel-acts">
                  {hotel && (
                    <button type="button" className="v3-mini-btn" onClick={openHotelCard}>
                      {t('v3.city.cardBtn')}
                    </button>
                  )}
                  <button type="button" className="btn tr-go-btn" onClick={goHotel}>
                    {hotel ? t('tr.go') : '+'}
                  </button>
                </div>
              </div>
            </>
          ) : pos ? (
            <div className="tr-trip-inline">
              <HomeTrip key={dest.id} from={pos} to={dest} />
            </div>
          ) : null}
        </section>

        {/* Compact 4-Tile Quick Survival Kit */}
        <div className="v3-kit4" aria-label={t('city.kitTitle')}>
          <Link className="v3-kit4-tile" href="/kit#korean">
            <span className="v3-kit4-ico"><MessageSquareText size={16} aria-hidden /></span>
            <b>{t('city.kit.korean')}</b>
            <span>{t('city.kit.koreanSub')}</span>
          </Link>
          <Link className="v3-kit4-tile" href="/kit#cards">
            <span className="v3-kit4-ico"><CreditCard size={16} aria-hidden /></span>
            <b>{t('city.kit.card')}</b>
            <span>{t('v3.calc.ourPick')}</span>
          </Link>
          <Link className="v3-kit4-tile" href="/kit#fx">
            <span className="v3-kit4-ico"><DollarSign size={16} aria-hidden /></span>
            <b>{t('city.kit.fx')}</b>
            <span>{convertFromKrw(10000, currency)}</span>
          </Link>
          <Link className="v3-kit4-tile" href="/kit#help">
            <span className="v3-kit4-ico"><Phone size={16} aria-hidden /></span>
            <b>{t('city.kit.help')}</b>
            <span>{t('city.kit.helpSub')}</span>
          </Link>
        </div>

        {/* Built-in Live Transit Companion (Nearest Subway + Facilities + Nearest Bus) */}
        <div className="section-title">
          <span>{t('city.moveTitle')}</span>
          <Link href="/map">{t('city.moveAll')}</Link>
        </div>
        <div className="tr-card tr-move-card">
          {!pos ? (
            <div className="tr-move-noloc">
              {geo.error && (
                <div className="tr-geo-err" role="status">
                  <span>{t(`geo.err.${geo.error}`)}</span>
                </div>
              )}
              <button type="button" className="btn" onClick={geo.ask} disabled={!!geo.loading}>
                <MapPin size={16} aria-hidden /> {geo.loading ? t('geo.locating') : t('city.enableGps')}
              </button>
              <div className="tr-move-links">
                <Link className="btn ghost" href="/subway"><TrainFront size={15} aria-hidden /> {t('city.noNearSub')}</Link>
                <Link className="btn ghost" href="/buses"><Bus size={15} aria-hidden /> {t('city.noNearBus')}</Link>
              </div>
            </div>
          ) : (
            <>
              <Link
                className="tr-sub-box"
                href={nearStation ? `/subway?station=${encodeURIComponent(nearStation.name)}` : '/subway'}
              >
                <div className="tr-sub-top">
                  <div className="tr-sub-name">
                    <span className="tr-line-dot" style={{ background: trainLive?.line.color ?? '#0090D2' }}>
                      <TrainFront size={13} aria-hidden />
                    </span>
                    <b>{nearStation ? stationLabel(nearStation.name, lang) : t('city.noNearSub')}</b>
                  </div>
                  {nearStation && <span className="muted">{formatDist(nearStation.dist)}</span>}
                </div>
                {trainLive && (
                  <div className="tr-live-line">
                    <span className="live-dot" aria-hidden />
                    <b>{trainLive.line.name}</b>
                    <span>{stationName(trainLive.heading, lang)} · {t('tr.inMin', { n: Math.max(1, Math.round(trainLive.sec / 60)) })}</span>
                  </div>
                )}
                {(hasLocker || hasToilet || hasEsc) && (
                  <div className="tr-fac-row">
                    {hasLocker && <span className="tr-fac">🧳 {t('city.badgeLocker')}</span>}
                    {hasToilet && <span className="tr-fac">🚻 {t('city.badgeToilet')}</span>}
                    {hasEsc && <span className="tr-fac">🛗 {t('city.badgeEsc')}</span>}
                  </div>
                )}
              </Link>
              <div className="tr-bus-strip">
                {nearStop ? (
                  <button type="button" className="tr-bus-btn" onClick={() => setOpenStop(nearStop)}>
                    <span className="ellipsis">🚌 {stopLabel(nearStop.name)} · {formatDist(nearStop.dist)}</span>
                    <ChevronRight size={16} className="tr-accent" aria-hidden />
                  </button>
                ) : (
                  <Link className="tr-bus-btn" href="/buses">
                    <span>🚌 {t('city.noNearBus')}</span>
                    <ChevronRight size={16} className="tr-accent" aria-hidden />
                  </Link>
                )}
              </div>
            </>
          )}
        </div>

        {/* 3-Photo Bento Local Food Collections (Real Hannam-dong / Itaewon / Sinsa DB Photos) */}
        <div className="section-title">
          <span>{t('v3.city.colTitle')}</span>
          <Link href="/collections">{t('v3.city.colAll')} ›</Link>
        </div>
        <div className="v3-bento-row">
          {LOCAL_COLLECTIONS.map(col => {
            const list = picksForCollection(col.id);
            const [c1, c2, c3] = col.bentoColors;
            const [img1, img2, img3] = col.coverImages;
            const pickLang = lang === 'tw' ? 'zh' : lang;
            const sample1 = list[0]?.t[pickLang]?.name ?? '';
            const sample2 = list[1]?.t[pickLang]?.name ?? '';
            return (
              <Link key={col.id} className="v3-bento-card" href={`/collections?c=${col.id}`}>
                <div className="v3-bento-grid">
                  <div
                    className="v3-bento-main"
                    style={{ background: `linear-gradient(155deg, ${c1} 0%, #14161a 100%)` }}
                  >
                    {img1 && <img className="v3-bento-img" src={img1} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} />}
                    <span className="v3-bento-scrim" aria-hidden />
                    <span className="v3-bento-saved">{t('v3.city.savedCount', { n: col.baseSavedCount })}</span>
                    <div className="v3-bento-ov">
                      <small>{t(`v3.col.${col.id}.count` as Key, { n: list.length })}</small>
                      <b>{t(`v3.col.${col.id}.t` as Key)}</b>
                    </div>
                  </div>
                  <div className="v3-bento-sub" style={{ background: c2 }}>
                    {img2 && <img className="v3-bento-img" src={img2} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} />}
                    <span className="v3-bento-scrim sub" aria-hidden />
                    <span className="ellipsis v3-bento-sublbl">{sample1}</span>
                  </div>
                  <div className="v3-bento-sub" style={{ background: c3 }}>
                    {img3 && <img className="v3-bento-img" src={img3} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} />}
                    <span className="v3-bento-scrim sub" aria-hidden />
                    <span className="ellipsis v3-bento-sublbl">{sample2}</span>
                  </div>
                </div>
                <div className="v3-bento-foot">
                  <div className="grow" style={{ minWidth: 0 }}>
                    <b className="ellipsis">{t(`v3.col.${col.id}.sub` as Key)}</b>
                    <span className="ellipsis">{t('v3.city.colMeta')}</span>
                  </div>
                  <span className="pill on">{t('v3.city.mapOpen')}</span>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Smart Korea Money & Time Hacks */}
        <TravelHacksStrip context="city" />

        {/* Explore Nearby Spots */}
        <div className="section-title"><span>{t('city.exploreTitle')}</span></div>
        <div className="tr-explore">
          {exploreSpots.map(s => (
            <button key={s.key} type="button" className="tr-spot-card" onClick={() => goSpot(s)}>
              <b>📍 {s.name[lang]}</b>
              <span className="muted">{formatDist(distM(refPos, s))} · {t('tr.go')} ›</span>
            </button>
          ))}
        </div>
      </div>

      {find && (
        <HomeSearchSheet
          me={pos}
          onDest={goPlace}
          onStop={s => { setFind(false); setOpenStop(s); }}
          onClose={() => setFind(false)}
        />
      )}
      {openStop && (
        <StationSheet
          station={openStop}
          onClose={() => setOpenStop(null)}
          close={false}
          onDirections={() => {
            const p: Place = { id: `stop:${openStop.id}`, name: stopLabel(openStop.name), addr: '', cat: '', lng: openStop.lng, lat: openStop.lat, dist: null };
            setOpenStop(null);
            goPlace(p);
          }}
        />
      )}
      {hotelSheet && (
        <Sheet label={t('city.hotelSet')} onClose={() => setHotelSheet(false)}>
          <h2>🏨 {t('city.hotelSet')}</h2>
          <p className="muted">{t('city.hotelSetDesc')}</p>
          <HomePlaceSearch onPick={p => { onSaveHotel(p); setHotelSheet(false); }} />
        </Sheet>
      )}
      {showCard && <ShowCard {...showCard} onClose={() => setShowCard(null)} />}
    </div>
  );
}
