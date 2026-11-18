'use client';
// /s/<token>: a friend's bus or train on its way to where they get off. Polls every 15 s while visible. Plan: docs/superpowers/plans/2026-11-18-share-trip.md
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { pollVisible } from '@/lib/poll.ts';

type View = { state: 'ended' } | { state: 'moving' | 'arrived' | 'lost'; kind: 'bus' | 'subway'; label: string; destName: string; plate: string | null;
  stopsLeft: number | null; sec: number | null; at: number };

const POLL_MS = 15_000;

export default function ShareView({ token }: { token: string }) {
  const [v, setV] = useState<View | null | undefined>(undefined);
  useEffect(() => pollVisible(async () => {
    const r = await fetch(`/api/shares/${encodeURIComponent(token)}`).catch(() => null);
    const d: View | null = r?.ok ? await r.json() : null;
    setV(old => d ?? old ?? null);
    return d?.state === 'ended' ? null : POLL_MS;
  }), [token]);

  if (v === undefined) return <div className="page"><div className="skeleton card-skel" /></div>;
  if (!v || v.state === 'ended') return (
    <div className="page share">
      <div className="card share-card"><div className="share-big">끝난 공유예요</div><p className="muted">도착했거나 보낸 사람이 공유를 끝냈어요.</p></div>
      <Link className="btn block" href="/">타유로 내 버스·지하철 보기</Link>
    </div>
  );
  const ico = v.kind === 'bus' ? '🚌' : '🚇';
  return (
    <div className="page share">
      <div className="card share-card" aria-live="polite">
        <div className="muted">{ico} {v.label}{v.plate ? ` · ${v.plate}` : ''} 타고 가는 중</div>
        <div className="share-dest"><b>{v.destName}</b>까지</div>
        <div className="share-big">
          {v.state === 'arrived' ? '도착했어요 🎉'
            : v.state === 'lost' ? '위치를 잠시 못 받고 있어요'
            : <>{v.stopsLeft}정거장{v.sec !== null && <span className="share-min"> · 약 {Math.max(1, Math.round(v.sec / 60))}분</span>}</>}
        </div>
        <p className="muted share-at">{new Date(v.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 기준 · 15초마다 새로 고쳐요</p>
      </div>
      <Link className="btn ghost block" href="/">타유로 내 버스·지하철 보기</Link>
    </div>
  );
}
