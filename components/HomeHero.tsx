'use client';
// Home header (design 2026-12-01): brand bar, a Seoul photo with the greeting and Seoul's weather (기상청), then a card hanging off it
// with the 버스·지하철 switch (the map opens in that mode), "어디로 가시나요?" and four shortcuts; the rest of home goes in that sheet.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, Bell, Bus, CloudRain, CloudSnow, MapPin, Moon, Search, Snowflake, Sun, TrainFront, Utensils } from 'lucide-react';
import type { Weather } from '@/lib/weather.ts';
import { weatherWord } from '@/lib/weather.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { readMode, saveMode, type Mode } from '@/lib/mode.ts';
import { useT } from '@/lib/i18n/client.tsx';

const SEOUL = { lat: 37.5665, lng: 126.978 }; // 서울시청: the header always shows Seoul's weather

/** 기상청 실황 has rain/snow only (no clouds): sun (moon at night), rain, sleet or snow. */
function WxIcon({ w, label }: { w: Weather; label: string | null }) {
  const h = new Date().getHours(), night = h >= 19 || h < 6;
  const Icon = [1, 5].includes(w.pty) ? CloudRain : [2, 6].includes(w.pty) ? CloudSnow : [3, 7].includes(w.pty) ? Snowflake : night ? Moon : Sun;
  return <Icon size={17} className={`hh-wx-ic${Icon === Sun ? ' sun' : ''}`} role={label ? 'img' : undefined} aria-label={label ?? undefined} aria-hidden={!label} />;
}

// Solid bus and train fronts for the shortcuts (lucide's line icons turn into blobs when filled).
const BusSolid = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden><rect x="4" y="3" width="16" height="15" rx="3.5" fill="currentColor" />
    <rect x="6.5" y="5.5" width="11" height="6" rx="1.4" fill="#fff" /><circle cx="8.2" cy="14.8" r="1.3" fill="#fff" /><circle cx="15.8" cy="14.8" r="1.3" fill="#fff" />
    <rect x="6" y="17" width="3" height="4" rx="1.2" fill="currentColor" /><rect x="15" y="17" width="3" height="4" rx="1.2" fill="currentColor" /></svg>
);
const TrainSolid = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden><path d="M12 2.5c-4.4 0-7 1.6-7 4.5v8a3.5 3.5 0 0 0 3.5 3.5h7A3.5 3.5 0 0 0 19 15V7c0-2.9-2.6-4.5-7-4.5z" fill="currentColor" />
    <rect x="7.5" y="6" width="9" height="5" rx="1.4" fill="#fff" /><circle cx="9" cy="14.5" r="1.3" fill="#fff" /><circle cx="15" cy="14.5" r="1.3" fill="#fff" />
    <path d="M8.5 19 6.5 22M15.5 19l2 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
);

export default function HomeHero({ children }: { children?: ReactNode }) {
  const t = useT();
  const weather = useWeather(SEOUL);
  const [mode, setMode] = useState<Mode>('bus');
  useEffect(() => setMode(readMode()), []);
  const word = weather && weatherWord(weather, t);
  const pick = (m: Mode) => { setMode(m); saveMode(m); };
  return (
    <>
      <header className="hh hh-photo">
        <img className="hh-bg-img" src="/art/seoul-hero.jpg" alt="" aria-hidden="true" />
        <div className="hh-scrim" aria-hidden="true" />
        <div className="hh-bar-top">
          <span className="hh-brand" aria-label="Tayou">
            <span className="hh-brand-pin" aria-hidden>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C7.58 2 4 5.58 4 10c0 5.5 8 12 8 12s8-6.5 8-12c0-4.42-3.58-8-8-8zm0 10.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>
            </span>
            <b>Tayou</b>
          </span>
          <div className="hh-top-acts">
            <Link href="/map?go=1" className="hh-ico-btn" aria-label={t('route.homeAsk')}><Search size={20} aria-hidden /></Link>
            <Link href="/alerts" className="hh-ico-btn" aria-label={t('tab.alerts')}><Bell size={20} aria-hidden /></Link>
          </div>
        </div>
        <div className="hh-hello">
          <h1>{t('home.v2.hi1')}<br />{t('home.v2.hi2')}</h1>
          <p className="hh-tag">{t('home.v2.tag')}</p>
          {weather && (
            <span className="hh-wx-line">
              {t('home.v2.seoul')} · <b>{Math.round(weather.t1h) || 0}°C</b> <WxIcon w={weather} label={word} />
              <small>{t('home.hero.wxSrc')}</small>
            </span>
          )}
        </div>
      </header>
      <section className="hh-card hh-card-v2">
        <div className="hh-tabs" role="group" aria-label={t('home.v2.modeLabel')}>
          <button type="button" aria-pressed={mode === 'bus'} onClick={() => pick('bus')}><Bus size={16} aria-hidden />{t('home.bus')}</button>
          <button type="button" aria-pressed={mode === 'subway'} onClick={() => pick('subway')}><TrainFront size={16} aria-hidden />{t('home.subway')}</button>
        </div>
        <Link className="rp-home" href="/map?go=1">
          <Search size={18} aria-hidden />
          <span className="grow">{t('home.v2.where')}</span>
          <span className="rp-home-go" aria-hidden><ArrowRight size={16} /></span>
        </Link>
        <nav className="home-quick" aria-label={t('home.pick.shortcuts')}>
          <Link className="hq-item" href="/buses"><span className="hq-ico bus"><BusSolid /></span><span>{t('home.v2.stops')}</span></Link>
          <Link className="hq-item" href="/subway"><span className="hq-ico sub"><TrainSolid /></span><span>{t('home.v2.stations')}</span></Link>
          <Link className="hq-item" href="/map?go=1"><span className="hq-ico go"><MapPin size={24} aria-hidden /></span><span>{t('route.directions')}</span></Link>
          <Link className="hq-item" href="/map?mode=food"><span className="hq-ico food"><Utensils size={23} aria-hidden /></span><span>{t('home.v2.food')}</span></Link>
        </nav>
        {children}
      </section>
    </>
  );
}
