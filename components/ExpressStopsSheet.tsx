'use client';
// 급행 정차역 시트: "급행 ›" on an express train → where it stops from here to its terminal. Plan: docs/superpowers/plans/2026-11-18-express-stops-sheet.md
import { useEffect, useState } from 'react';
import { kindText, type SubwayDirection, type SubwayLine, type SubwayTrain } from '@/lib/subway.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName, stationName } from '@/lib/station-names.ts';
import Sheet from './Sheet.tsx';

type Props = { name: string; line: SubwayLine; dir: SubwayDirection; train: SubwayTrain; onClose: () => void; onRide?: () => void };
type Stops = { stops: string[] | null; unsure: string[] };

const FOLD_OVER = 10, HEAD = 5, TAIL = 2;

export default function ExpressStopsSheet({ name, line, dir, train, onClose, onRide }: Props) {
  const t = useT();
  const lang = useLang();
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
        <span className="xs-dot" aria-hidden />{stationName(s, lang)}
        {unsure && <small>{t('subway.xs.varies')}</small>}{last && <small>{t('subway.xs.end')}</small>}
      </li>
    );
  };

  const dest = stationName(train.dest, lang), kind = kindText(train.kind, t);
  return (
    <Sheet label={t('subway.stopsAria', { dest, kind })} onClose={onClose}>
      <h2>{t('subway.xs.h', { dest, kind })}</h2>
      {stops && <div className="muted">{t('subway.xs.count', { name: stationName(name, lang), n: stops.length, line: lineName(line.name, lang) })}</div>}
      {data === undefined ? <div className="skeleton pick-skel" />
        : !stops?.length ? <p className="muted">{t('subway.xs.none')}</p>
        : (
          <ol className="xs-list" style={{ ['--xs-color' as string]: line.color }}>
            <li className="end"><span className="xs-dot" aria-hidden />{stationName(name, lang)}<small>{t('subway.xs.here')}</small></li>
            {shown!.map((s, i) => s === null
              ? <li key="fold" className="fold"><button className="link-btn" onClick={() => setOpen(true)}>{t('subway.xs.more', { n: stops.length - HEAD - TAIL })}</button></li>
              : row(s, i))}
          </ol>
        )}
      {!!data?.unsure?.length && <p className="when-hint">{t('subway.xs.note')}</p>}
      {onRide && !!stops?.length && (
        <div className="sheet-actions"><button className="btn ghost" onClick={onRide} style={{ flex: 1 }}>{t('subway.xs.ride')}</button></div>
      )}
    </Sheet>
  );
}
