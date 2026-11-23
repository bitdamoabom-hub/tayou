'use client';
// 하차 알림: "탔어요" on a train → pick where to get off and when to be told. Plan: docs/superpowers/plans/2026-11-17-subway-ride-alert.md
import { useEffect, useState } from 'react';
import type { SubwayDirection, SubwayLine, SubwayTrain } from '@/lib/subway.ts';
import { isExpressKind } from '@/lib/subway-express.ts';
import { markTransfer } from '@/lib/routine.ts';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';
import { track } from '@/lib/track.ts';
import { nearestAhead, rideDests } from '@/lib/routine-transfer.ts';

export type Ride = { lineId: string; updn: string; trainNo: string; destName: string; before: 0 | 1 | 2 };
export const BEFORE_TEXT = { 2: '2정거장 전', 1: '1정거장 전', 0: '도착할 때' } as const;

type Props = { name: string; line: SubwayLine; dir: SubwayDirection; train: SubwayTrain; from?: string; onClose: () => void; onSaved: (r: Ride) => void };

export default function RideSheet({ name, line, dir, train, from, onClose, onSaved }: Props) {
  const express = isExpressKind(train.kind);
  const [stops, setStops] = useState<string[] | null | undefined>(undefined);
  const [dest, setDest] = useState('');
  const [before, setBefore] = useState<0 | 1 | 2>(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams({ line: line.id, updn: dir.updn, board: name, term: train.dest, express: express ? '1' : '0', special: train.kind === '특급' ? '1' : '0' });
    // A train that already left (from = where it is now): only the stations still ahead of it.
    const ahead = (xs: string[]) => (from && xs.includes(from) ? xs.slice(xs.indexOf(from) + 1) : xs);
    fetch(`/api/subway/ride-stops?${q}`).then(r => r.json()).then(d => setStops(d.stops ? ahead(d.stops) : null), () => setStops(null));
  }, [line.id, dir.updn, name, train.dest, express, train.kind, from]);
  const [mine, setMine] = useState<string[]>([]); // where my routines get off this line and direction, picked for me
  useEffect(() => {
    fetch('/api/routines').then(r => (r.ok ? r.json() : null)).then(j => j && setMine(rideDests(j.routines ?? [], { kind: 'subway', lineId: line.id, updn: dir.updn })
      .map(d => d.name)), () => {});
  }, [line.id, dir.updn]);
  useEffect(() => { const n = nearestAhead(stops ?? [], mine); if (n) setDest(d => d || n); }, [stops, mine]);

  async function save() {
    if (!dest) return setError('내릴 역을 골라 주세요.');
    setBusy(true); setError(null);
    const r = await fetch('/api/subway/rides', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lineId: line.id, updn: dir.updn, trainNo: train.no, board: name, dest, term: train.dest, express, special: train.kind === '특급', before }),
    }).catch(() => null);
    setBusy(false);
    const d = await r?.json().catch(() => null);
    if (r?.ok) track('ride_start', { mode: 'subway', transfer: !!d?.transferOff });
    if (r?.ok && d?.transferOff) markTransfer(d.transferOff); // home shows the next ride (lib/routine.ts)
    if (r?.ok) return onSaved({ lineId: line.id, updn: dir.updn, trainNo: train.no, destName: dest, before });
    setError(d?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <Sheet label="하차 알림 만들기" full onClose={onClose}>
      <h2>하차 알림</h2>
      <div className="muted">{line.name} {train.dest}행{express ? ` ${train.kind}` : ''} · 열차 {train.no}</div>
      <div className="field rt-form">
        <label htmlFor="ride-dest">어디서 내리세요?</label>
        {stops === undefined ? <div className="skeleton pick-skel" />
          : !stops?.length ? <p className="muted">이 열차가 가는 역을 찾지 못했어요.</p>
          : (
            <select id="ride-dest" value={dest} onChange={e => setDest(e.target.value)}>
              <option value="" disabled>역 고르기</option>
              {stops.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
      </div>
      <div className="field">
        <label>언제 알려드릴까요?</label>
        <div className="seg">
          {([2, 1, 0] as const).map(b => <button key={b} aria-pressed={before === b} onClick={() => setBefore(b)}>{BEFORE_TEXT[b]}</button>)}
        </div>
        <p className="when-hint">{before === 0 ? '역에 들어설 때 보내요. 30초쯤 늦을 수 있어요.' : '그 역에 열차가 닿으면 보내요. 역 사이가 짧으면 한 역 일찍 보내요.'}</p>
      </div>
      <p className="muted">알림을 보내면 끝나요. 3시간이 지나거나 열차 위치를 놓치면 저절로 꺼져요.</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={save} disabled={busy || !stops?.length} style={{ flex: 2 }}>{busy ? '저장 중…' : '하차 알림 켜기'}</button>
      </div>
    </Sheet>
  );
}
