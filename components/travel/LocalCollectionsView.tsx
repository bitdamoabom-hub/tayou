'use client';
// TAYOU v3 Scene 08 Redesigned: Hannam-dong / Itaewon / Sinsa Local Food Discovery
// Real Naver Maps JS SDK v3 + Numbered Page Pins (1..8) + Map Preview Card -> Full Restaurant Detail Sheet
// + 7 Real DB Cuisine Filters + Live KST Open-Now Filter + Sort + Search + Clean 8-per-Page Pagination.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Search,
  Share2,
  Star,
  X,
} from 'lucide-react';
import type { FoodPick, PickLang } from '@/lib/food-picks.ts';
import type { CurrencyCode } from '@/lib/travel/icn-data.ts';
import {
  copyTextToClipboard,
  evaluateOpenStatus,
  filterAndSortFoodPicks,
  FOOD_CUISINES,
  FOOD_PICKS,
  paginateItems,
  type FoodAreaFilter,
  type FoodCuisineFilter,
  type FoodSortKey,
} from '@/lib/travel/v3-plan.ts';
import { readTripProfile, subscribeTripProfile } from '@/lib/travel/trip-profile.ts';
import type { Key } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import ShowCard, { type ShowCardData } from '../ShowCard.tsx';
import CollectionNaverMap from './CollectionNaverMap.tsx';
import FoodDetailSheet from './FoodDetailSheet.tsx';

const PAGE_SIZE = 8;

const AREA_CENTERS: Record<FoodAreaFilter, { lat: number; lng: number }> = {
  all: { lat: 37.5345, lng: 127.0055 },
  hannam: { lat: 37.5356, lng: 127.0046 },
  itaewon: { lat: 37.5345, lng: 126.9942 },
  sinsa: { lat: 37.5192, lng: 127.0222 },
};

function presetFromCollection(raw?: string | null): { area: FoodAreaFilter; cuisine: FoodCuisineFilter } {
  if (raw === 'hannam-cafe') return { area: 'hannam', cuisine: 'cafe' };
  if (raw === 'itaewon-sinsa') return { area: 'itaewon', cuisine: 'all' };
  if (raw === 'sinsa') return { area: 'sinsa', cuisine: 'all' };
  if (raw === 'all') return { area: 'all', cuisine: 'all' };
  return { area: 'hannam', cuisine: 'all' };
}

function visiblePageNumbers(current: number, total: number): (number | 'gap')[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>([1, total, current, current - 1, current + 1]);
  const sorted = [...pages].filter(p => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push('gap');
    out.push(sorted[i]);
  }
  return out;
}

export default function LocalCollectionsView({ initialCollection }: { initialCollection?: string }) {
  const t = useT();
  const lang = useLang();
  const pickLang: PickLang = lang === 'tw' ? 'zh' : lang;

  const init = presetFromCollection(initialCollection);
  const [area, setArea] = useState<FoodAreaFilter>(init.area);
  const [cuisine, setCuisine] = useState<FoodCuisineFilter>(init.cuisine);
  const [openNow, setOpenNow] = useState(false);
  const [sort, setSort] = useState<FoodSortKey>('rating');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [now, setNow] = useState<Date>(() => new Date());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailPick, setDetailPick] = useState<FoodPick | null>(null);
  const [showCard, setShowCard] = useState<ShowCardData | null>(null);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [fitNonce, setFitNonce] = useState(0);
  const [panNonce, setPanNonce] = useState(0);
  const [copiedShare, setCopiedShare] = useState(false);

  const listTopRef = useRef<HTMLDivElement>(null);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCurrency(readTripProfile().currency);
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('c');
      if (q) {
        const pre = presetFromCollection(q);
        setArea(pre.area);
        setCuisine(pre.cuisine);
      }
    }
    const tick = setInterval(() => setNow(new Date()), 60_000);
    const unsub = subscribeTripProfile(p => setCurrency(p.currency));
    return () => {
      clearInterval(tick);
      unsub();
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    };
  }, []);

  // Area counts (static 75 DB rows)
  const areaCounts = useMemo(() => {
    const c = { all: FOOD_PICKS.length, hannam: 0, itaewon: 0, sinsa: 0 };
    for (const p of FOOD_PICKS) {
      if (p.areaCode === 'hannam') c.hannam += 1;
      else if (p.areaCode === 'itaewon') c.itaewon += 1;
      else if (p.areaCode === 'sinsa') c.sinsa += 1;
    }
    return c;
  }, []);

  // Cuisine counts within the selected area
  const cuisineCounts = useMemo(() => {
    const base = area === 'all' ? FOOD_PICKS : FOOD_PICKS.filter(p => p.areaCode === area);
    const map: Record<string, number> = { all: base.length };
    for (const c of FOOD_CUISINES) map[c] = 0;
    for (const p of base) {
      if (p.cuisineCode) map[p.cuisineCode] = (map[p.cuisineCode] ?? 0) + 1;
    }
    return map;
  }, [area]);

  // Filtered & sorted picks
  const filteredPicks = useMemo(
    () => filterAndSortFoodPicks(FOOD_PICKS, { area, cuisine, openNow, query, sort, now }),
    [area, cuisine, openNow, query, sort, now],
  );

  // Paginated current page (8 items per page)
  const paged = useMemo(
    () => paginateItems(filteredPicks, page, PAGE_SIZE),
    [filteredPicks, page],
  );

  const activePick = useMemo(
    () => filteredPicks.find(p => p.id === selectedId) ?? paged.items[0] ?? null,
    [filteredPicks, selectedId, paged.items],
  );

  const activeStatus = useMemo(
    () => (activePick ? evaluateOpenStatus(activePick.hoursSchedule, now) : null),
    [activePick, now],
  );

  const changeArea = (next: FoodAreaFilter) => {
    setArea(next);
    setCuisine('all');
    setPage(1);
    setSelectedId(null);
  };

  const changeCuisine = (next: FoodCuisineFilter) => {
    setCuisine(next);
    setPage(1);
    setSelectedId(null);
  };

  const changePage = (nextPage: number) => {
    setPage(nextPage);
    setSelectedId(null);
    listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const selectOnMap = (id: string) => {
    setSelectedId(id);
    setPanNonce(n => n + 1);
    // If tapped pin belongs to another page, jump straight to its page cleanly
    const idx = filteredPicks.findIndex(p => p.id === id);
    if (idx >= 0) {
      const targetPage = Math.floor(idx / PAGE_SIZE) + 1;
      if (targetPage !== paged.page) setPage(targetPage);
    }
  };

  const openDetail = (pick: FoodPick) => {
    setSelectedId(pick.id);
    setDetailPick(pick);
  };

  const handleShare = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : 'https://tayou.co.kr/collections';
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: t('v3.col.pageTitle'), url });
        return;
      }
    } catch {
      return;
    }
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedShare(true);
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
      shareTimerRef.current = setTimeout(() => setCopiedShare(false), 1800);
    }
  };

  const statusLabelOf = (st: ReturnType<typeof evaluateOpenStatus>) => {
    if (st.state === 'open') return t('v3.col.stOpen');
    if (st.state === 'break' && st.nextOpen) return t('v3.col.stBreak', { time: st.nextOpen });
    if (st.state === 'closed') return st.closedToday ? t('v3.col.stClosedDay') : t('v3.col.stClosed');
    return '';
  };

  const pageNums = useMemo(
    () => visiblePageNumbers(paged.page, paged.totalPages),
    [paged.page, paged.totalPages],
  );

  return (
    <div className="v3-col-page">
      {/* 1. Top Real Naver Map with Numbered Page Pins & Clickable Preview Card */}
      <div className={`v3-col-map${mapExpanded ? ' expanded' : ''}`} aria-label={t('v3.col.pageTitle')}>
        <CollectionNaverMap
          picks={filteredPicks}
          pagePicks={paged.items}
          center={AREA_CENTERS[area]}
          activeId={activePick?.id ?? null}
          expanded={mapExpanded}
          fitKey={`${area}:${cuisine}:${openNow}:${sort}:${paged.page}:${query}`}
          fitNonce={fitNonce}
          panNonce={panNonce}
          onSelect={selectOnMap}
        />

        {/* Top Floating Bar: Back + Area Switcher + Share */}
        <div className="v3-col-map-top">
          <Link className="v3-glass-circle" href="/" aria-label={t('v3.back')}>
            <ChevronLeft size={20} aria-hidden />
          </Link>
          <div className="tr-chips tr-chips-sm" style={{ flex: 1, minWidth: 0 }}>
            {([
              ['hannam', `${t('v3.col.areaHannam')} ${areaCounts.hannam}`],
              ['itaewon', `${t('v3.col.areaItaewon')} ${areaCounts.itaewon}`],
              ['sinsa', `${t('v3.col.areaSinsa')} ${areaCounts.sinsa}`],
              ['all', `${t('v3.col.areaAll')} ${areaCounts.all}`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`tr-chip sm${area === key ? ' on' : ''}`}
                aria-pressed={area === key}
                onClick={() => changeArea(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="v3-glass-circle"
            onClick={handleShare}
            aria-label={copiedShare ? t('v3.show.copied') : t('v3.pre.share')}
          >
            {copiedShare ? <Check size={16} aria-hidden /> : <Share2 size={16} aria-hidden />}
          </button>
        </div>

        {/* Floating Map Controls (Fit Pins + Expand/Shrink) */}
        <div className="v3-col-map-ctrls">
          <button
            type="button"
            className="v3-glass-circle"
            onClick={() => setFitNonce(n => n + 1)}
            aria-label={t('v3.col.fitMap')}
          >
            <LocateFixed size={17} aria-hidden />
          </button>
          <button
            type="button"
            className="v3-glass-circle"
            onClick={() => setMapExpanded(v => !v)}
            aria-label={mapExpanded ? t('v3.col.mapCollapse') : t('v3.col.mapExpand')}
          >
            {mapExpanded ? <Minimize2 size={17} aria-hidden /> : <Maximize2 size={17} aria-hidden />}
          </button>
        </div>

        {/* Clickable Floating Map Preview Card -> Opens Full Detail Sheet Immediately */}
        {activePick && (
          <button
            type="button"
            className="v3-map-peek"
            onClick={() => openDetail(activePick)}
          >
            {activePick.images?.[0] && (
              <img
                className="v3-map-peek-img"
                src={activePick.images[0]}
                alt=""
                referrerPolicy="no-referrer"
                onError={e => { e.currentTarget.style.display = 'none'; }}
              />
            )}
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="v3-map-peek-top">
                <b className="ellipsis">{activePick.t[pickLang].name}</b>
                {activePick.rating > 0 && (
                  <span className="v3-map-peek-rate">★ {activePick.rating.toFixed(1)}</span>
                )}
              </div>
              <div className="v3-map-peek-sub ellipsis">
                {activeStatus && statusLabelOf(activeStatus) ? `${statusLabelOf(activeStatus)} · ` : ''}
                {activePick.t[pickLang].intro}
              </div>
            </div>
            <span className="v3-map-peek-cta">
              {t('v3.col.detailBtn')} <ChevronRight size={13} aria-hidden />
            </span>
          </button>
        )}
      </div>

      {/* 2. Bottom Discovery Sheet: Search, 7-Cuisine Chips, Open/Sort Toolbar, 8-Item Paginated List */}
      <div className="v3-col-sheet" ref={listTopRef}>
        <div className="v3-col-grip" aria-hidden />

        {/* Search Input */}
        <div className="v3-col-search">
          <Search size={15} className="muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={e => { setQuery(e.target.value); setPage(1); }}
            placeholder={t('v3.col.searchPh')}
            aria-label={t('v3.col.searchPh')}
          />
          {query && (
            <button type="button" className="v3-col-clear" onClick={() => { setQuery(''); setPage(1); }} aria-label={t('common.close')}>
              <X size={14} aria-hidden />
            </button>
          )}
        </div>

        {/* 7 Real DB Cuisine Filter Chips */}
        <div className="tr-chips tr-chips-sm" role="tablist" aria-label={t('v3.col.pageTitle')}>
          <button
            type="button"
            role="tab"
            aria-selected={cuisine === 'all'}
            className={`tr-chip sm${cuisine === 'all' ? ' on' : ''}`}
            onClick={() => changeCuisine('all')}
          >
            {t('v3.col.tabAll', { n: cuisineCounts.all })}
          </button>
          {FOOD_CUISINES.filter(c => (cuisineCounts[c] ?? 0) > 0).map(c => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={cuisine === c}
              className={`tr-chip sm${cuisine === c ? ' on' : ''}`}
              onClick={() => changeCuisine(c)}
            >
              {t(`v3.col.cui.${c}` as Key)} ({cuisineCounts[c]})
            </button>
          ))}
        </div>

        {/* Compact 1-Row Filter & Sort Toolbar */}
        <div className="v3-col-toolbar">
          <button
            type="button"
            className={`v3-open-toggle${openNow ? ' on' : ''}`}
            aria-pressed={openNow}
            onClick={() => { setOpenNow(v => !v); setPage(1); }}
          >
            <i aria-hidden /> {t('v3.col.openNow')}
          </button>

          <div className="v3-sort-pills" role="group">
            {([
              ['rating', t('v3.col.sortRating')],
              ['reviews', t('v3.col.sortReviews')],
              ['walk', t('v3.col.sortWalk')],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={sort === key ? 'on' : ''}
                aria-pressed={sort === key}
                onClick={() => { setSort(key); setPage(1); }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Range & Count Bar */}
        <div className="v3-col-countbar">
          <b>
            {paged.total > 0
              ? t('v3.col.pageInfo', { from: paged.startIdx + 1, to: paged.endIdx, total: paged.total })
              : t('v3.col.empty')}
          </b>
          <span className="muted">{paged.page} / {paged.totalPages}</span>
        </div>

        {/* Compact Scannable Restaurant Cards (8 per page — tap card to open full detail sheet!) */}
        {paged.items.length === 0 ? (
          <div className="tr-card" style={{ textAlign: 'center', padding: 24 }}>
            <p className="muted" style={{ margin: 0 }}>{t('v3.col.empty')}</p>
          </div>
        ) : (
          <div className="v3-food-list">
            {paged.items.map((pick, idx) => {
              const info = pick.t[pickLang];
              const st = evaluateOpenStatus(pick.hoursSchedule, now);
              const stLabel = statusLabelOf(st);
              const topMenu = pick.menuItems?.[0];
              const isSel = activePick?.id === pick.id;

              return (
                <article key={pick.id} className={`v3-food-row${isSel ? ' sel' : ''}`}>
                  <button
                    type="button"
                    className="v3-food-main"
                    onClick={() => openDetail(pick)}
                  >
                    <div className="v3-food-thumb">
                      {pick.images?.[0] ? (
                        <img
                          src={pick.images[0]}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={e => { e.currentTarget.style.display = 'none'; }}
                        />
                      ) : (
                        <span aria-hidden="true">{info.name.slice(0, 1)}</span>
                      )}
                      <span className="v3-food-num" aria-hidden>{idx + 1}</span>
                    </div>

                    <div className="v3-food-info">
                      <div className="v3-food-line1">
                        <b className="ellipsis">{info.name}</b>
                        {pick.rating > 0 && (
                          <span className="v3-food-rate">
                            <Star size={11} fill="currentColor" aria-hidden /> {pick.rating.toFixed(2)}
                            {pick.reviews > 0 && <small>({pick.reviews.toLocaleString()})</small>}
                          </span>
                        )}
                      </div>

                      <div className="v3-food-line2">
                        {stLabel && <span className={`v3-st-dot ${st.state}`}>{stLabel}</span>}
                        <span className="ellipsis muted">{info.intro}</span>
                      </div>

                      {topMenu && (
                        <div className="v3-food-line3 ellipsis">
                          {topMenu.repr && <span className="v3-repr-badge sm">{t('v3.col.reprBadge')}</span>}
                          <span lang="ko">{topMenu.name}</span>
                          {topMenu.priceText && <b>{topMenu.priceText}</b>}
                        </div>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    className="v3-food-pinbtn"
                    aria-label={info.name}
                    onClick={() => selectOnMap(pick.id)}
                  >
                    <MapPin size={16} aria-hidden />
                  </button>
                </article>
              );
            })}
          </div>
        )}

        {/* Pagination Controls */}
        {paged.totalPages > 1 && (
          <nav className="v3-pager" aria-label="Pagination">
            <button
              type="button"
              className="v3-pager-nav"
              disabled={paged.page <= 1}
              onClick={() => changePage(paged.page - 1)}
            >
              <ChevronLeft size={15} aria-hidden /> {t('v3.col.prev')}
            </button>

            <div className="v3-pager-nums">
              {pageNums.map((item, i) =>
                item === 'gap' ? (
                  <span key={`gap-${i}`} className="v3-pager-gap" aria-hidden>…</span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    className={`v3-pager-num${paged.page === item ? ' on' : ''}`}
                    aria-current={paged.page === item ? 'page' : undefined}
                    onClick={() => changePage(item)}
                  >
                    {item}
                  </button>
                ),
              )}
            </div>

            <button
              type="button"
              className="v3-pager-nav"
              disabled={paged.page >= paged.totalPages}
              onClick={() => changePage(paged.page + 1)}
            >
              {t('v3.col.next')} <ChevronRight size={15} aria-hidden />
            </button>
          </nav>
        )}
      </div>

      {/* Full Restaurant Detail Sheet */}
      {detailPick && (
        <FoodDetailSheet
          pick={detailPick}
          currency={currency}
          now={now}
          onClose={() => setDetailPick(null)}
          onShowCard={card => setShowCard(card)}
        />
      )}

      {/* Fullscreen Korean Order / Taxi ShowCard with TTS */}
      {showCard && <ShowCard {...showCard} onClose={() => setShowCard(null)} />}
    </div>
  );
}
