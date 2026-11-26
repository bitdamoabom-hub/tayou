'use client';
// Station lockers (레일포털 stationLocker, imported into lib/subway-lockers.json): where, and each size's count and fare. Selected line first.
import { useState } from 'react';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName } from '@/lib/station-names.ts';
import type { Locker } from '@/lib/kric.ts';

const SHOWN = 2;
/** "경의중앙선" (portal) = "경의중앙" (our line name). */
const same = (a: string, b?: string) => !!b && a.replace(/선$/, '') === b.replace(/선$/, '');
const SIZE_KEY = { 특대: 'subway.locker.xl', 대: 'subway.locker.l', 중: 'subway.locker.m', 소: 'subway.locker.s' } as const;

export default function StationLockers({ list, line }: { list: Locker[]; line?: string }) {
  const t = useT();
  const lang = useLang();
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => Number(same(b.line, line)) - Number(same(a.line, line)));
  const lines = new Set(list.map(x => x.line));
  const rows = all ? sorted : sorted.slice(0, SHOWN);
  const tels = new Set(list.map(x => x.tel).filter(Boolean));
  const tel = tels.size === 1 ? [...tels][0] : null; // one number for the station, else each place shows its operator's
  const sizeName = (s: string) => (s in SIZE_KEY ? t(SIZE_KEY[s as keyof typeof SIZE_KEY]) : s);
  return (
    <section className="card toilets" aria-label={t('subway.locker.title')}>
      <div className="toilets-h">{t('subway.locker.title')}</div>
      {rows.map((x, i) => {
        const head = [x.floor !== null && t(x.under ? 'subway.toilet.under' : 'subway.toilet.above', { n: x.floor }), lines.size > 1 && lineName(x.line, lang)].filter(Boolean).join(' · ');
        return (
          <div className="toilet" key={i}>
            <div className="toilet-main">
              <b>{head || x.loc}</b>
              {head && x.loc && <span className="muted">{x.loc}</span>}
              <span className="toilet-tags">
                {x.sizes.map(s => [sizeName(s.size), s.count && t('subway.locker.count', { n: s.count }),
                  s.fare && t('subway.locker.fare', { n: s.fare.toLocaleString('en-US') })].filter(Boolean).join(' ')).join(' · ')}
              </span>
              {!tel && x.tel && <span className="toilet-tags">{t('subway.locker.tel', { n: x.tel })}</span>}
            </div>
          </div>
        );
      })}
      {!all && sorted.length > SHOWN && <button className="link-btn" onClick={() => setAll(true)}>{t('subway.toilet.more', { n: sorted.length - SHOWN })}</button>}
      <div className="toilets-src">{tel && `${t('subway.locker.tel', { n: tel })} · `}{t('subway.toilet.source')}</div>
    </section>
  );
}
