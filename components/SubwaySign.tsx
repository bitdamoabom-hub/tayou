'use client';
// 역 화면's track panel: the line's colour all over, my station's sign in the middle, both directions' trains moving past it.
// Upper lane = 하행·외선 (moves left), lower lane = 상행·내선 (moves right). Colours, places and words: lib/subway-sign.ts.
// Design: docs/design/subway-samples-2026-12-24/night.html. The columns below it say the same in words, so the track is aria-hidden.
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { nameLines, sideNames, signX, SIDE, toneVars, type SignState, type SignView } from '@/lib/subway-sign.ts';
import { stationShort } from '@/lib/station-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { LineView } from './useLineView.ts';

/** rel: stations past mine, minus = still coming (signSpot). */
export type SignTrain = { key: string; rel: number; state: SignState; moving: boolean; express: boolean };
export type SignLane = { view: LineView | null; heading: string; trains: SignTrain[] };

const WORD = { 진입: 'subway.sign.in', 도착: 'subway.sign.at', 출발: 'subway.sign.out' } as const;
const NEAR = 4.2; // stations past which a train is off the panel

export default function SubwaySign({ color, station, left, right, picked, plain, children }: {
  color: string; station: string; left?: SignLane; right?: SignLane; picked?: string;
  plain?: boolean; // no positions on this line (timetable, or none running): the sign with the two headings, no trains
  children: ReactNode; // the line tabs
}) {
  const tr = useT(), lang = useLang();
  const lines = (n: string, max: number) => (lang === 'ko' ? nameLines(n.replace(/\(.*\)$/, ''), max) : [stationShort(n, lang)])
    .map((x, i) => <Fragment key={i}>{i > 0 && <br />}{x}</Fragment>);
  const names = { l: sideNames(right?.view ?? null, left?.view ?? null), r: sideNames(left?.view ?? null, right?.view ?? null) };
  const stops = new Set([left?.view, right?.view].flatMap(v => (v as SignView & LineView | null)?.express?.map(i => v!.rows[i]) ?? []));
  const room = { l: names.l?.length ?? SIDE + 1, r: names.r?.length ?? SIDE + 1 }; // a terminus: the lanes end there too
  const edge = (n: number, side: number) => (n < SIDE ? signX(side * n) : 50 + side * 50);
  const here = (l?: SignLane) => l?.trains.some(t => t.state === '도착');
  const me = lines(station, 4);
  return (
    <div className="sw-panel" style={toneVars(color) as CSSProperties}>
      <div className="sw-tabs" role="group" aria-label={tr('subway.lines')}>{children}</div>
      <div className="sw-trk" aria-hidden="true">
        {([['l', left], ['r', right]] as const).map(([k, lane]) => (lane || plain) && (
          <i key={k} className={`sw-lane ${k}`} style={{ left: `${edge(room.l, -1)}%`, right: `${100 - edge(room.r, 1)}%` }} />
        ))}
        {plain && ([[left, -1], [right, 1]] as const).map(([lane, side]) => lane?.heading && (
          <span key={side} className="sw-nm" style={{ left: `${50 + side * 33}%` }}>{lines(lane.heading, 5)}</span>
        ))}
        {(['l', 'r'] as const).flatMap(side => (names[side] ?? []).map((n, i) => {
          const x = { left: `${signX((side === 'l' ? -1 : 1) * (i + 1))}%` }, skip = stops.size > 0 && !stops.has(n) ? ' skip' : '';
          return (
            <Fragment key={side + i}>
              {left && <i className={`sw-dot l${skip}`} style={x} />}
              {right && <i className={`sw-dot r${skip}`} style={x} />}
              <span className={`sw-nm${i === SIDE - 1 ? ' far' : ''}`} style={x}>{lines(n, 4)}</span>
            </Fragment>
          );
        }))}
        <span className={`sw-me${me.length > 1 ? ' two' : ''}${here(left) ? ' on-l' : ''}${here(right) ? ' on-r' : ''}`}>{lang === 'ko' ? me : <span>{me}</span>}</span>
        {([['l', left, -1], ['r', right, 1]] as const).flatMap(([k, lane, way]) => (lane?.trains ?? []).filter(t => {
          const x = t.rel * way;
          return Math.abs(x) <= NEAR && x >= -(room.l < SIDE ? room.l : NEAR) - 0.01 && x <= (room.r < SIDE ? room.r : NEAR) + 0.01;
        }).map(t => (
          <div key={k + t.key} className={`sw-train ${k}${t.state === '도착' ? ' open' : ''}${t.moving ? ' run' : ''}${t.key === picked ? ' sel' : ''}${t.state === '출발' ? ' out' : ''}`}
            style={{ left: `${signX(t.rel * way)}%` }}>
            <div className="sw-body">
              <i className="sw-tail" /><i className="sw-beam" />
              <svg viewBox="0 0 34 10">
                <path className="bd" d="M3.5 0H26Q34 0 34 6.5Q34 10 30.5 10H3.5Q0 10 0 6.5V3.5Q0 0 3.5 0Z" />
                <g className="gl"><rect x="4" y="2.7" width="6" height="3.6" rx="1" /><rect x="11.5" y="2.7" width="6" height="3.6" rx="1" /><rect x="19" y="2.7" width="6" height="3.6" rx="1" /><path d="M27 2.7H28.5Q31.5 3.2 32 6.3H27Z" /></g>
                {t.express && <rect className="x" x="0" y="7.8" width="34" height="1.5" />}
              </svg>
            </div>
            {t.state && <b className="sw-tag">{tr(WORD[t.state])}</b>}
          </div>
        )))}
      </div>
    </div>
  );
}
