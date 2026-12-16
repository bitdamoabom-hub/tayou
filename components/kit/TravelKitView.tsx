'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Copy,
  Maximize2,
  Phone,
  Square,
  Volume2,
  Wifi,
} from 'lucide-react';
import SkyHeader from '../SkyHeader.tsx';
import ShowCard, { type ShowCardData } from '../ShowCard.tsx';
import TransitCardCompare from '../travel/TransitCardCompare.tsx';
import TravelHacksStrip from '../travel/TravelHacksStrip.tsx';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';
import {
  HOTEL_TAXI_PREFIX_KO,
  LOCAL_CARDS,
  QUICK_MODIFIERS,
  type LocalCard,
} from '@/lib/i18n/korean-cards.ts';
import {
  CURRENCIES,
  convertFromKrw,
  formatKrw,
  FX_FALLBACK,
  OFFICIAL_LINKS,
  type CurrencyCode,
} from '@/lib/travel/icn-data.ts';
import {
  patchTripProfile,
  readHotel,
  readTripProfile,
  subscribeTripProfile,
} from '@/lib/travel/trip-profile.ts';
import {
  calculateEsimPick,
  calculateTransitPick,
  clampStayDays,
  copyTextToClipboard,
  estimateTaxRefund,
  type EsimUsage,
  type PhoneOs,
  type TravelIntensity,
} from '@/lib/travel/v3-plan.ts';
import type { TerminalId } from '@/lib/travel/geo-zone.ts';
import type { HomePlace } from '@/lib/prefs.ts';

type KitTab = 'cards' | 'esim' | 'fx' | 'korean';
type PhraseCat = 'all' | LocalCard['category'];

const PRESET_KRW = [5000, 15000, 30000, 50000, 100000];
const HANGUL_RE = /[\uAC00-\uD7A3]/;

function tabFromHash(hash: string): KitTab | null {
  const h = hash.replace(/^#/, '').toLowerCase();
  if (h === 'cards' || h === 'esim' || h === 'fx' || h === 'korean') return h;
  return null;
}

export default function TravelKitView() {
  const t = useT();
  const lang = useLang();

  const [activeTab, setActiveTab] = useState<KitTab>('cards');
  const [hotel, setHotel] = useState<HomePlace | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [terminal, setTerminal] = useState<TerminalId>('T2');

  // Shared 3-second calculator state
  const [stayDays, setStayDays] = useState<number>(4);
  const [intensity, setIntensity] = useState<TravelIntensity>('seoul');
  const [phoneOs, setPhoneOs] = useState<PhoneOs>('ios');
  const [visaOnly, setVisaOnly] = useState(false);
  const [esimUsage, setEsimUsage] = useState<EsimUsage>('normal');

  // FX + Tax Refund calculator
  const [krwInput, setKrwInput] = useState('35000');

  // Inline ShowCard hero + TTS + Quick Phrase Composer
  const [selectedCardId, setSelectedCardId] = useState<string>('hotel');
  const [phraseCat, setPhraseCat] = useState<PhraseCat>('all');
  const [modifierIds, setModifierIds] = useState<string[]>([]);
  const [canSpeak, setCanSpeak] = useState(false);
  const [speakingHero, setSpeakingHero] = useState(false);
  const [copiedHero, setCopiedHero] = useState(false);
  const [showCard, setShowCard] = useState<ShowCardData | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechGenRef = useRef(0);

  const stopHeroSpeech = () => {
    speechGenRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    setSpeakingHero(false);
  };

  useEffect(() => {
    const syncState = (initial = false) => {
      const h = readHotel();
      const prof = readTripProfile();
      setHotel(h);
      setCurrency(prof.currency);
      setStayDays(clampStayDays(prof.stayDays));
      if (prof.terminalOverride) setTerminal(prof.terminalOverride);
      if (initial && !h) setSelectedCardId(LOCAL_CARDS[0].id);
    };
    syncState(true);

    setCanSpeak(
      typeof window !== 'undefined'
      && 'speechSynthesis' in window
      && typeof SpeechSynthesisUtterance !== 'undefined',
    );

    const syncHash = () => {
      if (typeof window === 'undefined') return;
      const hash = window.location.hash;
      const parsed = tabFromHash(hash);
      if (parsed) {
        stopHeroSpeech();
        setActiveTab(parsed);
      } else if (hash === '#help' || hash === '#hacks') {
        const el = document.getElementById(hash.slice(1));
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    const unsub = subscribeTripProfile(() => syncState(false));
    return () => {
      unsub();
      window.removeEventListener('hashchange', syncHash);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      speechGenRef.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
      }
    };
  }, []);

  const updateStayDays = (delta: number) => {
    const next = clampStayDays(stayDays + delta);
    setStayDays(next);
    patchTripProfile({ stayDays: next });
  };

  const pickCurrency = (c: CurrencyCode) => {
    setCurrency(c);
    patchTripProfile({ currency: c });
  };

  const switchTab = (tab: KitTab) => {
    stopHeroSpeech();
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      try { window.history.replaceState(window.history.state, '', `#${tab}`); } catch { /* ignore */ }
    }
  };

  const transitPick = useMemo(
    () => calculateTransitPick({ days: stayDays, intensity, os: phoneOs, visaOnly, terminal }),
    [stayDays, intensity, phoneOs, visaOnly, terminal],
  );

  const esimPick = useMemo(
    () => calculateEsimPick(stayDays, esimUsage),
    [stayDays, esimUsage],
  );

  const rawNum = Number(krwInput.slice(0, 12).replace(/[^\d]/g, ''));
  const krwVal = Number.isFinite(rawNum) ? Math.min(999_999_999_999, Math.max(0, rawNum)) : 0;
  const taxEstimate = useMemo(() => estimateTaxRefund(krwVal), [krwVal]);

  const activeLocalCard = useMemo(
    () => LOCAL_CARDS.find(c => c.id === selectedCardId) ?? LOCAL_CARDS[0],
    [selectedCardId],
  );

  const isHotelHero = selectedCardId === 'hotel' && !!hotel;
  const activeModifiers = useMemo(
    () => QUICK_MODIFIERS.filter(m => modifierIds.includes(m.id)),
    [modifierIds],
  );

  const heroCardData: ShowCardData = useMemo(() => {
    const modKo = activeModifiers.map(m => m.korean).join(' ');
    const modRoman = activeModifiers.map(m => m.roman).join(' ');
    if (isHotelHero && hotel) {
      const baseKo = hotel.addr || hotel.name;
      return {
        prompt: HOTEL_TAXI_PREFIX_KO,
        ko: modKo ? `${baseKo}\n${modKo}` : baseKo,
        sub: modRoman ? `${hotel.name} · ${modRoman}` : hotel.name,
      };
    }
    return {
      ko: modKo ? `${activeLocalCard.korean} ${modKo}` : activeLocalCard.korean,
      sub: modRoman
        ? `${activeLocalCard.roman} ${modRoman} · ${activeLocalCard.title[lang]}`
        : `${activeLocalCard.roman} · ${activeLocalCard.title[lang]}`,
    };
  }, [isHotelHero, hotel, activeLocalCard, activeModifiers, lang]);

  const filteredCards = useMemo(
    () => (phraseCat === 'all' ? LOCAL_CARDS : LOCAL_CARDS.filter(c => c.category === phraseCat)),
    [phraseCat],
  );

  const selectPhrase = (id: string) => {
    stopHeroSpeech();
    setSelectedCardId(id);
  };

  const toggleModifier = (id: string) => {
    stopHeroSpeech();
    setModifierIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const openFullShowCard = (data: ShowCardData) => {
    stopHeroSpeech();
    setShowCard(data);
  };

  const speakHero = () => {
    if (!canSpeak) return;
    if (speakingHero) {
      stopHeroSpeech();
      return;
    }
    const gen = ++speechGenRef.current;
    try {
      window.speechSynthesis.cancel();
      const text = heroCardData.prompt && HANGUL_RE.test(heroCardData.prompt)
        ? `${heroCardData.prompt} ${heroCardData.ko}`
        : heroCardData.ko;
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'ko-KR';
      utt.rate = 0.92;
      utt.onend = () => { if (speechGenRef.current === gen) setSpeakingHero(false); };
      utt.onerror = () => { if (speechGenRef.current === gen) setSpeakingHero(false); };
      setSpeakingHero(true);
      window.speechSynthesis.speak(utt);
    } catch {
      if (speechGenRef.current === gen) setSpeakingHero(false);
    }
  };

  const copyHero = async () => {
    const text = heroCardData.prompt ? `${heroCardData.prompt}\n${heroCardData.ko}` : heroCardData.ko;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedHero(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedHero(false), 1800);
    }
  };

  const openAirportMap = () => {
    patchTripProfile({ viewMode: 'airport' });
  };

  const cdays = transitPick.climateDays ?? 3;
  const comboTitle = t(`v3.calc.combo.${transitPick.kind}` as Key, { cdays });
  const bullet1 = t(`v3.calc.c1.${transitPick.kind}` as Key, { cdays });
  const bullet2 = t(`v3.calc.c2.${transitPick.kind}` as Key, { cdays, cprice: formatKrw(transitPick.climatePriceKrw) });
  const bullet3 = t(`v3.calc.c3.${transitPick.kind}` as Key, { cdays });

  return (
    <div className="page tr-page">
      <SkyHeader>
        <h1>{t('kit.pageTitle')}</h1>
        <p>{t('kit.pageSub')}</p>
        <div className="v3-kit-tabs" role="tablist" aria-label={t('kit.pageTitle')}>
          {([
            ['cards', t('v3.kit.tabCard')],
            ['esim', t('v3.kit.tabEsim')],
            ['fx', t('v3.kit.tabFx')],
            ['korean', t('v3.kit.tabKo')],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={activeTab === id ? 'on' : ''}
              onClick={() => switchTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </SkyHeader>

      <div className="tr-sub-body">
        {/* TAB 1: 3-Second Korea Transit Card Calculator (Scene 09) */}
        {activeTab === 'cards' && (
          <section id="cards" className="tr-sec">
            <div className="tr-card tr-advisor">
              <div className="v3-stepper-row">
                <div>
                  <b style={{ display: 'block', fontSize: 13.5 }}>{t('v3.calc.daysTitle')}</b>
                  <span className="muted" style={{ fontSize: 11.5 }}>{t('v3.calc.daysSub')}</span>
                </div>
                <div className="v3-stepper">
                  <button
                    type="button"
                    aria-label={`${t('v3.calc.daysTitle')} -1`}
                    disabled={stayDays <= 1}
                    onClick={() => updateStayDays(-1)}
                  >
                    −
                  </button>
                  <strong>{t('v3.pre.daysUnit', { n: stayDays })}</strong>
                  <button
                    type="button"
                    aria-label={`${t('v3.calc.daysTitle')} +1`}
                    disabled={stayDays >= 30}
                    onClick={() => updateStayDays(1)}
                  >
                    +
                  </button>
                </div>
              </div>

              <span className="tr-label">{t('v3.calc.intTitle')}</span>
              <div className="v3-int3">
                {([
                  ['light', t('v3.calc.intLight'), t('v3.calc.intLightSub')],
                  ['seoul', t('v3.calc.intSeoul'), t('v3.calc.intSeoulSub')],
                  ['nationwide', t('v3.calc.intNation'), t('v3.calc.intNationSub')],
                ] as const).map(([key, title, sub]) => (
                  <button
                    key={key}
                    type="button"
                    className={`v3-int-btn${intensity === key ? ' on' : ''}`}
                    aria-pressed={intensity === key}
                    onClick={() => setIntensity(key)}
                  >
                    <b>{title}</b>
                    <span>{sub}</span>
                  </button>
                ))}
              </div>

              <div className="tr-adv-row">
                <span className="muted">{t('kit.osLabel')}</span>
                <div className="seg pick">
                  <button type="button" aria-pressed={phoneOs === 'ios'} onClick={() => setPhoneOs('ios')}>
                    iPhone (iOS)
                  </button>
                  <button type="button" aria-pressed={phoneOs === 'android'} onClick={() => setPhoneOs('android')}>
                    Android
                  </button>
                </div>
              </div>

              {phoneOs === 'ios' && (
                <label className="tr-check-line">
                  <input type="checkbox" checked={visaOnly} onChange={e => setVisaOnly(e.target.checked)} />
                  <span>{t('kit.visaOnly')}</span>
                </label>
              )}
            </div>

            <div className="section-title" style={{ marginTop: 2 }}>
              <span>{t('v3.calc.bestHead')}</span>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>
                {t('v3.calc.estSummary', {
                  rides: transitPick.estRides,
                  base: formatKrw(transitPick.baselineKrw),
                })}
              </span>
            </div>

            <div className="tr-card v3-ourpick">
              <div className="v3-ourpick-top">
                <div style={{ minWidth: 0 }}>
                  <span className="v3-tag teal">
                    {transitPick.savedKrw > 0
                      ? t('v3.calc.saveBadge', { saved: formatKrw(transitPick.savedKrw) })
                      : t('v3.calc.ourPick')}
                  </span>
                  <h2 style={{ margin: '8px 0 0', fontSize: 16.5, fontWeight: 800, lineHeight: 1.3 }}>
                    {comboTitle}
                  </h2>
                </div>
                <div className="v3-ourpick-price">
                  <strong>{formatKrw(transitPick.totalKrw)}</strong>
                  <span>
                    {t('v3.calc.perDay', {
                      day: formatKrw(transitPick.perDayKrw),
                      fx: convertFromKrw(transitPick.perDayKrw, currency),
                    })}
                  </span>
                </div>
              </div>

              <ul className="v3-chk-list">
                <li><CheckCircle2 size={15} aria-hidden /><span>{bullet1}</span></li>
                <li><CheckCircle2 size={15} aria-hidden /><span>{bullet2}</span></li>
                <li><CheckCircle2 size={15} aria-hidden /><span>{bullet3}</span></li>
              </ul>

              {transitPick.visaWarning && (
                <div className="tr-rec-box" role="status">
                  <strong>ℹ️ {t('kit.rec.appleVisa')}</strong>
                </div>
              )}

              <div className="tr-warn-strip">⚠️ {t('kit.cardTrap')}</div>

              <Link className="btn block" href="/" onClick={openAirportMap}>
                {t('v3.calc.mapCta')}
              </Link>
            </div>

            <div className="tr-card" style={{ marginTop: 4 }}>
              <div className="tr-label" style={{ marginBottom: 8 }}>💳 {t('tcard.title')}</div>
              <TransitCardCompare />
            </div>
          </section>
        )}

        {/* TAB 2: Companion Korea 5G eSIM 3-Second Calculator (Scene 09) */}
        {activeTab === 'esim' && (
          <section id="esim" className="tr-sec">
            <div className="tr-card tr-advisor">
              <div className="v3-stepper-row">
                <div>
                  <b style={{ display: 'block', fontSize: 13.5 }}>{t('v3.calc.daysTitle')}</b>
                  <span className="muted" style={{ fontSize: 11.5 }}>{t('v3.calc.daysSub')}</span>
                </div>
                <div className="v3-stepper">
                  <button
                    type="button"
                    aria-label={`${t('v3.calc.daysTitle')} -1`}
                    disabled={stayDays <= 1}
                    onClick={() => updateStayDays(-1)}
                  >
                    −
                  </button>
                  <strong>{t('v3.pre.daysUnit', { n: stayDays })}</strong>
                  <button
                    type="button"
                    aria-label={`${t('v3.calc.daysTitle')} +1`}
                    disabled={stayDays >= 30}
                    onClick={() => updateStayDays(1)}
                  >
                    +
                  </button>
                </div>
              </div>

              <span className="tr-label">{t('v3.esim.title')}</span>
              <div className="v3-int3">
                {([
                  ['light', t('v3.esim.light'), t('v3.esim.lightSub')],
                  ['normal', t('v3.esim.normal'), t('v3.esim.normalSub')],
                  ['heavy', t('v3.esim.heavy'), t('v3.esim.heavySub')],
                ] as const).map(([key, title, sub]) => (
                  <button
                    key={key}
                    type="button"
                    className={`v3-int-btn${esimUsage === key ? ' on' : ''}`}
                    aria-pressed={esimUsage === key}
                    onClick={() => setEsimUsage(key)}
                  >
                    <b>{title}</b>
                    <span>{sub}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="section-title" style={{ marginTop: 2 }}>
              <span><Wifi size={15} style={{ verticalAlign: -2, marginRight: 5 }} aria-hidden />{t('v3.esim.need', { gb: esimPick.neededGb })}</span>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>{esimPick.carrier}</span>
            </div>

            <div className="tr-card v3-ourpick">
              <div className="v3-ourpick-top">
                <div style={{ minWidth: 0 }}>
                  <span className="v3-tag teal">{t('v3.calc.ourPick')}</span>
                  <h2 style={{ margin: '8px 0 4px', fontSize: 16.5, fontWeight: 800, lineHeight: 1.3 }}>
                    {t('v3.esim.planName', {
                      plan: esimPick.planGb === 'unlimited' ? t('v3.esim.unlimited') : `${esimPick.planGb} GB`,
                      days: esimPick.planDays,
                    })}
                  </h2>
                  <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                    {t('v3.esim.sub', { carrier: esimPick.carrier })}
                  </p>
                </div>
                <div className="v3-ourpick-price">
                  <strong>${esimPick.priceUsd.toFixed(2)}</strong>
                  <span>{t('v3.esim.perDay', { day: esimPick.perDayUsd.toFixed(2) })}</span>
                  <small className="muted" style={{ display: 'block', fontSize: 11 }}>
                    ≈ {formatKrw(esimPick.priceKrw)}
                  </small>
                </div>
              </div>

              <Link className="btn block" href="/" onClick={openAirportMap}>
                {t('v3.esim.cta')}
              </Link>
            </div>
          </section>
        )}

        {/* TAB 3: Quick Won + Instant Tax Refund Calculator */}
        {activeTab === 'fx' && (
          <section id="fx" className="tr-sec">
            <div className="tr-card tr-fx-card">
              <div className="tr-chips tr-chips-sm">
                {CURRENCIES.map(c => (
                  <button
                    key={c}
                    type="button"
                    className={`tr-chip sm${currency === c ? ' on' : ''}`}
                    aria-pressed={currency === c}
                    onClick={() => pickCurrency(c)}
                  >
                    {FX_FALLBACK[c].symbol} {c}
                  </button>
                ))}
              </div>
              <label className="tr-fx-label">
                <span>{t('kit.fxInputLabel')}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  value={krwInput}
                  onChange={e => setKrwInput(e.target.value.replace(/[^\d]/g, '').slice(0, 12))}
                />
              </label>
              <div className="tr-chips tr-chips-sm">
                {PRESET_KRW.map(v => (
                  <button key={v} type="button" className="tr-chip sm" onClick={() => setKrwInput(String(v))}>
                    {formatKrw(v)}
                  </button>
                ))}
              </div>
              <div className="tr-fx-out">
                <span>{formatKrw(krwVal)}</span>
                <strong>≈ {convertFromKrw(krwVal, currency)}</strong>
              </div>

              <div className={`v3-tax-box${taxEstimate.eligible ? '' : ' pending'}`}>
                <b>🧾 {t('v3.tax.title')}</b>
                <span>
                  {taxEstimate.eligible
                    ? t('v3.tax.eligible', {
                      refund: formatKrw(taxEstimate.refundKrw),
                      net: formatKrw(taxEstimate.netKrw),
                      fx: convertFromKrw(taxEstimate.netKrw, currency),
                    })
                    : t('v3.tax.needMore', { more: formatKrw(taxEstimate.shortfallKrw) })}
                </span>
              </div>

              <p className="muted" style={{ margin: 0 }}>{t('kit.fxNote')}</p>
            </div>
          </section>
        )}

        {/* TAB 4: ShowCard Hero + Korean TTS + Quick Phrase Composer (Scene 10) */}
        {activeTab === 'korean' && (
          <section id="korean" className="tr-sec">
            {/* Giant High-Contrast Inline ShowCard Hero */}
            <div className="v3-ink-card">
              <div className="v3-ink-top">
                <span className="v3-tag teal">
                  {isHotelHero
                    ? `🏨 ${t('v3.show.hotelLinked')}`
                    : `${activeLocalCard.icon} ${activeLocalCard.title[lang]}`}
                </span>
                <span className="v3-bento-saved">{t('v3.show.offline')}</span>
              </div>

              {heroCardData.prompt && (
                <p className="v3-ink-prompt" lang="ko">{heroCardData.prompt}</p>
              )}
              <div className="v3-ink-ko" lang="ko" style={{ whiteSpace: 'pre-line' }}>
                {heroCardData.ko}
              </div>
              {heroCardData.sub && <p className="v3-ink-sub">{heroCardData.sub}</p>}

              <div className="v3-ink-acts">
                {canSpeak && (
                  <button
                    type="button"
                    className={`v3-tts-btn${speakingHero ? ' speaking' : ''}`}
                    onClick={speakHero}
                  >
                    {speakingHero
                      ? <Square size={15} fill="currentColor" aria-hidden />
                      : <Volume2 size={16} aria-hidden />}
                    <span>{speakingHero ? t('v3.show.speaking') : t('v3.show.speak')}</span>
                  </button>
                )}
                <button type="button" className="v3-copy-btn" onClick={copyHero}>
                  {copiedHero ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
                  <span>{copiedHero ? t('v3.show.copied') : t('v3.show.copy')}</span>
                </button>
                <button
                  type="button"
                  className="v3-copy-btn"
                  onClick={() => openFullShowCard(heroCardData)}
                >
                  <Maximize2 size={14} aria-hidden />
                  <span>{t('v3.show.fullscreen')}</span>
                </button>
              </div>
            </div>

            {/* Quick Phrase Modifiers (1 person / 2 people / 3 people / Takeout) */}
            <div className="tr-chips tr-chips-sm">
              {QUICK_MODIFIERS.map(mod => {
                const on = modifierIds.includes(mod.id);
                return (
                  <button
                    key={mod.id}
                    type="button"
                    className={`tr-chip sm${on ? ' on' : ''}`}
                    aria-pressed={on}
                    onClick={() => toggleModifier(mod.id)}
                  >
                    + {mod.label[lang]}
                  </button>
                );
              })}
            </div>

            <div className="section-title">
              <span>🗣️ {t('v3.show.composerTitle')}</span>
            </div>

            {/* Category Filter Chips */}
            <div className="tr-chips tr-chips-sm">
              {([
                ['all', t('v3.show.catAll')],
                ['taxi', t('v3.show.catTaxi')],
                ['food', t('v3.show.catFood')],
                ['transit', t('v3.show.catTransit')],
                ['help', t('v3.show.catHelp')],
              ] as const).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  className={`tr-chip sm${phraseCat === cat ? ' on' : ''}`}
                  aria-pressed={phraseCat === cat}
                  onClick={() => setPhraseCat(cat)}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Saved Hotel Taxi Card Quick Selector */}
            {(phraseCat === 'all' || phraseCat === 'taxi') && (
              hotel ? (
                <button
                  type="button"
                  className={`tr-card tr-hotel-show${isHotelHero ? ' on' : ''}`}
                  style={isHotelHero ? { borderColor: 'var(--accent)' } : undefined}
                  onClick={() => {
                    if (isHotelHero) {
                      openFullShowCard(heroCardData);
                    } else {
                      selectPhrase('hotel');
                    }
                  }}
                >
                  <div className="grow">
                    <span className="pill on">🏨 {t('kit.myHotelCard')}</span>
                    <div className="tr-ko-preview" lang="ko">{hotel.addr || hotel.name}</div>
                    <span className="muted">{hotel.name} · {t('kit.tapExpand')}</span>
                  </div>
                  <Maximize2 size={18} className="tr-accent" aria-hidden />
                </button>
              ) : (
                <Link className="tr-card tr-teaser" href="/trip">
                  <b>🏨 {t('kit.myHotelCard')}</b>
                  <p className="muted">{t('kit.setHotelFirst')}</p>
                </Link>
              )
            )}

            {/* 2-Column Phrase Cards */}
            <div className="v3-phrase-grid">
              {filteredCards.map(c => {
                const selected = !isHotelHero && activeLocalCard.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`v3-phrase-tile${selected ? ' on' : ''}`}
                    aria-pressed={selected}
                    onClick={() => selectPhrase(c.id)}
                  >
                    <b>{c.icon} {c.title[lang]}</b>
                    <span lang="ko">{c.korean}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Smart Korea Money & Time Hacks */}
        <section id="hacks" className="tr-sec">
          <div className="section-title"><span>💡 {t('hack.secTitle')}</span></div>
          <TravelHacksStrip context="kit" layout="list" />
        </section>

        {/* Emergency & Survival Tips */}
        <section id="help" className="tr-sec">
          <div className="section-title"><span>🆘 {t('kit.secHelp')}</span></div>
          <div className="tr-card tr-list-card">
            <a className="tr-list-row" href={OFFICIAL_LINKS.tel1330}>
              <span className="tr-ico">📞</span>
              <div className="grow"><b>{t('kit.help1330')}</b><span className="muted">1330</span></div>
              <Phone size={16} className="tr-accent" aria-hidden />
            </a>
            <a className="tr-list-row" href={OFFICIAL_LINKS.tel112}>
              <span className="tr-ico">🚓</span>
              <div className="grow"><b>{t('kit.help112')}</b><span className="muted">112</span></div>
              <Phone size={16} className="muted" aria-hidden />
            </a>
            <a className="tr-list-row" href={OFFICIAL_LINKS.tel119}>
              <span className="tr-ico">🚑</span>
              <div className="grow"><b>{t('kit.help119')}</b><span className="muted">119</span></div>
              <Phone size={16} className="muted" aria-hidden />
            </a>
          </div>
          <ul className="tr-card tr-tips-list">
            <li>🗺️ {t('kit.tipMap')}</li>
            <li>💵 {t('kit.tipTip')}</li>
            <li>🚇 {t('kit.tipTag')}</li>
          </ul>
        </section>
      </div>

      {showCard && <ShowCard {...showCard} onClose={() => setShowCard(null)} />}
    </div>
  );
}
