'use client';
// Home B-plan bottom sections (fills the whitespace below "오늘도 즐거운 여행 되세요"):
// 1. Curated local food picks horizontal swipe cards → /map?mode=food&open=<id> (instant menu + Korean order card)
// 2. One-tap popular Seoul spots & airport directions chips → /map?spot=<key>
// 3. 2-column Korea travel toolkit: 10-second Transit Card Recommender (/card) + 1-tap Barrier-Free / Escalator mode toggle
import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpDown, Check, ChevronRight, CreditCard, MapPin, Plane, Star, UtensilsCrossed } from 'lucide-react';
import { usePicks } from './PickInfo.tsx';
import { parsePickMenu, pickArea } from '@/lib/food-order.ts';
import { AIRPORTS, SPOTS } from '@/lib/tour-spots.ts';
import { useAccessible } from './useAccessible.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

// Alternating Namdaemun/Myeongdong and Gyeongdong Market highlights so travelers see both areas right on Home.
const FEATURED_IDS = ['p3', 'p27', 'p2', 'p26', 'p16', 'p29'] as const;

export default function HomeExtras() {
  const t = useT();
  const lang = useLang();
  const picks = usePicks(true);
  const [accessible, setAccessible] = useAccessible();

  const featured = useMemo(() => {
    if (!picks) return null;
    const byId = new Map(picks.map(p => [p.id, p]));
    return FEATURED_IDS
      .map(id => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .map(p => {
        const first = parsePickMenu(p, lang)[0] ?? null;
        return { p, area: pickArea(p), dish: first };
      });
  }, [picks, lang]);

  const quickSpots = useMemo(() => [
    { spot: AIRPORTS[0], airport: true },
    ...SPOTS.map(spot => ({ spot, airport: false })),
  ], []);

  return (
    <div className="hx">
      <div className="hx-head">
        <h2>{t('home.ex.foodTitle')}</h2>
        <Link href="/map?mode=food">{t('home.ex.seeAll')} <ChevronRight size={14} aria-hidden /></Link>
      </div>
      <div className="hx-rail" role="list" aria-label={t('home.ex.foodTitle')}>
        {featured ? featured.map(({ p, area, dish }) => (
          <Link key={p.id} role="listitem" className="hx-fcard" href={`/map?mode=food&open=${p.id}`}>
            <div className="hx-ftop">
              <span className={`hx-area ${area}`}>{t(area === 'namdaemun' ? 'food.area.namdaemun' : 'food.area.gyeongdong')}</span>
              {p.rating > 0 && <span className="hx-star"><Star size={12} fill="currentColor" aria-hidden /> {p.rating}</span>}
            </div>
            <b className="hx-fname">{p.t[lang].name}</b>
            <p className="hx-fdish">
              {dish ? [dish.label, dish.priceText].filter(Boolean).join(' · ') : p.t[lang].cat}
            </p>
            <span className="hx-ftag"><UtensilsCrossed size={12} aria-hidden /> {t('home.ex.orderBadge')}</span>
          </Link>
        )) : (
          <>
            <div className="skeleton hx-fskel" />
            <div className="skeleton hx-fskel" />
          </>
        )}
      </div>

      <div className="hx-head">
        <h2>{t('home.ex.spotsTitle')}</h2>
      </div>
      <div className="hx-spots" role="list" aria-label={t('home.ex.spotsTitle')}>
        {quickSpots.map(({ spot, airport }) => (
          <Link key={spot.key} role="listitem" className="hx-spot" href={`/map?spot=${spot.key}`}>
            {airport ? <Plane size={14} aria-hidden /> : <MapPin size={14} aria-hidden />}
            <span>{spot.name[lang]}</span>
          </Link>
        ))}
      </div>

      <div className="hx-head">
        <h2>{t('home.ex.toolsTitle')}</h2>
      </div>
      <div className="hx-tools">
        <Link className="hx-tool card-calc" href="/card">
          <div className="hx-tool-top">
            <span className="hx-tool-ic blue"><CreditCard size={19} aria-hidden /></span>
            <ArrowRight size={16} className="hx-tool-arr" aria-hidden />
          </div>
          <b>{t('home.ex.cardTitle')}</b>
          <small>{t('home.ex.cardSub')}</small>
        </Link>

        <button
          type="button"
          className={`hx-tool card-esc${accessible ? ' on' : ''}`}
          aria-pressed={accessible}
          onClick={() => setAccessible(!accessible)}
        >
          <div className="hx-tool-top">
            <span className="hx-tool-ic amber"><ArrowUpDown size={19} aria-hidden /></span>
            <span className={`hx-pill${accessible ? ' on' : ''}`}>
              {accessible ? <><Check size={11} aria-hidden /> {t('home.ex.on')}</> : t('home.ex.off')}
            </span>
          </div>
          <b>{t('home.ex.escTitle')}</b>
          <small>{t('home.ex.escSub')}</small>
        </button>
      </div>
    </div>
  );
}
