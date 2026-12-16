'use client';
// 주인장 픽 맛집 details (lib/food-picks.ts): rating, what it is, hours, the whole menu with prices, a call button. Shown in the 지도 tab's
// place panel and the 동네 tab's pick sheet. The data is a separate chunk, loaded the first time a pick is opened.
import { useEffect, useState } from 'react';
import { Phone, Star } from 'lucide-react';
import { splitList, type FoodPick } from '@/lib/food-picks.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

let cache: Promise<FoodPick[]> | null = null;
/** All picks; null until the chunk is in (or if it failed). */
export function usePicks(on = true): FoodPick[] | null {
  const [picks, setPicks] = useState<FoodPick[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    (cache ??= Promise.all([
      import('@/lib/food-picks-db.json').then(m => m.default as FoodPick[]),
      import('@/lib/food-picks.json').then(m => m.default as FoodPick[]),
    ]).then(([db, legacy]) => [...db, ...legacy], e => { cache = null; throw e; }))
      .then(p => { if (alive) setPicks(p); }, () => {});
    return () => { alive = false; };
  }, [on]);
  return picks;
}

export default function PickInfo({ pick }: { pick: FoodPick }) {
  const t = useT();
  const lang = useLang();
  const x = pick.t[lang === 'tw' ? 'zh' : lang];
  return (
    <div className="pk">
      {pick.images?.[0] && (
        <img
          src={pick.images[0]}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={e => { e.currentTarget.style.display = 'none'; }}
          style={{ width: '100%', height: 168, objectFit: 'cover', borderRadius: 14, marginTop: 10, display: 'block' }}
        />
      )}
      <div className="pk-score">
        <span className="pk-badge">{t('route.pick')}</span>
        {pick.rating > 0 && <span className="pk-star"><Star size={14} aria-hidden fill="currentColor" /> {pick.rating}</span>}
        <span className="muted">{t('route.pickReviews', { n: pick.reviews.toLocaleString() })}</span>
      </div>
      <p className="pk-intro">{x.intro}</p>
      <h3 className="ps-h">{t('route.pickHours')}</h3>
      <ul className="pk-lines">{splitList(x.hours).map(h => <li key={h}>{h}</li>)}</ul>
      <h3 className="ps-h">{t('route.pickMenu')}</h3>
      <ul className="pk-lines pk-menu">{x.menu.map(m => <li key={m}>{m}</li>)}</ul>
      <p className="muted pk-addr">{x.addr}</p>
      {pick.phone && <a className="btn ghost pk-call" href={`tel:${pick.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} aria-hidden /> {t('route.pickCall')} {pick.phone}</a>}
    </div>
  );
}
