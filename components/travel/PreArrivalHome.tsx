'use client';
// TAYOU v3 Scene 04: Pre-Arrival 10-Second Korea Entry Simulator.
// Turns abroad visitors (Reels/Threads/Reddit traffic before boarding) into instant bookmarks
// by generating a personalized terminal + airport escape + transit card plan without login.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Check, ChevronRight, ExternalLink, MapPin, Search, Share2 } from 'lucide-react';
import { skySvg } from '@/lib/sky-svg.ts';
import type { TerminalId } from '@/lib/travel/geo-zone.ts';
import {
  convertFromKrw,
  formatKrw,
  matchAirline,
  OFFICIAL_LINKS,
  type CurrencyCode,
} from '@/lib/travel/icn-data.ts';
import {
  AIRPORT_AREA_IDS,
  AIRPORT_AREAS,
  calculateEsimPick,
  calculateTransitPick,
  clampStayDays,
  copyTextToClipboard,
  type AirportAreaId,
} from '@/lib/travel/v3-plan.ts';
import type { GeoError } from '@/lib/use-geo.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

export default function PreArrivalHome({
  currency,
  stayDays,
  targetArea,
  airlineCode,
  terminalOverride,
  geoError = null,
  geoLoading = false,
  onUpdateSim,
  onPickAirport,
  onPickCity,
  onRetryGps,
}: {
  currency: CurrencyCode;
  stayDays: number;
  targetArea: AirportAreaId;
  airlineCode: string | null;
  terminalOverride: TerminalId | null;
  geoError?: GeoError | null;
  geoLoading?: boolean;
  onUpdateSim: (patch: { stayDays?: number; targetArea?: AirportAreaId; airlineCode?: string | null; terminalOverride?: TerminalId | null }) => void;
  onPickAirport: () => void;
  onPickCity: () => void;
  onRetryGps: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const svg = useMemo(() => skySvg('dawn', 'clear'), []);

  const [airlineQ, setAirlineQ] = useState(airlineCode ?? '');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevAirlineCodeRef = useRef<string | null>(airlineCode);

  useEffect(() => {
    if (prevAirlineCodeRef.current !== airlineCode) {
      prevAirlineCodeRef.current = airlineCode;
      setAirlineQ(airlineCode ?? '');
    }
  }, [airlineCode]);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const matched = useMemo(() => matchAirline(airlineQ), [airlineQ]);
  const terminal: TerminalId = matched?.terminal ?? terminalOverride ?? 'T2';
  const days = clampStayDays(stayDays);
  const areaSpec = AIRPORT_AREAS[targetArea];
  const areaName = t(`v3.area.${targetArea}` as Key);

  const transitPick = useMemo(
    () => calculateTransitPick({ days, intensity: 'seoul', os: 'ios', visaOnly: false, terminal }),
    [days, terminal],
  );
  const esimPick = useMemo(() => calculateEsimPick(days, 'normal'), [days]);

  const rideMin = areaSpec.bestRideMin[terminal];
  const rideFare = areaSpec.bestFareKrw[terminal];
  const coachText = t(`v3.area.coach.${targetArea}` as Key, {
    min: rideMin,
    fare: formatKrw(rideFare),
    gate: areaSpec.busGate[terminal],
  });

  const transitTitle = t(`v3.calc.combo.${transitPick.kind}` as Key, {
    cdays: transitPick.climateDays ?? 3,
  });
  const transitSub = t(`v3.calc.c3.${transitPick.kind}` as Key, {
    cdays: transitPick.climateDays ?? 3,
    cprice: formatKrw(transitPick.climatePriceKrw),
  });

  const handleAirlineChange = (val: string) => {
    setAirlineQ(val);
    const hit = matchAirline(val);
    if (hit) {
      prevAirlineCodeRef.current = hit.code;
      onUpdateSim({ airlineCode: hit.code, terminalOverride: hit.terminal });
    } else if (!val.trim()) {
      prevAirlineCodeRef.current = null;
      onUpdateSim({ airlineCode: null });
    }
  };

  const handleShare = async () => {
    const headline = t('v3.pre.planHead', { term: terminal, area: areaName, days });
    const summary = `${headline}\n- ${coachText}\n- ${transitTitle} (${formatKrw(transitPick.totalKrw)})\nhttps://tayou.co.kr`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: headline, text: summary, url: 'https://tayou.co.kr' });
        return;
      }
    } catch {
      /* user cancelled share sheet */
      return;
    }
    const ok = await copyTextToClipboard(summary);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div className="page tr-page">
      <header className="hh tr-sky sky-dawn">
        <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="hh-top">
          <span className="hh-logo" aria-label="TAYOU">TA Y<em>O</em>U</span>
          <span className="tr-mode-pill static">{lang.toUpperCase()} · {currency}</span>
        </div>
        <div className="hh-hello tr-hello">
          <div className="tr-status-chip static"><span>✈️ {t('pre.badge')}</span></div>
          <h1>{t('pre.title')}</h1>
          <p className="tr-pre-sub">{t('v3.pre.sub')}</p>
        </div>
      </header>

      <div className="tr-body">
        {geoError && (
          <div className="tr-geo-err" role="status">
            <AlertCircle size={16} aria-hidden />
            <span>{t(`geo.err.${geoError}`)}</span>
          </div>
        )}

        {/* 10-Second Interactive Arrival Simulator */}
        <section className="tr-hero" aria-label={t('v3.pre.simTitle')}>
          <div className="tr-hero-top">
            <b style={{ fontSize: 15 }}>{t('v3.pre.simTitle')}</b>
            <span className="pill on">{t('v3.pre.noLogin')}</span>
          </div>

          <div className="tr-adv-row">
            <span className="tr-label">{t('v3.pre.step1')}</span>
            <div className="tr-airline">
              <Search size={14} aria-hidden />
              <input
                type="text"
                value={airlineQ}
                onChange={e => handleAirlineChange(e.target.value)}
                placeholder={t('icn.wf.airlinePh')}
                aria-label={t('icn.wf.airlinePh')}
              />
            </div>
            {matched && (
              <div className="v3-area-coach">
                <Check size={14} aria-hidden />
                <span>
                  {t('icn.wf.airlineMatch', { name: matched.name, code: matched.code, term: matched.terminal })}
                  {matched.note2026 ? ` · ${t('icn.ozNote')}` : ''}
                </span>
              </div>
            )}
          </div>

          <div className="tr-adv-row">
            <span className="tr-label">{t('v3.pre.step2')}</span>
            <div className="tr-chips tr-chips-sm" role="group" aria-label={t('v3.pre.step2')}>
              {AIRPORT_AREA_IDS.map(id => (
                <button
                  key={id}
                  type="button"
                  className={`tr-chip sm${targetArea === id ? ' on' : ''}`}
                  aria-pressed={targetArea === id}
                  onClick={() => onUpdateSim({ targetArea: id })}
                >
                  {t(`v3.area.${id}` as Key)}
                </button>
              ))}
            </div>
          </div>

          <div className="v3-stepper-row">
            <span style={{ fontSize: 13, fontWeight: 700 }}>{t('v3.pre.step3')}</span>
            <div className="v3-stepper">
              <button
                type="button"
                aria-label={`${t('v3.pre.step3')} -1`}
                disabled={days <= 1}
                onClick={() => onUpdateSim({ stayDays: clampStayDays(days - 1) })}
              >
                −
              </button>
              <strong>{t('v3.pre.daysUnit', { n: days })}</strong>
              <button
                type="button"
                aria-label={`${t('v3.pre.step3')} +1`}
                disabled={days >= 30}
                onClick={() => onUpdateSim({ stayDays: clampStayDays(days + 1) })}
              >
                +
              </button>
            </div>
          </div>
        </section>

        {/* Instantly Generated Personalized Arrival Plan Card */}
        <section className="tr-card v3-plan-card" aria-label={t('v3.pre.planBadge')}>
          <div className="v3-plan-head">
            <span className="v3-tag teal">{t('v3.pre.planBadge')}</span>
            <span className="v3-verified">{t('v3.pre.verified')}</span>
          </div>
          <h2 className="v3-plan-title">{t('v3.pre.planHead', { term: terminal, area: areaName, days })}</h2>

          <div className="v3-plan-rows">
            <div className="v3-plan-row">
              <span className="v3-tag blue">{t('v3.pre.rowEscape')}</span>
              <div className="grow">
                <b>{t('icn.dep.ride', { n: rideMin })} · {formatKrw(rideFare)} (~{convertFromKrw(rideFare, currency)})</b>
                <span className="muted">{coachText}</span>
              </div>
            </div>
            <div className="v3-plan-row">
              <span className="v3-tag green">{t('v3.pre.rowCard')}</span>
              <div className="grow">
                <b>
                  {transitTitle} · {formatKrw(transitPick.totalKrw)}
                  {transitPick.savedKrw > 0 ? ` (${t('v3.calc.saveBadge', { saved: formatKrw(transitPick.savedKrw) })})` : ''}
                </b>
                <span className="muted">{transitSub}</span>
              </div>
            </div>
            <div className="v3-plan-row">
              <span className="v3-tag orange">{t('v3.pre.rowEntry')}</span>
              <div className="grow">
                <b>{t('v3.pre.entryTitle')}</b>
                <span className="muted">{t('v3.pre.entrySub')}</span>
              </div>
            </div>
          </div>

          <div className="tr-btn-row">
            <button type="button" className="btn" onClick={onPickAirport}>
              ✈️ {t('v3.pre.previewIcn')}
            </button>
            <button type="button" className="btn ghost" onClick={handleShare} style={{ flex: '0 0 auto' }}>
              <Share2 size={14} aria-hidden /> {copied ? t('v3.pre.copied') : t('v3.pre.share')}
            </button>
          </div>
        </section>

        {/* Before You Fly D-3 Checklist */}
        <div className="section-title"><span>{t('pre.listTitle')}</span></div>
        <div className="tr-card tr-list-card">
          <a className="tr-list-row" href={OFFICIAL_LINKS.eArrival} target="_blank" rel="noopener noreferrer">
            <span className="tr-step-num">1</span>
            <div className="grow"><b>{t('pre.i1.t')}</b><span className="muted">{t('pre.i1.s')}</span></div>
            <ExternalLink size={15} className="muted" aria-hidden />
          </a>
          <Link className="tr-list-row" href="/kit#esim">
            <span className="tr-step-num">2</span>
            <div className="grow">
              <b>{t('v3.pre.esimRowTitle', { days })}</b>
              <span className="muted">{t('v3.pre.esimRowSub', { day: esimPick.perDayUsd.toFixed(2) })}</span>
            </div>
            <ChevronRight size={16} className="tr-accent" aria-hidden />
          </Link>
          <Link className="tr-list-row" href="/trip">
            <span className="tr-step-num">3</span>
            <div className="grow"><b>{t('pre.i3.t')}</b><span className="muted">{t('pre.i3.s')}</span></div>
            <ChevronRight size={16} className="tr-accent" aria-hidden />
          </Link>
        </div>

        {/* City Preview & GPS Retry */}
        <button type="button" className="tr-card tr-list-row" style={{ padding: '13px 16px' }} onClick={onPickCity}>
          <div className="grow"><b className="tr-accent">🏙️ {t('v3.pre.cityLink')}</b></div>
          <ChevronRight size={18} className="tr-accent" aria-hidden />
        </button>

        <button type="button" className="link-btn tr-gps-retry" onClick={onRetryGps} disabled={geoLoading}>
          <MapPin size={14} aria-hidden /> {geoLoading ? t('geo.locating') : geoError ? t('geo.retry') : t('pre.retryGps')}
        </button>
      </div>
    </div>
  );
}
