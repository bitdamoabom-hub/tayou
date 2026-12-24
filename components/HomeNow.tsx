'use client';
// Home's "지금" card: a 지연·무정차 notice or tonight's last train (lib/home-now.ts picks which; my bus is in HomeHero).
import Link from 'next/link';
import { favLabel, type Favorite } from '@/lib/favorites.ts';
import type { MyBusPick } from '@/lib/my-bus.ts';
import { rangeText } from '@/lib/eta.ts';
import { leaveBy } from '@/lib/home-now.ts';
import { clockText } from '@/lib/subway-tt.ts';
import { LINES } from '@/lib/subway.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { minText, useDeparture, VERDICT } from './useDeparture.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Tr } from '@/lib/i18n/index.ts';

const TRACK_MAX = 7; // dots between the bus and my stop; farther buses show "…"

export type NoticeNow = { title: string; lines: string[]; here: boolean; startsAt: number };
export type LastNow = { name: string; lineId: string; heading: string; time: string; minutes: number; walkMin: number | null };

export const hm = (min: number, t: Tr) =>
  (min >= 60 ? t('home.hm', { h: Math.floor(min / 60), m: Math.round(min % 60) }) : t('home.min', { n: Math.round(min) }));

function Kicker({ tone, label, place }: { tone: 'accent' | 'warn' | 'danger'; label: string; place: string }) {
  return (
    <div className="now-kicker">
      <span className={`now-dot ${tone}`} aria-hidden />
      <span>{label}</span>
      <span className="now-place">{place}</span>
    </div>
  );
}

export function NowNotice({ station, notice }: { station: string; notice: NoticeNow }) {
  const t = useT();
  const lang = useLang();
  const ago = Math.max(0, Math.round((Date.now() - notice.startsAt) / 60_000));
  const lines = notice.lines.map(l => lineName(LINES[l]?.name ?? l, lang)).join(' · ');
  return (
    <Link className="now alarm" href="/subway" aria-label={t('home.now.noticeLabel', { title: notice.title })}>
      <Kicker tone="danger" label={t('home.now.notice')} place={stationLabel(station, lang)} />
      <div className="now-title">{notice.title}</div>
      <div className="now-verdict danger">
        <span className="now-dot" aria-hidden />
        <span>{notice.here ? <b>{t('home.now.skip')}</b> : <b>{lines}</b>}{ago < 600 && ` · ${ago < 1 ? t('home.now.justNow') : t('home.now.ago', { n: ago })}`}</span>
      </div>
      <div className="now-foot">{t('home.now.details')}</div>
    </Link>
  );
}

export function NowLast({ last }: { last: LastNow }) {
  const t = useT();
  const lang = useLang();
  const line = LINES[last.lineId];
  return (
    <Link className="now night" href="/subway" aria-label={t('home.now.lastLabel', { t: clockText(last.time) })}>
      <Kicker tone="warn" label={t('home.now.last')} place={stationLabel(last.name, lang)} />
      <div className="now-main">
        <div className="now-what">
          <b className="now-route">{line ? lineName(line.name, lang) : t('home.subway')}</b>
          <span className="now-sub">{t('home.toward', { dest: stationName(last.heading, lang) })}</span>
        </div>
        <div className="now-eta">
          <div className="now-num"><b className="now-clock">{clockText(last.time)}</b></div>
          <span className="now-sub">{t('home.now.left', { t: hm(last.minutes, t) })}</span>
        </div>
      </div>
      <div className="now-verdict warn">
        <span className="now-dot" aria-hidden />
        {last.walkMin
          ? <span>{t('home.walk', { n: last.walkMin })} · <b>{t('home.now.leaveBy', { t: leaveBy(last.time, last.walkMin) })}</b></span>
          : <span>{t('home.now.walkUnset')}</span>}
      </div>
    </Link>
  );
}
