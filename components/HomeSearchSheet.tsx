'use client';
// "어디 가세요?" on the home: the 지도 tab's one search in a sheet. A place or station is where I'm going; a stop opens its buses.
import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import type { Place } from '@/lib/attractions.ts';
import type { LatLng } from '@/lib/geo.ts';
import { mergeHits } from '@/lib/map-search.ts';
import { readRecent, removeRecent, saveRecent } from '@/lib/recent-places.ts';
import { useSearchAll } from '@/lib/use-search-all.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { hitRow, stationPlace } from './search-rows.tsx';
import SearchSuggest from './SearchSuggest.tsx';
import Sheet from './Sheet.tsx';
import type { Station } from './StationSheet.tsx';

export default function HomeSearchSheet({ me, onDest, onStop, onClose }: { me: LatLng | null; onDest: (p: Place) => void; onStop: (s: Station) => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState(readRecent);
  const found = useSearchAll(q, { at: () => me, lang });
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []); // the sheet is still sliding in
  const hits = mergeHits(found.subway, found.places, found.stops);
  const before = q.trim() ? null : recent;
  const go = (p: Place) => { saveRecent(p); onDest(p); };
  const pick = (i: number) => {
    if (before) return before[i] && go(before[i]);
    const h = hits?.[i];
    if (h?.kind === 'bus') onStop(h.v);
    else if (h) go(h.kind === 'subway' ? stationPlace(h.v, t, lang) : h.v);
  };
  return (
    <Sheet label={t('bus.map.searchAll')} onClose={onClose} full>
      <div className="ho-find">
        <SearchSuggest inputRef={input} value={q} onChange={setQ} onClear={() => { setQ(''); input.current?.focus(); }} searching={found.searching}
          placeholder={t('home.out.ask')} ariaLabel={t('bus.map.searchAll')} onPick={pick}
          items={before ? (before.length ? before.map(p => ({ key: `recent-${p.id}`, title: p.name, icon: <Clock aria-hidden />, meta: [t('route.recent'), p.cat].filter(Boolean).join(' · '),
            onRemove: () => setRecent(removeRecent(p.id)) })) : null)
            : hits && hits.map(h => hitRow(h, found.stops ?? [], t, lang))} />
      </div>
    </Sheet>
  );
}
