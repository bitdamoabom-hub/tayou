'use client';
// 집으로 가기 (docs/tayou-ux-redesign-plan.md 시나리오 C; 시안 "홈 · 집으로"): from here to 내 집, the two soonest ways (the 길찾기
// engine, lib/use-trip.ts) on the card under the sky, and the 길 안내 one tap away on the map.
import { useState } from 'react';
import Link from 'next/link';
import { useTrip } from '@/lib/use-trip.ts';
import { distM, formatDist, type LatLng } from '@/lib/geo.ts';
import type { HomePlace } from '@/lib/prefs.ts';
import { clock } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { Chips, firstText, secsOf } from './TripSheet.tsx';
import { mapTo } from './HomeOut.tsx';
import Tick from './Tick.tsx';

const HERE_M = 500; // closer than this: I'm home

export default function HomeGoHome({ from: here, home, onChange }: { from: LatLng; home: HomePlace; onChange: () => void }) {
  const t = useT();
  const lang = useLang();
  const [from] = useState(here); // the ways found stay while I walk them
  const dist = distM(from, home);
  const trip = useTrip(dist > HERE_M ? from : null, home);
  const ways = trip.options.slice(0, 2);
  return (
    <div className="cmt gh">
      <div className="cmt-top">
        <span>{t('home.go.far', { d: formatDist(dist), name: home.name })}</span>
        <button type="button" className="gh-change" onClick={onChange}>{t('home.go.change')}</button>
      </div>
      {dist <= HERE_M ? <div className="cmt-big">{t('home.go.here')}</div>
        : trip.state !== 'done' ? <><div className="skeleton gh-skel" /><p className="cmt-walk">{t('home.go.finding')}</p></>
        : !ways.length ? <p className="cmt-walk">{trip.err ?? t('home.go.none')}</p>
        : <>
          <div className="cmt-big"><Tick>{ways[0].first === null ? t('route.total', { n: Math.max(1, Math.round(secsOf(ways[0]) / 60)) })
            : t('home.go.leave', { when: firstText(t, ways[0].first) })}</Tick></div>
          <ul className="gh-ways">
            {ways.map(o => (
              <li key={o.key}>
                <Chips rides={o.rides} />
                <small>{t('route.total', { n: Math.max(1, Math.round(secsOf(o) / 60)) })} · {t('route.arrive', { time: clock(lang, Date.now() + secsOf(o) * 1000) })}</small>
              </li>
            ))}
          </ul>
        </>}
      {dist > HERE_M && <div className="cmt-act"><Link className="hh-qalert" href={mapTo({ ...home, name: t('home.go.homeName') })}>{t('home.go.btn')}</Link></div>}
    </div>
  );
}
