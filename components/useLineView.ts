'use client';
// One direction of a line from /api/subway/line (position feed, server memory 5 s), shared by the line sheet and the card tracks.
import { useEffect, useRef, useState } from 'react';
import { pollVisible } from '@/lib/poll.ts';
import { legPoint, type Leg } from '@/lib/subway-motion.ts';
import { useT } from '@/lib/i18n/client.tsx';

const POLL_MS = 5_000; // the server keeps a line 5 s

export type LineTrain = { no: string; dest: string; express: boolean; itx: boolean; last: boolean; leg: Leg };
export type LineView = { at: number; rows: string[]; express: number[] | null; special: boolean; mine: number; branches: { at: number; from: string }[]; trains: LineTrain[] };

/** `tick` refetches now. `place` is a train's row now (fractions between stations), never moved back: a poll can land on another
 *  server whose state is older. */
export function useLineView(lineId: string, station: string, updn: string, tick = 0) {
  const tr = useT();
  const [view, setView] = useState<LineView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = useRef(new Map<string, number>());

  useEffect(() => {
    setView(null); setError(null); shown.current.clear();
    if (!lineId || !station || !updn) return; // nothing chosen yet
    let alive = true;
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/subway/line?line=${lineId}&station=${encodeURIComponent(station)}&updn=${encodeURIComponent(updn)}`).catch(() => null);
      const d = r && (await r.json().catch(() => null));
      if (!alive) return null;
      if (r?.ok && d) { setView(d); setError(null); } else setError(tr(d?.error === 'quota' ? 'err.posQuota' : 'subway.posFail'));
      return r?.status === 400 || r?.status === 404 ? null : POLL_MS; // no position feed for this line or station: stop
    });
    return () => { alive = false; stop(); };
  }, [lineId, station, updn, tick]);

  const place = (t: LineTrain, now: number) => {
    const p = Math.max(legPoint(t.leg, now), shown.current.get(t.no) ?? -Infinity);
    shown.current.set(t.no, p);
    return p;
  };
  return { view, error, place };
}
