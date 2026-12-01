'use client';
// 주인장 픽 맛집 details (lib/food-picks.ts): rating, intro, hours, interactive menu order builder → giant Korean
// OrderCard, address and call button. Shown in the 지도 tab's PlaceSheet and the 동네 tab's pick sheet.
import { useEffect, useMemo, useState } from 'react';
import { Flame, Minus, Phone, Plus, RotateCcw, Star, UtensilsCrossed } from 'lucide-react';
import { splitList, type FoodPick } from '@/lib/food-picks.ts';
import { buildOrderCard, formatKrw, ORDER_OPTS, parsePickMenu, stepQty, type OrderOptId } from '@/lib/food-order.ts';
import OrderCard from './OrderCard.tsx';
import { useLang, useT } from '@/lib/i18n/client.tsx';

let cache: Promise<FoodPick[]> | null = null;
/** All picks; null until the chunk is in (or if it failed). */
export function usePicks(on = true): FoodPick[] | null {
  const [picks, setPicks] = useState<FoodPick[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    (cache ??= import('@/lib/food-picks.json').then(m => m.default as FoodPick[], e => { cache = null; throw e; }))
      .then(p => { if (alive) setPicks(p); }, () => {});
    return () => { alive = false; };
  }, [on]);
  return picks;
}

export default function PickInfo({ pick, compact = false }: { pick: FoodPick; compact?: boolean }) {
  const t = useT();
  const lang = useLang();
  const x = pick.t[lang];
  const items = useMemo(() => parsePickMenu(pick, lang), [pick, lang]);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [opts, setOpts] = useState<Set<OrderOptId>>(() => new Set());
  const [orderOpen, setOrderOpen] = useState(false);

  useEffect(() => {
    setCounts({});
    setOpts(new Set());
    setOrderOpen(false);
  }, [pick.id]);

  const order = useMemo(() => buildOrderCard(pick, lang, items, counts, opts), [pick, lang, items, counts, opts]);

  function bump(idx: number, delta: 1 | -1, minQty: number) {
    setCounts(prev => {
      const next = stepQty(prev[idx] ?? 0, delta, minQty);
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[idx];
        return copy;
      }
      return { ...prev, [idx]: next };
    });
  }

  function toggleOpt(id: OrderOptId) {
    setOpts(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="pk">
      {!compact && (
        <>
          <div className="pk-score">
            <span className="pk-badge">{t('route.pick')}</span>
            {pick.rating > 0 && <span className="pk-star"><Star size={14} aria-hidden fill="currentColor" /> {pick.rating}</span>}
            <span className="muted">{t('route.pickReviews', { n: pick.reviews.toLocaleString() })}</span>
          </div>
          <p className="pk-intro">{x.intro}</p>
        </>
      )}
      {x.hours && (
        <>
          <h3 className="ps-h">{t('route.pickHours')}</h3>
          <ul className="pk-lines">{splitList(x.hours).map(h => <li key={h}>{h}</li>)}</ul>
        </>
      )}

      <div className="pk-menu-head">
        <h3 className="ps-h">{t('route.pickMenu')}</h3>
        <span className="pk-menu-hint">{t('food.orderHint')}</span>
      </div>
      <ul className="pk-menu-list">
        {items.map(it => {
          const qty = counts[it.idx] ?? 0;
          return (
            <li key={it.idx} className={`pk-mitem${qty > 0 ? ' on' : ''}`}>
              <div className="pk-mitem-tx">
                <div className="pk-mitem-top">
                  <b>{it.label}</b>
                  {it.signature && <span className="pk-tag sig">{t('food.tag.sig')}</span>}
                  {it.spicy && <span className="pk-tag spicy" title={t('food.tag.spicy')} aria-label={t('food.tag.spicy')}><Flame size={11} aria-hidden /></span>}
                  {it.minQty > 1 && <span className="pk-tag min">{t('food.tag.min2')}</span>}
                </div>
                {lang !== 'ko' && it.koName !== it.label && <div className="pk-mitem-ko" lang="ko">{it.koName}</div>}
                {(it.priceText || it.note) && (
                  <div className="pk-mitem-meta">
                    {it.priceText && <span className="pk-mitem-price">{it.priceText}</span>}
                    {it.note && <span className="muted">{it.note}</span>}
                  </div>
                )}
              </div>
              <div className="pk-step">
                {qty > 0 ? (
                  <>
                    <button type="button" className="pk-step-btn" onClick={() => bump(it.idx, -1, it.minQty)} aria-label={t('food.qtyMinus', { name: it.label })}>
                      <Minus size={14} aria-hidden />
                    </button>
                    <span className="pk-step-n" aria-live="polite">{qty}</span>
                    <button type="button" className="pk-step-btn on" onClick={() => bump(it.idx, 1, it.minQty)} aria-label={t('food.qtyPlus', { name: it.label })}>
                      <Plus size={14} aria-hidden />
                    </button>
                  </>
                ) : (
                  <button type="button" className="pk-add-btn" onClick={() => bump(it.idx, 1, it.minQty)} aria-label={t('food.qtyPlus', { name: it.label })}>
                    <Plus size={14} aria-hidden /> {t('food.add')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {order.itemCount > 0 && (
        <div className="pk-order-box">
          <div className="pk-opts" role="group" aria-label={t('food.optsLabel')}>
            {ORDER_OPTS.map(o => (
              <button key={o.id} type="button" className="pk-opt" aria-pressed={opts.has(o.id)} onClick={() => toggleOpt(o.id)}>
                {t(o.labelKey)}
              </button>
            ))}
          </div>
          <div className="pk-order-bar">
            <button type="button" className="btn pk-order-btn" onClick={() => setOrderOpen(true)}>
              <UtensilsCrossed size={17} aria-hidden />
              <span>{t('food.showOrder', { n: order.itemCount })}</span>
              {order.totalKrw > 0 && <small>{formatKrw(order.totalKrw)}{order.partialTotal ? '~' : ''}</small>}
            </button>
            <button
              type="button"
              className="btn ghost pk-order-reset"
              onClick={() => { setCounts({}); setOpts(new Set()); }}
              aria-label={t('food.reset')}
              title={t('food.reset')}
            >
              <RotateCcw size={17} aria-hidden />
            </button>
          </div>
        </div>
      )}

      <p className="muted pk-addr">{x.addr}</p>
      {pick.phone && <a className="btn ghost pk-call" href={`tel:${pick.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} aria-hidden /> {t('route.pickCall')} {pick.phone}</a>}
      {orderOpen && <OrderCard order={order} onClose={() => setOrderOpen(false)} />}
    </div>
  );
}
