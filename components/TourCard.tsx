'use client';
// 외국어 홈 첫 카드: 어디 가세요(명소·역 검색) + 인기 명소 6곳 + 공항으로. Each chip starts directions on the map (lib/tour-spots.ts).
import Link from 'next/link';
import { Plane, Search } from 'lucide-react';
import { AIRPORTS, SPOTS, spotHref, type Spot } from '@/lib/tour-spots.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { track } from '@/lib/track.ts';

export default function TourCard() {
  const t = useT(), lang = useLang();
  const chips = (list: Spot[], kind: string) => (
    <div className="tour-chips">
      {list.map(s => <Link key={s.key} className="tour-chip" href={spotHref(s, lang)} onClick={() => track('tour_pick', { kind })}>{s.name[lang]}</Link>)}
    </div>
  );
  return (
    <div className="card tour">
      <Link className="tour-ask" href="/map?go=1">
        <Search size={20} aria-hidden /><span><b>{t('home.tour.title')}</b><small>{t('home.tour.sub')}</small></span>
      </Link>
      {chips(SPOTS, 'spot')}
      <p className="tour-air"><Plane size={15} aria-hidden /> {t('home.tour.airport')}</p>
      {chips(AIRPORTS, 'airport')}
    </div>
  );
}
