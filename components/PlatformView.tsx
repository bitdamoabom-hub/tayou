'use client';
import { useState, type CSSProperties } from 'react';
import { kindIcon, labelLevels, platformMarks, trainShape, type Icon } from '@/lib/platform-view.ts';
import { FACILITIES, FACILITY_KEY, type Facility, type FastSet } from '@/lib/fast-info.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName, stationName } from '@/lib/station-names.ts';
import { useAccessible } from './useAccessible.ts';

// One direction's platform from the side: the train pulls in (car 1 at the front, heading right), the doors nearest the
// picked destination open, and footsteps lead to its icon on the platform. Same facts as the rows below it, so the drawing
// is aria-hidden. Final positions are the CSS defaults and the animations run from the start state, so reduced motion
// (animation: none) shows the arrived train with its doors open.
const L = 40, T = 18, TH = 38, CHIP = 18, LEVEL = 22, ARRIVE_S = 1.6;

/** 12×12 line icons for the platform chips; on its own (no x, y) an inline icon in the text's colour. */
export function Glyph({ icon, x, y, color = 'currentColor' }: { icon: Icon; x?: number; y?: number; color?: string }) {
  const p = { fill: 'none', stroke: color, strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  if (x === undefined || y === undefined) return <svg className="rd-ic" viewBox="-1 -1 14 14" aria-hidden="true"><Glyph icon={icon} x={6} y={6} color={color} /></svg>;
  return (
    <g transform={`translate(${x - 6} ${y - 6})`}>
      {icon === 'stairs' && <path {...p} d="M0 12H3V9H6V6H9V3H12" />}
      {icon === 'escalator' && <path {...p} d="M0 11H3L9 3H12M5 2v3" />}
      {icon === 'elevator' && <><rect {...p} x="1.5" y="0.5" width="9" height="11" rx="1.5" /><path fill={color} d="M6 2.5 8 5H4ZM6 9.5 4 7H8Z" /></>}
      {icon === 'transfer' && <path {...p} d="M1 3.5H10M8 1.5l2 2-2 2M11 8.5H2M4 6.5l-2 2 2 2" />}
    </g>
  );
}

export default function PlatformView({ set, line, color, heading }: { set: FastSet; line: string; color: string; heading: string }) {
  const t = useT();
  const lang = useLang();
  const marks = platformMarks(set.exits, set.transfers);
  const kinds = [...new Set(marks.flatMap(m => m.kinds))];
  const [pick, setPick] = useState<string | null>(null);
  const [arrived, setArrived] = useState(false); // after the first pull-in, a new pick opens its doors at once
  const [accessible] = useAccessible();
  if (!marks.length) return null;

  const elevator = FACILITIES[0];
  const fallback = accessible && kinds.includes(elevator) ? elevator : kinds[0];
  const goal = pick && kinds.includes(pick) ? pick : fallback;
  const { cars, doors } = trainShape(line, marks);
  const ox = 6, len = cars * L, B = T + TH, PY = B + 22; // PY: platform edge
  const carX = (car: number) => ox + (cars - car) * L;
  const step = (L - 3) / doors, leaf = Math.min(3.5, step / 3);
  const xOf = (car: number, door: number) => carX(car) + (doors - door + 0.5) * step; // door 1 at the front of its car
  const chips = marks.map(m => ({ m, x: xOf(m.car, m.door), w: CHIP, on: m.kinds.includes(goal) })).sort((a, b) => a.x - b.x); // labelLevels reads left to right
  const levels = labelLevels(chips, 3);
  const W = ox + len + 14, H = PY + 18 + (Math.max(0, ...levels) + 1) * LEVEL;
  const wait = arrived ? 0 : ARRIVE_S;
  const lit = new Set(chips.filter(c => c.on).map(c => `${c.m.car}-${c.m.door}`));

  return (
    <div className="plat">
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <rect x={2} y={PY} width={W - 4} height={H - PY - 2} rx={6} fill="var(--card-2)" stroke="var(--line)" />
        <rect x={2} y={PY} width={W - 4} height={3} fill="var(--warn)" opacity=".6" />
        {Array.from({ length: cars * doors }, (_, i) => (
          <rect key={i} x={xOf(Math.floor(i / doors) + 1, (i % doors) + 1) - leaf} y={PY - 3} width={leaf * 2} height={3} rx={1} fill="var(--faint)" />
        ))}
        <g className="plat-train" onAnimationEnd={e => e.target === e.currentTarget && setArrived(true)}>
          {Array.from({ length: cars }, (_, i) => {
            const car = i + 1, x0 = carX(car), x1 = x0 + L - 3;
            return (
              <g key={car}>
                <path d={car === 1 ? `M${x0} ${T}H${x1 - 4}Q${x1 + 7} ${T} ${x1 + 7} ${T + 15}V${B}H${x0}Z` : `M${x0} ${T}H${x1}V${B}H${x0}Z`}
                  fill="var(--card)" stroke={color} strokeWidth={1.4} />
                <rect x={x0} y={B - 9} width={x1 - x0 + (car === 1 ? 7 : 0)} height={4} fill={color} />
                {Array.from({ length: doors - 1 }, (_, j) => (
                  <rect key={j} x={xOf(car, j + 1) - step / 2 - 2} y={T + 5} width={4} height={7} rx={1} fill={color} opacity=".3" />
                ))}
                {car === 1 && <><rect x={x1} y={T + 5} width={5} height={9} rx={2} fill={color} opacity=".4" /><circle cx={x1 + 4} cy={B - 13} r={1.6} fill="var(--warn)" /></>}
                {Array.from({ length: doors }, (_, j) => !lit.has(`${car}-${j + 1}`) && (
                  <rect key={j} x={xOf(car, j + 1) - leaf} y={T + 13} width={leaf * 2} height={TH - 17} fill="var(--card-2)" stroke="var(--line)" strokeWidth={0.6} />
                ))}
                <circle cx={x0 + 6} cy={B + 2} r={2.4} fill="var(--sub)" /><circle cx={x1 - 6} cy={B + 2} r={2.4} fill="var(--sub)" />
                <text x={(x0 + x1) / 2} y={B + 15} textAnchor="middle" fontSize={10} fill="var(--sub)">{car}</text>
              </g>
            );
          })}
        </g>
        <g key={goal}>
          {chips.filter(c => c.on).map(({ m, x }) => {
            const i = chips.findIndex(c => c.m === m), cy = PY + 14 + levels[i] * LEVEL + CHIP / 2;
            const dots = Array.from({ length: Math.max(2, Math.floor((cy - CHIP / 2 - B - 2) / 6)) }, (_, k) => B + 4 + k * 6);
            return (
              <g key={`${m.car}-${m.door}`}>
                <rect x={x - leaf} y={T + 13} width={leaf * 2} height={TH - 17} fill="var(--accent-soft)" />
                {[-1, 1].map(s => (
                  <rect key={s} className="plat-leaf" style={{ '--d': `${s * leaf * 0.9}px`, animationDelay: `${wait}s` } as CSSProperties}
                    x={s < 0 ? x - leaf : x} y={T + 13} width={leaf} height={TH - 17} fill="var(--accent)" opacity=".85" />
                ))}
                {dots.map((y, k) => (
                  <circle key={k} className="plat-step" style={{ animationDelay: `${wait + 0.4 + k * 0.07}s` }} cx={x} cy={y} r={1.3} fill="var(--accent)" />
                ))}
              </g>
            );
          })}
        </g>
        {chips.map(({ m, x, on }, i) => {
          const cy = PY + 14 + levels[i] * LEVEL + CHIP / 2;
          return (
            <g key={`${m.car}-${m.door}`}>
              <rect x={x - CHIP / 2} y={cy - CHIP / 2} width={CHIP} height={CHIP} rx={5} fill={on ? 'var(--accent-soft)' : 'var(--card)'}
                stroke={on ? 'var(--accent)' : 'var(--line)'} />
              <Glyph icon={kindIcon(on ? goal : m.kinds[0])} x={x} y={cy} color={on ? 'var(--accent)' : 'var(--sub)'} />
            </g>
          );
        })}
        <text x={W - 6} y={11} textAnchor="end" fontSize={11} fill="var(--sub)">{t('subway.toward', { name: stationName(heading, lang) })} →</text>
      </svg>
      {kinds.length > 1 && (
        <div className="plat-goals" role="group" aria-label={t('subway.plat.goals')}>
          {kinds.map(k => (
            <button key={k} className={`pill tap-pill${k === goal ? ' on' : ''}`} aria-pressed={k === goal} onClick={() => setPick(k)}>{k in FACILITY_KEY ? t(FACILITY_KEY[k as Facility]) : lineName(k, lang)}</button>
          ))}
        </div>
      )}
    </div>
  );
}
