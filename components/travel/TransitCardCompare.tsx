'use client';
// Clear 10-second comparison of Korea's 4 transit cards so foreign travelers never mix up
// T-money (airport preloaded), Climate Card (Seoul unlimited, NO ICN boarding), WOWPASS (3-in-1), and Apple Pay T-money.
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

type CardRow = {
  id: 'tmoney' | 'climate' | 'wowpass' | 'apple';
  badge: string;
  color: string;
  titleKey: Key;
  tagKey: Key;
  descKey: Key;
  warnKey?: Key;
};

const CARDS: readonly CardRow[] = [
  {
    id: 'tmoney',
    badge: 'T-money',
    color: '#0ea5e9',
    titleKey: 'tcard.tmoney.t',
    tagKey: 'tcard.tmoney.tag',
    descKey: 'tcard.tmoney.d',
  },
  {
    id: 'climate',
    badge: 'Climate',
    color: '#16a34a',
    titleKey: 'tcard.climate.t',
    tagKey: 'tcard.climate.tag',
    descKey: 'tcard.climate.d',
    warnKey: 'tcard.climate.w',
  },
  {
    id: 'wowpass',
    badge: 'WOWPASS',
    color: '#f97316',
    titleKey: 'tcard.wowpass.t',
    tagKey: 'tcard.wowpass.tag',
    descKey: 'tcard.wowpass.d',
  },
  {
    id: 'apple',
    badge: 'Apple Pay',
    color: '#334155',
    titleKey: 'tcard.apple.t',
    tagKey: 'tcard.apple.tag',
    descKey: 'tcard.apple.d',
    warnKey: 'tcard.apple.w',
  },
];

export default function TransitCardCompare() {
  const t = useT();
  return (
    <div className="tr-ccmp">
      <div className="tr-ccmp-best">
        <strong>💡 {t('tcard.bestTitle')}</strong>
        <p>{t('tcard.bestDesc')}</p>
      </div>
      <div className="tr-ccmp-list">
        {CARDS.map(c => (
          <div key={c.id} className="tr-ccmp-item">
            <div className="tr-ccmp-head">
              <span className="tr-badge" style={{ background: c.color }}>{c.badge}</span>
              <b>{t(c.titleKey)}</b>
              <span className="tr-ccmp-tag">{t(c.tagKey)}</span>
            </div>
            <p className="tr-ccmp-desc">{t(c.descKey)}</p>
            {c.warnKey && <p className="tr-ccmp-warn">⚠️ {t(c.warnKey)}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
