'use client';
// 10-second Korea transit card recommender (Climate Card vs T-money vs WOWPASS): instant cost math,
// 3-card comparison, airport trap warnings, and a giant Korean ShowCard for convenience stores / station offices.
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, CreditCard, Maximize2, Plane, Sparkles, TriangleAlert, Utensils } from 'lucide-react';
import {
  CARD_FEE_CLIMATE,
  CARD_FEE_TMONEY,
  CARD_FEE_WOWPASS,
  RIDE_LEVELS,
  TRIP_DAYS,
  recommendTransitCard,
  type CardKind,
  type RideLevel,
  type TripDays,
} from '@/lib/transit-card.ts';
import { formatKrw } from '@/lib/food-order.ts';
import ShowCard from './ShowCard.tsx';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

const CARD_NAME_KEY: Record<CardKind, Key> = {
  climate: 'card.kind.climate',
  tmoney: 'card.kind.tmoney',
  wowpass: 'card.kind.wowpass',
};

const RIDE_KEY: Record<RideLevel, Key> = {
  2: 'card.ride.light',
  4: 'card.ride.normal',
  6: 'card.ride.heavy',
};

export default function TransitCardTool() {
  const t = useT();
  const [days, setDays] = useState<TripDays>(3);
  const [ridesPerDay, setRidesPerDay] = useState<RideLevel>(4);
  const [outsideSeoul, setOutsideSeoul] = useState(false);
  const [airportReturn, setAirportReturn] = useState(true);
  const [wantPrepaid, setWantPrepaid] = useState(false);
  const [hasCard, setHasCard] = useState(false);
  const [showBuy, setShowBuy] = useState(false);

  const rec = useMemo(
    () => recommendTransitCard({ days, ridesPerDay, outsideSeoul, airportReturn, wantPrepaid, hasCard }),
    [days, ridesPerDay, outsideSeoul, airportReturn, wantPrepaid, hasCard],
  );

  const winnerTitle = rec.winner === 'climate'
    ? t('card.res.climateTitle', { d: rec.climateTier.passDays })
    : t(CARD_NAME_KEY[rec.winner]);

  const winnerSub = rec.winner === 'climate'
    ? (rec.climateSavings > 0
      ? t('card.res.save', { amt: formatKrw(rec.climateSavings) })
      : t('card.res.climateSub', { pass: formatKrw(rec.climateTier.price) }))
    : rec.winner === 'wowpass'
      ? t('card.res.wowpassSub', { top: formatKrw(rec.suggestedTopUp) })
      : t('card.res.tmoneySub', { top: formatKrw(rec.suggestedTopUp) });

  const whereToBuy = rec.winner === 'climate'
    ? t('card.buy.climate')
    : rec.winner === 'wowpass'
      ? t('card.buy.wowpass')
      : t('card.buy.tmoney');

  const compareRows: { id: CardKind; cost: number | null; note: string; fee: number }[] = [
    {
      id: 'climate',
      cost: rec.costs.climate,
      fee: hasCard ? 0 : CARD_FEE_CLIMATE,
      note: rec.climateEligible
        ? t('card.cmp.climateOk', { d: rec.climateTier.passDays, pass: formatKrw(rec.climateTier.price) })
        : t('card.cmp.climateNo'),
    },
    {
      id: 'tmoney',
      cost: rec.costs.tmoney,
      fee: hasCard ? 0 : CARD_FEE_TMONEY,
      note: t('card.cmp.tmoney', { top: formatKrw(rec.suggestedTopUp) }),
    },
    {
      id: 'wowpass',
      cost: rec.costs.wowpass,
      fee: CARD_FEE_WOWPASS,
      note: t('card.cmp.wowpass'),
    },
  ];

  return (
    <div className="page tc-page">
      <header className="tc-head">
        <Link href="/" className="hh-ico-btn" aria-label={t('tab.home')}><ArrowLeft size={20} aria-hidden /></Link>
        <div className="grow">
          <h1>{t('card.title')}</h1>
          <p className="muted">{t('card.sub')}</p>
        </div>
      </header>

      <section className="card tc-form" aria-label={t('card.q.group')}>
        <div className="tc-q">
          <label>{t('card.q.days')}</label>
          <div className="tc-pills" role="group" aria-label={t('card.q.days')}>
            {TRIP_DAYS.map(d => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>
                {t('card.day', { n: d })}
              </button>
            ))}
          </div>
        </div>

        <div className="tc-q">
          <label>{t('card.q.rides')}</label>
          <div className="tc-pills three" role="group" aria-label={t('card.q.rides')}>
            {RIDE_LEVELS.map(r => (
              <button key={r} type="button" aria-pressed={ridesPerDay === r} onClick={() => setRidesPerDay(r)}>
                {t(RIDE_KEY[r])}
              </button>
            ))}
          </div>
        </div>

        <div className="tc-q">
          <label>{t('card.q.area')}</label>
          <div className="tc-pills two" role="group" aria-label={t('card.q.area')}>
            <button type="button" aria-pressed={!outsideSeoul} onClick={() => setOutsideSeoul(false)}>{t('card.area.seoul')}</button>
            <button type="button" aria-pressed={outsideSeoul} onClick={() => setOutsideSeoul(true)}>{t('card.area.outside')}</button>
          </div>
        </div>

        <div className="tc-toggles">
          <button type="button" className="tc-tog" aria-pressed={airportReturn} onClick={() => setAirportReturn(v => !v)}>
            <span className={`tc-chk${airportReturn ? ' on' : ''}`} aria-hidden>{airportReturn && <Check size={13} />}</span>
            <Plane size={16} aria-hidden className="tc-tog-ic" />
            <span className="grow">{t('card.opt.airport')}</span>
          </button>
          <button type="button" className="tc-tog" aria-pressed={wantPrepaid} onClick={() => setWantPrepaid(v => !v)}>
            <span className={`tc-chk${wantPrepaid ? ' on' : ''}`} aria-hidden>{wantPrepaid && <Check size={13} />}</span>
            <CreditCard size={16} aria-hidden className="tc-tog-ic" />
            <span className="grow">{t('card.opt.prepaid')}</span>
          </button>
          <button type="button" className="tc-tog" aria-pressed={hasCard} onClick={() => setHasCard(v => !v)}>
            <span className={`tc-chk${hasCard ? ' on' : ''}`} aria-hidden>{hasCard && <Check size={13} />}</span>
            <span className="grow">{t('card.opt.hasCard')}</span>
          </button>
        </div>
      </section>

      <section className={`tc-result ${rec.winner}`} aria-live="polite">
        <div className="tc-res-top">
          <span className="tc-badge"><Sparkles size={13} aria-hidden /> {t('card.res.badge')}</span>
          {rec.winner === 'climate' && rec.climateSavings > 0 && (
            <span className="tc-save-pill">-{formatKrw(rec.climateSavings)}</span>
          )}
        </div>
        <h2 className="tc-res-title">{winnerTitle}</h2>
        <p className="tc-res-sub">{winnerSub}</p>
        {rec.pairWowpass && <p className="tc-res-pair">{t('card.res.pairWowpass')}</p>}
        <p className="tc-res-where">{whereToBuy}</p>
        <button type="button" className="btn block tc-show-btn" onClick={() => setShowBuy(true)}>
          <Maximize2 size={17} aria-hidden /> {t('card.res.showBuy')}
        </button>
      </section>

      <section className="card tc-cmp" aria-label={t('card.cmp.title')}>
        <h2 className="tc-sec-h">{t('card.cmp.title')}</h2>
        <ul className="tc-cmp-list">
          {compareRows.map(row => {
            const win = row.id === rec.winner;
            return (
              <li key={row.id} className={`tc-cmp-row${win ? ' win' : ''}${row.cost === null ? ' off' : ''}`}>
                <div className="grow">
                  <div className="tc-cmp-name">
                    <b>{t(CARD_NAME_KEY[row.id])}</b>
                    {win && <span className="tc-win-tag">{t('card.cmp.best')}</span>}
                  </div>
                  <small>{row.note}</small>
                </div>
                <div className="tc-cmp-cost">
                  {row.cost !== null ? (
                    <>
                      <b>{formatKrw(row.cost)}</b>
                      <small>{row.fee > 0 ? t('card.cmp.inclFee', { fee: formatKrw(row.fee) }) : t('card.cmp.noFee')}</small>
                    </>
                  ) : (
                    <span className="tc-na">{t('card.cmp.na')}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="muted tc-footnote">{t('card.cmp.footnote')}</p>
      </section>

      <section className="tc-warns" aria-label={t('card.warn.title')}>
        <div className="tc-warns-h"><TriangleAlert size={17} aria-hidden /> <b>{t('card.warn.title')}</b></div>
        <ul>
          <li>{t('card.warn.airport')}</li>
          <li>{t('card.warn.cash')}</li>
          <li>{t('card.warn.lines')}</li>
        </ul>
      </section>

      <Link className="card tc-next" href="/map?mode=food">
        <span className="mn-ic food"><Utensils size={18} aria-hidden /></span>
        <span className="grow"><b>{t('card.next.food')}</b><small>{t('card.next.foodSub')}</small></span>
      </Link>

      {showBuy && (
        <ShowCard
          ko={rec.buyCardKo}
          prompt={t('card.buy.prompt')}
          sub={`${winnerTitle} · ${whereToBuy}`}
          onClose={() => setShowBuy(false)}
        />
      )}
    </div>
  );
}
