'use client';
// TAYOU v3 3-Slide Visual Storyboard Onboarding (Figma Scenes 01-03):
// Slide 0: ICN 2D Floorplan preview + "No app / No login" toast
// Slide 1: Live Express vs All-Stop break-even savings + 2026 trap tags
// Slide 2: ShowCard + Stop Alert preview + 1-tap Language & Currency + instant start (optional GPS)
import { useEffect, useRef, useState } from 'react';
import { Bell, Check, ChevronLeft, ChevronRight, MapPin, Volume2, Zap } from 'lucide-react';
import { LangChips } from './me/LangSheet.tsx';
import { CURRENCIES, FX_FALLBACK, type CurrencyCode } from '@/lib/travel/icn-data.ts';
import { patchTripProfile, readTripProfile } from '@/lib/travel/trip-profile.ts';
import { LOCAL_CARDS } from '@/lib/i18n/korean-cards.ts';
import { requestCurrentPosition, type GeoError } from '@/lib/use-geo.ts';
import { useT } from '@/lib/i18n/client.tsx';

/** First run only. Re-shown from settings when cleared. */
export const ONBOARDED_KEY = 'tayou.onboarded';

const ONB_STEP_SESSION_KEY = 'tayou.onb.step';
const seen = () => { try { return localStorage.getItem(ONBOARDED_KEY) === '1'; } catch { return true; } };

function readSavedStep(): 0 | 1 | 2 {
  try {
    const v = sessionStorage.getItem(ONB_STEP_SESSION_KEY);
    if (v === '1') return 1;
    if (v === '2') return 2;
  } catch { /* ignore */ }
  return 0;
}

export default function Onboarding() {
  const t = useT();
  const [step, setStep] = useState<0 | 1 | 2 | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [busy, setBusy] = useState(false);
  const [geoErr, setGeoErr] = useState<GeoError | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    if (!seen()) {
      setCurrency(readTripProfile().currency);
      setStep(readSavedStep());
    }
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (step === null) return;
    try { sessionStorage.setItem(ONB_STEP_SESSION_KEY, String(step)); } catch { /* ignore */ }
  }, [step]);

  if (step === null) return null;

  const finish = () => {
    try {
      localStorage.setItem(ONBOARDED_KEY, '1');
      sessionStorage.removeItem(ONB_STEP_SESSION_KEY);
    } catch { /* private mode */ }
    setStep(null);
  };

  const pickCurr = (c: CurrencyCode) => {
    setCurrency(c);
    patchTripProfile({ currency: c });
  };

  const askLocation = async () => {
    setBusy(true);
    setGeoErr(null);
    const res = await requestCurrentPosition();
    if (!mountedRef.current) return;
    setBusy(false);
    if (res.ok) return finish();
    setGeoErr(res.error);
  };

  const taxiSample = LOCAL_CARDS[0];

  return (
    <div className="v3-onb" role="dialog" aria-modal="true" aria-label={t('onb.label')}>
      <div className="v3-onb-top">
        {step > 0 ? (
          <button
            type="button"
            className="v3-onb-back"
            disabled={busy}
            onClick={() => setStep(step === 2 ? 1 : 0)}
            aria-label={t('v3.back')}
          >
            <ChevronLeft size={20} aria-hidden />
          </button>
        ) : <span style={{ width: 38 }} />}
        {step < 2 ? (
          <button type="button" className="v3-onb-skip" onClick={finish}>{t('onb.skip')}</button>
        ) : <span style={{ width: 38 }} />}
      </div>

      <div className="v3-onb-stage">
        {step === 0 && (
          <>
            <div className="v3-onb-mock">
              <div className="v3-onb-mock-head">
                <span className="tr-accent">{t('v3.onb.s1.mapTag')}</span>
                <span className="tr-live-pill live"><span className="live-dot" aria-hidden />{t('tr.liveTag')}</span>
              </div>
              <svg className="v3-onb-svg" viewBox="0 0 320 186" fill="none" aria-hidden>
                <rect width="320" height="186" rx="14" fill="var(--tm-canvas, #e8f1f6)" />
                <path d="M24 58 Q160 16 296 58 L302 96 Q160 62 18 96 Z" fill="var(--tm-baggage, #d6e6f0)" stroke="var(--tm-hall-st, #9eb8c9)" strokeWidth="1.3" />
                <path d="M40 112 Q160 90 280 112 L272 168 Q160 152 48 168 Z" fill="var(--tm-b1, #ffffff)" stroke="var(--accent)" strokeWidth="1.5" strokeOpacity="0.45" />
                <rect x="64" y="38" width="38" height="18" rx="5" fill="var(--tm-hall, #ffffff)" stroke="var(--line)" />
                <rect x="141" y="28" width="38" height="18" rx="5" fill="var(--accent)" />
                <rect x="218" y="38" width="38" height="18" rx="5" fill="var(--tm-hall, #ffffff)" stroke="var(--line)" />
                <path d="M160 48 L160 90 Q160 114 196 126 L232 136" stroke="var(--accent)" strokeWidth="3.5" strokeDasharray="6 4" strokeLinecap="round" />
                <circle cx="160" cy="48" r="9" fill="var(--accent)" fillOpacity="0.24" />
                <circle cx="160" cy="48" r="4.5" fill="var(--accent)" stroke="#fff" strokeWidth="2" />
                <circle cx="234" cy="136" r="8" fill="#2f6fe0" stroke="#fff" strokeWidth="2" />
                <circle cx="92" cy="136" r="6.5" fill="#ff7a2f" stroke="#fff" strokeWidth="2" />
                <circle cx="160" cy="142" r="6.5" fill="#16a34a" stroke="#fff" strokeWidth="2" />
              </svg>
              <div className="v3-onb-mock-head">
                <span className="muted">{t('v3.onb.s1.walk')}</span>
                <strong className="tr-accent">{t('tr.inMin', { n: 6 })}</strong>
              </div>
            </div>
            <div className="v3-onb-toast">
              <Check size={14} color="#3ddcff" aria-hidden />
              <span>{t('v3.onb.s1.toast')}</span>
            </div>
          </>
        )}

        {step === 1 && (
          <div className="v3-onb-mock">
            <div className="v3-onb-mock-head">
              <span>{t('v3.onb.s2.head')}</span>
              <span className="pill on">{t('tr.liveTag')}</span>
            </div>
            <div className="v3-onb-cmp-row">
              <div>
                <span className="tr-badge" style={{ background: '#c2410c' }}>{t('icn.route.express.name')}</span>
                <div className="muted" style={{ marginTop: 4 }}>{t('tr.inMin', { n: 22 })} · {t('icn.dep.ride', { n: 51 })}</div>
              </div>
              <span className="v3-onb-strike">₩13,000</span>
            </div>
            <div className="v3-onb-cmp-row win">
              <div>
                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                  <span className="tr-badge" style={{ background: '#2f6fe0' }}>{t('icn.route.allstop.name')}</span>
                  <span className="v3-tag green">{t('v3.onb.s2.best')}</span>
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>{t('tr.inMin', { n: 4 })} · {t('icn.dep.ride', { n: 66 })}</div>
              </div>
              <span className="v3-onb-win-price">₩4,750</span>
            </div>
            <div className="tr-route-tip amber">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Zap size={14} aria-hidden /> {t('v3.onb.s2.tip')}
              </span>
            </div>
            <div className="tr-chips tr-chips-sm">
              <span className="tr-chip sm">{t('icn.ozNote')}</span>
              <span className="tr-chip sm">{t('hack.climate_return.badge')}</span>
            </div>
          </div>
        )}

        {step === 2 && (
          <>
            <div className="v3-onb-darkcard">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, fontWeight: 800, color: '#3ddcff' }}>{t('v3.show.catTaxi')}</span>
                <span className="v3-tag teal" style={{ gap: 4 }}>
                  <Volume2 size={12} aria-hidden /> TTS
                </span>
              </div>
              <strong lang="ko">{taxiSample.korean}</strong>
              <span style={{ fontSize: 11.5, color: '#959ba6' }}>{taxiSample.roman}</span>
            </div>

            <div className="v3-onb-alertbar">
              <Bell size={18} className="tr-accent" aria-hidden />
              <span>{t('v3.onb.s3.alert')}</span>
            </div>

            <div className="v3-onb-pref">
              <span className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>{t('v3.onb.s3.pref')}</span>
              <LangChips />
              <div className="tr-chips tr-chips-sm" style={{ flexWrap: 'wrap' }}>
                {CURRENCIES.map(c => (
                  <button
                    key={c}
                    type="button"
                    className={`tr-chip sm${currency === c ? ' on' : ''}`}
                    aria-pressed={currency === c}
                    onClick={() => pickCurr(c)}
                  >
                    {FX_FALLBACK[c].symbol} {c}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="v3-onb-sheet">
        <h2>{t(step === 0 ? 'v3.onb.s1.t' : step === 1 ? 'v3.onb.s2.t' : 'v3.onb.s3.t')}</h2>
        <p>{t(step === 0 ? 'v3.onb.s1.d' : step === 1 ? 'v3.onb.s2.d' : 'v3.onb.s3.d')}</p>

        {step < 2 ? (
          <div className="v3-onb-foot">
            <div className="v3-onb-dots" aria-hidden>
              <i className={step === 0 ? 'on' : ''} />
              <i className={step === 1 ? 'on' : ''} />
              <i />
            </div>
            <button
              type="button"
              className="v3-onb-next"
              onClick={() => setStep(step === 0 ? 1 : 2)}
              aria-label={t('v3.onb.next')}
            >
              <ChevronRight size={24} aria-hidden />
            </button>
          </div>
        ) : (
          <>
            {geoErr && <p className="tr-geo-err" role="status">{t(`geo.err.${geoErr}`)}</p>}
            <button type="button" className="btn block" onClick={finish} disabled={busy}>
              {t('v3.onb.s3.cta')}
            </button>
            <button type="button" className="link-btn tr-gps-retry" onClick={askLocation} disabled={busy}>
              <MapPin size={14} aria-hidden /> {busy ? t('onb.locBusy') : geoErr ? t('geo.retry') : t('v3.onb.s3.gps')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
