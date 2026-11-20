'use client';
// Home: every favorite as a name chip in one swipeable line — bus stops, then subway stations, in saved order. A chip opens
// that stop or station. No times on purpose: one poll per chip would grow the daily API quotas with the number of favorites.
import Link from 'next/link';
import { favLabel, type Favorite } from '@/lib/favorites.ts';
import { subwayFavLabel, type SubwayFav } from '@/lib/subway-favorites.ts';
import { Bus, TrainFront } from 'lucide-react';

export default function FavRow({ bus, subway, onEdit }: { bus: Favorite[]; subway: SubwayFav[]; onEdit: () => void }) {
  if (!bus.length && !subway.length) return null;
  return (
    <section aria-label="즐겨찾기">
      <div className="fav-title"><span>즐겨찾기</span><button type="button" onClick={onEdit}>편집</button></div>
      <div className="fav-chips">
        {bus.map(f => <Link key={`b${f.region}:${f.id}`} className="fav-chip" href={`/buses?stop=${f.region}:${f.id}`}><Bus size={14} aria-hidden />{favLabel(f)}</Link>)}
        {subway.map(s => <Link key={`s${s.name}`} className="fav-chip" href={`/subway?station=${encodeURIComponent(s.name)}`}><TrainFront size={14} aria-hidden />{subwayFavLabel(s)}</Link>)}
      </div>
    </section>
  );
}
