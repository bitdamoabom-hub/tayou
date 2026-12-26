'use client';
// The end of the home: 아까 본 곳 (this device only) and the doors to the 버스 and 지하철 screens.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { clearSeen, readSeen, SEEN_SHOWN, type Seen } from '@/lib/seen.ts';
import { stationLabel } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { Face } from './HomeNear.tsx';

/** favs: keys already in the 즐겨찾기 row above. */
export default function HomeLower({ favs }: { favs: Set<string> }) {
  const t = useT();
  const lang = useLang();
  const [seen, setSeen] = useState<Seen[]>([]);
  useEffect(() => setSeen(readSeen()), []);
  const show = seen.filter(s => !favs.has(s.key)).slice(0, SEEN_SHOWN);
  return (
    <div className="hl">
      {show.length > 0 && (
        <section aria-label={t('home.seen.title')}>
          <div className="fav-title"><span>{t('home.seen.title')}</span><button type="button" onClick={() => { clearSeen(); setSeen([]); }}>{t('home.seen.clear')}</button></div>
          <div className="fav-chips">
            {show.map(s => (
              <Link key={s.key} className="fav-chip" href={s.href}>
                {s.kind !== 'route' && <Face lines={s.kind === 'station' ? [] : undefined} />}
                {s.kind === 'station' ? stationLabel(s.name, lang) : s.kind === 'stop' ? stopLabel(s.name) : t('home.seen.bus', { no: s.name })}
              </Link>
            ))}
          </div>
        </section>
      )}
      <nav className="hl-doors">
        <Link href="/buses"><Face />{t('home.bus')}<ChevronRight size={18} aria-hidden /></Link>
        <Link href="/subway"><Face lines={[]} />{t('home.subway')}<ChevronRight size={18} aria-hidden /></Link>
      </nav>
    </div>
  );
}
