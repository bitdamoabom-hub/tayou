'use client';
// 급행 정차역 시트: "급행 ›" on an express train → where it stops from here to its terminal. Plan: docs/superpowers/plans/2026-11-18-express-stops-sheet.md
import { useEffect, useState } from 'react';
import type { SubwayDirection, SubwayLine, SubwayTrain } from '@/lib/subway.ts';
import Sheet from './Sheet.tsx';

type Props = { name: string; line: SubwayLine; dir: SubwayDirection; train: SubwayTrain; onClose: () => void; onRide?: () => void };
type Stops = { stops: string[] | null; unsure: string[] };

const FOLD_OVER = 10, HEAD = 5, TAIL = 2;

export default function ExpressStopsSheet({ name, line, dir, train, onClose, onRide }: Props) {
  const [data, setData] = useState<Stops | null | undefined>(undefined);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams({ line: line.id, updn: dir.updn, board: name, term: train.dest, express: '1', special: train.kind === '특급' ? '1' : '0' });
    fetch(`/api/subway/ride-stops?${q}`).then(r => r.json()).then((d: Stops) => setData(d), () => setData(null));
  }, [line.id, dir.updn, name, train.dest, train.kind]);

  const stops = data?.stops ?? null;
  const fold = !open && stops && stops.length > FOLD_OVER;
  const shown = stops && fold ? [...stops.slice(0, HEAD), null, ...stops.slice(-TAIL)] : stops;
  const row = (s: string, i: number) => {
    const last = i === shown!.length - 1;
    const unsure = !last && !!data!.unsure?.includes(s);
    return (
      <li key={s} className={unsure ? 'q' : last ? 'end' : ''}>
        <span className="xs-dot" aria-hidden />{s}
        {unsure && <small>열차마다 다름</small>}{last && <small>종착</small>}
      </li>
    );
  };

  return (
    <Sheet label={`${train.dest}행 ${train.kind}이 서는 역`} onClose={onClose}>
      <h2>{train.dest}행 {train.kind} · 서는 역</h2>
      {stops && <div className="muted">{name}부터 {stops.length}개 역 · {line.name}</div>}
      {data === undefined ? <div className="skeleton pick-skel" />
        : !stops?.length ? <p className="muted">이 열차가 서는 역을 찾지 못했어요.</p>
        : (
          <ol className="xs-list" style={{ ['--xs-color' as string]: line.color }}>
            <li className="end"><span className="xs-dot" aria-hidden />{name}<small>여기</small></li>
            {shown!.map((s, i) => s === null
              ? <li key="fold" className="fold"><button className="link-btn" onClick={() => setOpen(true)}>⋮ {stops.length - HEAD - TAIL}개 역 더 보기</button></li>
              : row(s, i))}
          </ol>
        )}
      {!!data?.unsure?.length && <p className="when-hint">"열차마다 다름"은 이 급행이 어느 노선인지에 따라 서기도 하고 지나치기도 하는 역이에요.</p>}
      {onRide && !!stops?.length && (
        <div className="sheet-actions"><button className="btn ghost" onClick={onRide} style={{ flex: 1 }}>이 열차로 하차 알림</button></div>
      )}
    </Sheet>
  );
}
