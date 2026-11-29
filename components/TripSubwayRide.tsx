'use client';
// 길찾기 안내 화면의 지하철 탔어요 (2026-11-29, user: 안내 화면은 그대로 두고 그 위에서 하차 알림을 이어서): the line and direction are
// the way's, so the train I'm on is found in the line's position feed (lib/subway-motion.ts boardedTrain) and its 하차 sheet opens over
// the map with my stop picked. Not sure which train: I pick from the trains due and the one that just left. Two one-off requests.
import { useEffect, useState } from 'react';
import Sheet from './Sheet.tsx';
import RideSheet from './RideSheet.tsx';
import { asTrain, type LineView } from './useLineView.ts';
import { boardedTrain, justPassed, legPoint, PASSED_AT } from '@/lib/subway-motion.ts';
import { POSITION_LINES } from '@/lib/subway-graph.ts';
import { secondsLeft, type SubwayDirection, type SubwayLine, type SubwayTrain } from '@/lib/subway.ts';
import type { TransferNext } from '@/lib/routine-transfer.ts';
import { stationName } from '@/lib/station-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

type Pick = { train: SubwayTrain; from?: string };
type Props = { board: Extract<TransferNext, { kind: 'subway' }>; dest: string; onClose: () => void; onSaved: () => void };

export default function TripSubwayRide({ board, dest, onClose, onSaved }: Props) {
  const t = useT();
  const lang = useLang();
  const [got, setGot] = useState<{ line: SubwayLine; dir: SubwayDirection; left: Pick | null } | null | undefined>(undefined); // null: no trains known
  const [pick, setPick] = useState<Pick | null>(null);

  useEffect(() => {
    let alive = true;
    const json = (u: string) => fetch(u).then(r => (r.ok ? r.json() : null), () => null);
    (async () => {
      const a = await json(`/api/subway/arrivals?name=${encodeURIComponent(board.name)}`);
      const line: SubwayLine | undefined = a?.lines?.find((l: SubwayLine) => l.id === board.lineId);
      const dir = line?.directions.find(d => d.updn === board.updn);
      if (!line || !dir) return alive && setGot(null);
      const v: LineView | null = POSITION_LINES[line.id] && !line.timetable
        ? await json(`/api/subway/line?line=${line.id}&station=${encodeURIComponent(board.name)}&updn=${encodeURIComponent(board.updn)}`) : null;
      const now = Date.now(), pts = v ? v.trains.map(x => ({ t: x, p: legPoint(x.leg, now) })) : [];
      const as = (b: (typeof pts)[number]): Pick => { const at = v!.rows[Math.floor(b.p)] ?? ''; return { train: asTrain(b.t, at), from: b.p >= v!.mine + PASSED_AT ? at : undefined }; };
      const mine = v ? boardedTrain(pts, v.mine) : null, left = v ? justPassed(pts, v.mine) : null;
      if (!alive) return;
      setGot({ line, dir, left: left ? as(left) : null });
      if (mine) setPick(as(mine));
    })();
    return () => { alive = false; };
  }, [board.name, board.lineId, board.updn]);

  if (pick && got) return <RideSheet name={board.name} line={got.line} dir={got.dir} train={pick.train} from={pick.from} pre={dest} onClose={onClose} onSaved={onSaved} />;
  const now = Date.now(), when = (x: SubwayTrain) => {
    const s = secondsLeft(x, now).sec;
    return s === null ? '' : s < 60 ? t('subway.soon') : t('subway.min', { n: Math.round(s / 60) });
  };
  const trains = got ? got.dir.trains.filter(x => x.no) : [];
  return (
    <Sheet label={t('route.pickTrain')} onClose={onClose}>
      <h2>{t('route.pickTrain')}</h2>
      {got === undefined ? <div className="skeleton card-skel" />
        : !got || (!trains.length && !got.left) ? <p className="muted">{t('subway.noTrains')}</p>
        : (
          <div className="tsr-list">
            {got.left && <button className="card tsr-row" onClick={() => setPick(got.left)}><b>{t('subway.justLeft', { dest: stationName(got.left.train.dest, lang) })}</b></button>}
            {trains.map(x => (
              <button key={x.no} className="card tsr-row" onClick={() => setPick({ train: x })}>
                <b>{t('bus.sride.bound', { dest: stationName(x.dest, lang) })}</b><span className="muted">{when(x)}</span>
              </button>
            ))}
          </div>
        )}
    </Sheet>
  );
}
