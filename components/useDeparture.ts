'use client';
// Whether to leave now for a bus (lib/eta.ts), live. Shared by the bus screen's panel (BusSign) and the home cards.
import { useEffect, useRef, useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import { etaBand, keepGo, verdict, type Verdict } from '@/lib/eta.ts';
import type { Tr } from '@/lib/i18n/index.ts';

export const minText = (sec: number, t: Tr) => (sec < 60 ? t('home.soon') : t('home.min', { n: Math.round(sec / 60) }));
export const VERDICT: Record<Verdict['kind'], (v: Verdict, t: Tr) => string> = {
  relaxed: (v, t) => t('home.verdict.relaxed', { n: Math.floor(v.leaveIn / 60) }),
  go: (_, t) => t('home.verdict.go'),
  hurry: (_, t) => t('home.verdict.hurry'),
  'if-late': (_, t) => t('home.verdict.ifLate'),
  missed: (_, t) => t('home.verdict.missed'),
};

/** Live band + departure verdict for the arrival's first bus (and the next one when this one's missed), ticking every second.
 *  The verdict is held at "지금 나가세요" per bus (lib/eta.ts keepGo). */
export function useDeparture(a: Arrival, walkMin: number | null, fetchedAt: Date) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const elapsed = Math.max(0, (now - fetchedAt.getTime()) / 1000);
  const band = etaBand(a.predictTimeSec1, a.locationNo1, elapsed);
  const key = `${a.routeId}:${a.plateNo1 ?? ''}`;
  const go = useRef<{ key: string; leaveIn: number } | null>(null);
  if (go.current && go.current.key !== key) go.current = null;
  const v = band && walkMin ? keepGo(go.current?.leaveIn ?? null, verdict(band, walkMin * 60, a.locationNo1)) : null;
  if (v?.kind === 'go' && !go.current) go.current = { key, leaveIn: v.leaveIn };
  if (v && v.kind !== 'go' && v.kind !== 'relaxed') go.current = null;
  const band2 = etaBand(a.predictTimeSec2, a.locationNo2, elapsed);
  const v2 = v?.kind === 'missed' && band2 && walkMin ? verdict(band2, walkMin * 60, a.locationNo2) : null;
  return { band, v, band2, v2, key };
}
