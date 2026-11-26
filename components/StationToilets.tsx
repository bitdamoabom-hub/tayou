'use client';
// Station restrooms (레일포털 stationToilet, imported into lib/subway-toilets.json): inside the gates first, the selected line first.
import { useState } from 'react';
import { Baby } from 'lucide-react';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName } from '@/lib/station-names.ts';
import type { Toilet } from '@/lib/kric.ts';

const SHOWN = 3;
/** "경의중앙선" (portal) = "경의중앙" (our line name). */
const same = (a: string, b?: string) => !!b && a.replace(/선$/, '') === b.replace(/선$/, '');

export default function StationToilets({ list, line }: { list: Toilet[]; line?: string }) {
  const t = useT();
  const lang = useLang();
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => Number(b.inside) - Number(a.inside) || Number(same(b.line, line)) - Number(same(a.line, line)));
  const lines = new Set(list.map(x => x.line));
  const rows = all ? sorted : sorted.slice(0, SHOWN);
  return (
    <section className="card toilets" aria-label={t('subway.toilet.title')}>
      <div className="toilets-h">{t('subway.toilet.title')}</div>
      {rows.map((x, i) => (
        <div className="toilet" key={i}>
          <span className={`pill${x.inside ? ' on' : ''}`}>{t(x.inside ? 'subway.toilet.inside' : 'subway.toilet.outside')}</span>
          <div className="toilet-main">
            <b>{[x.floor !== null && t(x.under ? 'subway.toilet.under' : 'subway.toilet.above', { n: x.floor }),
              x.exit && t('subway.toilet.exit', { n: x.exit }), lines.size > 1 && lineName(x.line, lang)].filter(Boolean).join(' · ')}</b>
            {x.loc && <span className="muted">{x.loc}</span>}
            <span className="toilet-tags">
              {[x.men && t('subway.toilet.men'), x.women && t('subway.toilet.women')].filter(Boolean).join(' · ')}
              {x.diaper && <> · <Baby size={13} aria-hidden /> {t('subway.toilet.diaper')}</>}
            </span>
          </div>
        </div>
      ))}
      {!all && sorted.length > SHOWN && <button className="link-btn" onClick={() => setAll(true)}>{t('subway.toilet.more', { n: sorted.length - SHOWN })}</button>}
      <div className="toilets-src">{t('subway.toilet.source')}</div>
    </section>
  );
}
