'use client';
// 실시간 소식 한 줄: under a stop's / station's header, its reports rolling up every 3 s. Tapping it opens the 이야기 list.
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §9 (ticker rules). Design: docs/design/community-on-app.html
import { useCallback, useEffect, useState } from 'react';
import { groupReports, tickerItems, type ReportGroup, type ReportRow } from '@/lib/community.ts';
import { pollVisible } from '@/lib/poll.ts';

const POLL_MS = 30_000; // slower than arrivals is fine; the CDN shares each place for 20 s
const ROLL_MS = 3000;

/** A place's active reports, grouped; reload(true) skips the CDN once (after my own report). */
export function usePlace(key: string | null) {
  const [groups, setGroups] = useState<ReportGroup[] | null>(null);
  const load = useCallback(async (fresh = false) => {
    if (!key) return;
    const r = await fetch(`/api/community/place?key=${encodeURIComponent(key)}${fresh ? `&fresh=${Date.now()}` : ''}`).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (d?.reports) setGroups(groupReports(d.reports as ReportRow[]));
  }, [key]);
  useEffect(() => {
    setGroups(null);
    if (!key) return;
    return pollVisible(async () => { await load(); return POLL_MS; });
  }, [key, load]);
  return { groups, reload: load };
}

type Props = { groups: ReportGroup[] | null; onOpen: () => void; onReport: () => void };

export default function PlaceTicker({ groups, onOpen, onReport }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const items = groups ? tickerItems(groups, now) : [];
  useEffect(() => {
    if (items.length < 2 || held || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => { setI(x => x + 1); setNow(Date.now()); }, ROLL_MS);
    return () => clearInterval(t);
  }, [items.length, held]);
  if (!groups) return <div className="tick" aria-hidden="true" />; // keeps the row's height while loading
  if (!items.length) return (
    <button className="tick empty" onClick={onReport}><span className="grow">아직 소식이 없어요 · <b>첫 제보 남기기</b></span></button>
  );
  const it = items[i % items.length];
  return (
    <button className="tick" onClick={onOpen} aria-label={`이 장소 소식 ${items.length}개 보기`}
      onPointerDown={() => setHeld(true)} onPointerUp={() => setHeld(false)} onPointerLeave={() => setHeld(false)}>
      <i className="live" aria-hidden="true" />
      <span className="tick-win" aria-live="off">
        <span className="tick-line" key={i}>{it.emoji} {it.text} <small>· {it.meta}</small></span>
      </span>
      <b>소식 {items.length}</b>
    </button>
  );
}
