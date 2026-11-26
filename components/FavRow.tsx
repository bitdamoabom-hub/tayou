'use client';
// Home: every favorite as a name chip in one swipeable line — bus stops, then subway stations, in saved order. A chip opens
// that stop or station. No times on purpose: one poll per chip would grow the daily API quotas with the number of favorites.
import Link from 'next/link';
import { favLabel, type Favorite } from '@/lib/favorites.ts';
import { subwayFavLabel, type SubwayFav } from '@/lib/subway-favorites.ts';
import { Bus, TrainFront } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';

export default function FavRow({ bus, subway, onEdit }: { bus: Favorite[]; subway: SubwayFav[]; onEdit: () => void }) {
  const t = useT();
  if (!bus.length && !subway.length) return null;
  return (
    <section aria-label={t('bus.favRow.title')}>
      <div className="fav-title"><span>{t('bus.favRow.title')}</span><button type="button" onClick={onEdit}>{t('bus.favRow.edit')}</button></div>
      <div className="fav-chips">
        {bus.map(f => <Link key={`b${f.region}:${f.id}`} className="fav-chip" href={`/buses?stop=${f.region}:${f.id}`}><Bus size={14} aria-hidden />{favLabel(f)}</Link>)}
        {subway.map(s => <Link key={`s${s.name}`} className="fav-chip" href={`/subway?station=${encodeURIComponent(s.name)}`}><TrainFront size={14} aria-hidden />{subwayFavLabel(s)}</Link>)}
      </div>
    </section>
  );
}
