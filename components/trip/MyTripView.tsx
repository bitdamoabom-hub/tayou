'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, ChevronRight, Search, Settings } from 'lucide-react';
import SkyHeader from '../SkyHeader.tsx';
import LangRow from '../me/LangSheet.tsx';
import HomePlaceSearch from '../HomePlaceSearch.tsx';
import Sheet from '../Sheet.tsx';
import { useT } from '@/lib/i18n/client.tsx';
import type { HomePlace } from '@/lib/prefs.ts';
import type { HomeViewMode } from '@/lib/travel/geo-zone.ts';
import { CURRENCIES, FX_FALLBACK, matchAirline, type CurrencyCode } from '@/lib/travel/icn-data.ts';
import {
  DEFAULT_PROFILE,
  patchTripProfile,
  readHotel,
  readTripProfile,
  saveHotel,
  type TripProfile,
} from '@/lib/travel/trip-profile.ts';

export default function MyTripView() {
  const t = useT();
  const [profile, setProfile] = useState<TripProfile>(DEFAULT_PROFILE);
  const [hotel, setHotel] = useState<HomePlace | null>(null);
  const [hotelSheet, setHotelSheet] = useState(false);
  const [airlineQ, setAirlineQ] = useState('');

  useEffect(() => {
    setProfile(readTripProfile());
    setHotel(readHotel());
  }, []);

  const update = (patch: Partial<TripProfile>) => {
    setProfile(patchTripProfile(patch));
  };

  const matched = useMemo(() => matchAirline(airlineQ), [airlineQ]);

  const setMode = (m: HomeViewMode) => update({ viewMode: m });
  const setCurr = (c: CurrencyCode) => update({ currency: c });

  return (
    <div className="page tr-page">
      <SkyHeader>
        <h1>{t('trip.pageTitle')}</h1>
        <p>{t('trip.pageSub')}</p>
      </SkyHeader>

      <div className="tr-sub-body">
        {/* Hotel */}
        <div className="section-title"><span>🏨 {t('trip.secHotel')}</span></div>
        <div className="tr-card tr-trip-hotel">
          {hotel ? (
            <>
              <div>
                <b>{hotel.name}</b>
                {hotel.addr && <p className="muted">{hotel.addr}</p>}
              </div>
              <div className="tr-btn-row">
                <button type="button" className="btn ghost" onClick={() => setHotelSheet(true)}>{t('trip.hotelChange')}</button>
                <button type="button" className="btn danger" onClick={() => { saveHotel(null); setHotel(null); }}>{t('trip.hotelClear')}</button>
              </div>
            </>
          ) : (
            <button type="button" className="btn block" onClick={() => setHotelSheet(true)}>+ {t('city.hotelSet')}</button>
          )}
        </div>

        {/* Home Screen Mode */}
        <div className="section-title"><span>🧭 {t('trip.secMode')}</span></div>
        <div className="tr-card">
          <div className="seg pick">
            <button type="button" aria-pressed={profile.viewMode === 'auto'} onClick={() => setMode('auto')}>{t('trip.modeAuto')}</button>
            <button type="button" aria-pressed={profile.viewMode === 'airport'} onClick={() => setMode('airport')}>{t('trip.modeAirport')}</button>
            <button type="button" aria-pressed={profile.viewMode === 'city'} onClick={() => setMode('city')}>{t('trip.modeCity')}</button>
          </div>
        </div>

        {/* Currency */}
        <div className="section-title"><span>💱 {t('trip.secCurrency')}</span></div>
        <div className="tr-card">
          <div className="tr-chips tr-chips-sm">
            {CURRENCIES.map(c => (
              <button
                key={c}
                type="button"
                className={`tr-chip sm${profile.currency === c ? ' on' : ''}`}
                aria-pressed={profile.currency === c}
                onClick={() => setCurr(c)}
              >
                {FX_FALLBACK[c].symbol} {c}
              </button>
            ))}
          </div>
        </div>

        {/* Airline Terminal Checker (2026) */}
        <div className="section-title"><span>✈️ {t('trip.secAirline')}</span></div>
        <div className="tr-card">
          <div className="tr-airline">
            <Search size={14} aria-hidden />
            <input
              type="text"
              value={airlineQ}
              onChange={e => setAirlineQ(e.target.value)}
              placeholder={t('icn.wf.airlinePh')}
              aria-label={t('icn.wf.airlinePh')}
            />
          </div>
          {matched && (
            <div className="tr-rec-box" style={{ marginTop: 10 }}>
              <strong>{t('icn.wf.airlineMatch', { name: matched.name, code: matched.code, term: matched.terminal })}</strong>
              {matched.note2026 && <div className="muted">{t('icn.ozNote')}</div>}
            </div>
          )}
        </div>

        {/* Language Picker (existing 5-language LangRow) */}
        <div className="tr-card">
          <LangRow />
        </div>

        {/* Links to existing Alerts & Me settings */}
        <div className="section-title"><span>⚙️ {t('trip.secMore')}</span></div>
        <div className="tr-card tr-list-card">
          <Link className="tr-list-row" href="/alerts">
            <span className="tr-ico"><Bell size={18} aria-hidden /></span>
            <div className="grow"><b>{t('trip.openAlerts')}</b></div>
            <ChevronRight size={16} className="muted" aria-hidden />
          </Link>
          <Link className="tr-list-row" href="/me">
            <span className="tr-ico"><Settings size={18} aria-hidden /></span>
            <div className="grow"><b>{t('trip.openMe')}</b></div>
            <ChevronRight size={16} className="muted" aria-hidden />
          </Link>
        </div>
      </div>

      {hotelSheet && (
        <Sheet label={t('city.hotelSet')} onClose={() => setHotelSheet(false)}>
          <h2>🏨 {t('city.hotelSet')}</h2>
          <p className="muted">{t('city.hotelSetDesc')}</p>
          <HomePlaceSearch onPick={p => { saveHotel(p); setHotel(p); setHotelSheet(false); }} />
        </Sheet>
      )}
    </div>
  );
}
