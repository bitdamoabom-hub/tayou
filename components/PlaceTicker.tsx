'use client';
// 실시간 소식 한 줄: under a stop's / station's header, its reports and posts rolling up every 3 s. Tapping it opens the 이야기 list.
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §9 (ticker rules). Design: docs/design/community-on-app.html
import { startTransition, useCallback, useEffect, useState } from 'react';
import { groupReports, tickerItems, type PostRow, type ReportGroup, type ReportRow, type TickerItem } from '@/lib/community.ts';
import { loadCommunityMe } from '@/lib/community-client.ts';
import { pollVisible } from '@/lib/poll.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

const POLL_MS = 30_000; // slower than arrivals is fine; the CDN shares each place for 20 s
const ROLL_MS = 3000;

/** A place's active reports (grouped) and posts; people I blocked are left out. reload(true) skips the CDN once (after I wrote). */
export function usePlace(key: string | null) {
  const [data, setData] = useState<{ groups: ReportGroup[]; posts: PostRow[] } | null>(null);
  const load = useCallback(async (fresh = false) => {
    if (!key) return;
    const [r, me] = await Promise.all([
      fetch(`/api/community/place?key=${encodeURIComponent(key)}${fresh ? `&fresh=${Date.now()}` : ''}`).catch(() => null),
      loadCommunityMe(),
    ]);
    const d = await r?.json().catch(() => null);
    const blocked = new Set(me?.blocked ?? []);
    if (d?.reports) startTransition(() => setData({ groups: groupReports(d.reports as ReportRow[]), posts: ((d.posts ?? []) as PostRow[]).filter(p => !blocked.has(p.author)) }));
  }, [key]);
  useEffect(() => {
    setData(null);
    if (!key) return;
    return pollVisible(async () => { await load(); return POLL_MS; });
  }, [key, load]);
  return { groups: data?.groups ?? null, posts: data?.posts ?? null, reload: load };
}

/** acc: 서울시 incidents nearby (CityInfo incidentTicks), rolled before reports and posts; tapping one calls onAcc. */
type Props = { groups: ReportGroup[] | null; posts?: PostRow[] | null; acc?: TickerItem[]; onOpen: () => void; onReport: () => void; onAcc?: () => void };

export default function PlaceTicker({ groups, posts, acc = [], onOpen, onReport, onAcc }: Props) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const items = [...acc, ...(groups ? tickerItems(groups, posts ?? [], now, t) : [])];
  useEffect(() => {
    if (items.length < 2 || held || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => { setI(x => x + 1); setNow(Date.now()); }, ROLL_MS);
    return () => clearInterval(t);
  }, [items.length, held]);
  if (!groups && !acc.length) return <div className="tick" aria-hidden="true" />; // keeps the row's height while loading
  if (!items.length) return (
    <button className="tick empty" onClick={onReport}><span className="grow">{rich(t('home.tick.empty'))}</span></button>
  );
  const at = i % items.length, it = items[at], isAcc = at < acc.length;
  return (
    <button className={`tick${isAcc ? ' acc' : ''}`} onClick={isAcc && onAcc ? onAcc : onOpen}
      aria-label={isAcc ? t('home.tick.accLabel', { text: it.text, meta: it.meta }) : t('home.tick.label', { n: items.length })}
      onPointerDown={() => setHeld(true)} onPointerUp={() => setHeld(false)} onPointerLeave={() => setHeld(false)}>
      <i className="live" aria-hidden="true" />
      <span className="tick-win" aria-live="off">
        <span className="tick-line" key={i}>{it.emoji} {it.text} <small>· {it.meta}</small></span>
      </span>
      <b>{t('home.tick.count', { n: items.length })}</b>
    </button>
  );
}
