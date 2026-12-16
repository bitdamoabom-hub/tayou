'use client';
// Rich Restaurant Detail Sheet for Supabase DB `food_picks`:
// 5-photo swipeable gallery, live KST open/break/closed status, 4-button action bar,
// full interactive menu with signature badges & currency conversion -> 1-tap Korean Order ShowCard (TTS),
// full weekly operating hours table, address copy + Taxi ShowCard, and collapsible store story.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CarTaxiFront,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  MessageSquareText,
  Navigation,
  Phone,
  Star,
} from 'lucide-react';
import type { FoodPick, PickLang } from '@/lib/food-picks.ts';
import { convertFromKrw, type CurrencyCode } from '@/lib/travel/icn-data.ts';
import { HOTEL_TAXI_PREFIX_KO } from '@/lib/i18n/korean-cards.ts';
import { copyTextToClipboard, evaluateOpenStatus } from '@/lib/travel/v3-plan.ts';
import type { Key } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import Sheet, { goFromSheet } from '../Sheet.tsx';
import type { ShowCardData } from '../ShowCard.tsx';

function mapDirectionsUrl(pick: FoodPick, name: string): string {
  return `/map?to=${pick.lng.toFixed(6)},${pick.lat.toFixed(6)}&name=${encodeURIComponent(name)}`;
}

export default function FoodDetailSheet({
  pick,
  currency,
  now,
  onClose,
  onShowCard,
}: {
  pick: FoodPick;
  currency: CurrencyCode;
  now: Date;
  onClose: () => void;
  onShowCard: (card: ShowCardData) => void;
}) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const pickLang: PickLang = lang === 'tw' ? 'zh' : lang;
  const info = pick.t[pickLang];

  const [photoIdx, setPhotoIdx] = useState(0);
  const [selectedMenus, setSelectedMenus] = useState<string[]>([]);
  const [showAllMenus, setShowAllMenus] = useState(false);
  const [showAllHours, setShowAllHours] = useState(false);
  const [storyExpanded, setStoryExpanded] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPhotoIdx(0);
    setSelectedMenus([]);
    setShowAllMenus(false);
    setShowAllHours(false);
    setStoryExpanded(false);
  }, [pick.id]);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const photos = pick.images ?? [];
  const menuItems = pick.menuItems ?? [];
  const schedule = pick.hoursSchedule ?? [];
  const openStatus = useMemo(() => evaluateOpenStatus(schedule, now), [schedule, now]);
  const todayDow = useMemo(() => new Date(now.getTime() + 9 * 3600_000).getUTCDay(), [now]);

  const statusText = useMemo(() => {
    if (openStatus.state === 'open') {
      return openStatus.until
        ? t('v3.col.stOpenUntil', { time: openStatus.until })
        : t('v3.col.stOpen');
    }
    if (openStatus.state === 'break' && openStatus.nextOpen) {
      return t('v3.col.stBreak', { time: openStatus.nextOpen });
    }
    if (openStatus.state === 'closed') {
      return openStatus.closedToday ? t('v3.col.stClosedDay') : t('v3.col.stClosed');
    }
    return '';
  }, [openStatus, t]);

  const toggleMenuPick = (menuName: string) => {
    setSelectedMenus(prev => (prev.includes(menuName) ? prev.filter(x => x !== menuName) : [...prev, menuName]));
  };

  const openOrderShowCard = () => {
    const chosen = selectedMenus.length > 0
      ? selectedMenus
      : menuItems.slice(0, 2).map(m => m.name);
    const koLines = chosen.length > 0 ? chosen.join('\n') : pick.t.ko.name;
    onShowCard({
      prompt: t('v3.col.orderPrompt'),
      ko: koLines,
      sub: `${info.name} · ${pick.t.ko.name}`,
    });
  };

  const openTaxiShowCard = () => {
    onShowCard({
      prompt: HOTEL_TAXI_PREFIX_KO,
      ko: pick.t.ko.addr || pick.t.ko.name,
      sub: `${info.name} (${pick.t.ko.name})`,
    });
  };

  const handleCopyAddr = async () => {
    const ok = await copyTextToClipboard(pick.t.ko.addr || pick.t.ko.name);
    if (ok) {
      setCopiedAddr(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedAddr(false), 1800);
    }
  };

  const visibleMenus = showAllMenus ? menuItems : menuItems.slice(0, 8);

  return (
    <Sheet label={info.name} onClose={onClose} full>
      <div className="v3-det">
        {/* 1. 5-Photo Swipeable Gallery */}
        {photos.length > 0 && (
          <div className="v3-det-galwrap" data-sheet-nodrag>
            <div
              className="v3-det-gallery"
              onScroll={e => {
                const el = e.currentTarget;
                if (el.clientWidth > 0) {
                  setPhotoIdx(Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))));
                }
              }}
            >
              {photos.map((src, i) => (
                <div key={src} className="v3-det-slide">
                  <img
                    src={src}
                    alt={`${info.name} ${i + 1}`}
                    loading={i === 0 ? 'eager' : 'lazy'}
                    referrerPolicy="no-referrer"
                    onError={e => { e.currentTarget.style.display = 'none'; }}
                  />
                </div>
              ))}
            </div>
            <span className="v3-det-galcnt" aria-hidden>{photoIdx + 1} / {photos.length}</span>
          </div>
        )}

        {/* 2. Header: Name + Status + Rating + Station + Price */}
        <div className="v3-det-head">
          <div className="v3-det-title-row">
            <h2>{info.name}</h2>
            {pick.rating > 0 && (
              <span className="v3-det-rate">
                <Star size={14} fill="currentColor" aria-hidden /> {pick.rating.toFixed(2)}
              </span>
            )}
          </div>
          {lang !== 'ko' && pick.t.ko.name !== info.name && (
            <div className="muted" lang="ko" style={{ fontSize: 13 }}>{pick.t.ko.name}</div>
          )}
          <div className="v3-det-meta">
            {statusText && (
              <span className={`v3-open-pill ${openStatus.state}`}>{statusText}</span>
            )}
            <span className="v3-meta-chip">{info.intro}</span>
            {pick.reviews > 0 && (
              <span className="v3-meta-chip">{t('v3.col.reviews', { n: pick.reviews.toLocaleString() })}</span>
            )}
          </div>
        </div>

        {/* 3. 4-Button Quick Action Strip */}
        <div className="v3-det-acts">
          <button
            type="button"
            className="v3-det-act primary"
            onClick={() => goFromSheet(router, mapDirectionsUrl(pick, info.name))}
          >
            <Navigation size={16} aria-hidden />
            <span>{t('v3.col.directions')}</span>
          </button>
          <button type="button" className="v3-det-act" onClick={openTaxiShowCard}>
            <CarTaxiFront size={16} aria-hidden />
            <span>{t('v3.col.taxiCard')}</span>
          </button>
          {pick.phone && (
            <a className="v3-det-act" href={`tel:${pick.phone.replace(/[^\d+]/g, '')}`}>
              <Phone size={16} aria-hidden />
              <span>{t('v3.col.call')}</span>
            </a>
          )}
          {pick.naverPlaceId && (
            <a
              className="v3-det-act"
              href={`https://m.place.naver.com/restaurant/${encodeURIComponent(pick.naverPlaceId)}/home`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={16} aria-hidden />
              <span>{t('v3.col.naverPlace')}</span>
            </a>
          )}
        </div>

        {/* 4. Interactive Full Menu + 1-Tap Korean Order Card Builder */}
        {menuItems.length > 0 && (
          <section className="v3-det-sec">
            <div className="v3-det-sec-h">
              <h3>{t('v3.col.menuTitle', { n: menuItems.length })}</h3>
              <span className="muted" style={{ fontSize: 11.5 }}>{t('v3.col.pickMenuHint')}</span>
            </div>

            <button type="button" className="btn block" onClick={openOrderShowCard}>
              <MessageSquareText size={15} aria-hidden />{' '}
              {selectedMenus.length > 0
                ? t('v3.col.orderPicked', { n: selectedMenus.length })
                : t('v3.col.orderCard')}
            </button>

            <div className="v3-menu-list">
              {visibleMenus.map(m => {
                const picked = selectedMenus.includes(m.name);
                return (
                  <button
                    key={m.name}
                    type="button"
                    className={`v3-menu-row${picked ? ' on' : ''}`}
                    aria-pressed={picked}
                    onClick={() => toggleMenuPick(m.name)}
                  >
                    <span className={`v3-menu-chk${picked ? ' on' : ''}`} aria-hidden>
                      {picked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="v3-menu-name">
                        {m.repr && <span className="v3-repr-badge">{t('v3.col.reprBadge')}</span>}
                        <b lang="ko">{m.name}</b>
                      </div>
                      {m.desc && <p className="v3-menu-desc">{m.desc}</p>}
                    </div>
                    {m.priceText && (
                      <div className="v3-menu-price">
                        <b>{m.priceText}</b>
                        {m.price && m.price >= 1000 && (
                          <span>≈ {convertFromKrw(m.price, currency)}</span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {menuItems.length > 8 && (
              <button
                type="button"
                className="btn ghost block"
                onClick={() => setShowAllMenus(v => !v)}
              >
                {showAllMenus
                  ? <><ChevronUp size={15} aria-hidden /> {t('v3.col.menuLess')}</>
                  : <><ChevronDown size={15} aria-hidden /> {t('v3.col.menuAll', { n: menuItems.length })}</>}
              </button>
            )}
          </section>
        )}

        {/* 5. Weekly Operating Hours (`hoursSchedule`) */}
        <section className="v3-det-sec">
          <button
            type="button"
            className="v3-det-toggle"
            aria-expanded={showAllHours}
            onClick={() => setShowAllHours(v => !v)}
          >
            <span className="v3-det-tog-l">
              <Clock size={15} className="tr-accent" aria-hidden />
              <b>{t('v3.col.hoursTitle')}</b>
              <span className="muted" style={{ fontSize: 12 }}>{info.hours}</span>
            </span>
            {schedule.length > 1 && (showAllHours ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />)}
          </button>

          {showAllHours && schedule.length > 0 && (
            <ul className="v3-hours-list">
              {schedule.map((h, i) => {
                const isToday = h.dow === null || h.dow === todayDow;
                const dayLabel = h.dow === null ? t('v3.col.daily') : t(`v3.col.dow.${h.dow}` as Key);
                const span = h.closed
                  ? t('v3.col.stClosedDay')
                  : (h.start === '00:00' && h.end === '24:00' ? '24h' : `${h.start ?? ''}–${h.end ?? ''}`);
                const extras = [
                  h.breaks[0] ? t('v3.col.breakTime', { time: `${h.breaks[0][0]}–${h.breaks[0][1]}` }) : '',
                  h.lastOrder ? t('v3.col.lastOrder', { time: h.lastOrder }) : '',
                ].filter(Boolean).join(' · ');
                return (
                  <li key={`${h.dow ?? 'daily'}-${i}`} className={isToday ? 'today' : ''}>
                    <b>{dayLabel}</b>
                    <div className="grow">
                      <span className={h.closed ? 'muted' : ''}>{span}</span>
                      {extras && <small className="muted">{extras}</small>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 6. Address + Copy */}
        <section className="v3-det-sec">
          <div className="v3-det-addr">
            <MapPin size={15} className="tr-accent" aria-hidden />
            <span className="grow" lang="ko">{pick.t.ko.addr}</span>
            <button type="button" className="v3-mini-btn" onClick={handleCopyAddr}>
              {copiedAddr ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}{' '}
              {copiedAddr ? t('v3.show.copied') : t('v3.show.copy')}
            </button>
          </div>
        </section>

        {/* 7. Store Story (Cleanly Collapsed by Default) */}
        {pick.story && (
          <section className="v3-det-sec">
            <div className="v3-det-sec-h">
              <h3>{t('v3.col.aboutTitle')}</h3>
            </div>
            <p className={`v3-det-story${storyExpanded ? ' open' : ''}`} lang="ko">
              {pick.story}
            </p>
            {pick.story.length > 110 && (
              <button type="button" className="link-btn" onClick={() => setStoryExpanded(v => !v)}>
                {storyExpanded ? t('v3.col.less') : t('v3.col.more')}
              </button>
            )}
          </section>
        )}
      </div>
    </Sheet>
  );
}
