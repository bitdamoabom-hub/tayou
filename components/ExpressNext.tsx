'use client';
// "급행만" when the arrival API lists no express train: the next ones estimated from train positions (/api/subway/express).
import { useEffect, useState } from 'react';
import { pollVisible } from '@/lib/poll.ts';

const POLL_MS = 15_000; // same as the arrival card
type Next = { no: string; dest: string; sec: number };

export default function ExpressNext({ lineId, station, updn }: { lineId: string; station: string; updn: string }) {
  const [got, setGot] = useState<{ at: number; trains: Next[] } | null | 'error'>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let alive = true;
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/subway/express?line=${lineId}&station=${encodeURIComponent(station)}&updn=${encodeURIComponent(updn)}`).catch(() => null);
      const d = r?.ok ? await r.json().catch(() => null) : null;
      if (alive) setGot(d ?? 'error');
      return POLL_MS;
    });
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; stop(); clearInterval(t); };
  }, [lineId, station, updn]);

  if (got === null) return <p className="muted ex-next">급행 위치를 찾고 있어요…</p>;
  if (got === 'error') return <p className="muted ex-next">급행 위치를 불러오지 못했어요.</p>;
  const trains = got.trains.map(t => ({ ...t, left: Math.max(0, t.sec - Math.round((now - got.at) / 1000)) }));
  if (!trains.length) return <p className="muted ex-next">지금 오는 급행이 없어요</p>;
  return (
    <>
      {trains.map(t => (
        <div className="sub-train" key={t.no}>
          <span className={`big${t.left < 180 ? '' : ' later'}`}>{t.left < 60 ? '곧' : `약 ${Math.round(t.left / 60)}분`}</span>
          <span className="grow"><b>{t.dest}행</b><span className="pill on">급행</span><span className="sub">열차 위치로 추정</span></span>
        </div>
      ))}
    </>
  );
}
