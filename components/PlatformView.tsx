'use client';
import { useState } from 'react';
import { FACILITIES, type Facility, type FastSet } from '@/lib/fast-info.ts';
import { labelLevels, platformMarks, shortKind, trainShape } from '@/lib/platform-view.ts';

// One direction's platform seen at an angle: the train (car 1 at the front, heading right), the doors nearest each way out
// and transfer passage, and the doors of the picked destination lit. Same facts as the rows below it, so the drawing is aria-hidden.
const L = 36, K = 0.6, Q = 0.4, DEPTH = 56, FONT = 15, LEVEL = 26;

export default function PlatformView({ set, line, color, heading }: { set: FastSet; line: string; color: string; heading: string }) {
  const marks = platformMarks(set.exits, set.transfers);
  const kinds = [...new Set(marks.flatMap(m => m.kinds))];
  const [pick, setPick] = useState<string | null>(null);
  if (!marks.length) return null;

  const goal = pick && kinds.includes(pick) ? pick : kinds[0];
  const { cars, doors } = trainShape(line, marks);
  const len = cars * L, ox = 30;
  const xOf = (car: number, door: number) => (cars - car) * L + (doors - door + 0.5) * (L / doors); // car 1 at the right
  const lit = marks.filter(m => m.kinds.includes(goal));
  // Lines to change to share one "환승" tag on the drawing; the buttons below name them.
  const labels = marks.map(m => {
    const ways = m.kinds.filter(k => FACILITIES.includes(k as Facility)).map(shortKind);
    const text = [...ways, ...(ways.length < m.kinds.length ? ['환승'] : [])].join('·');
    return { m, text, x: xOf(m.car, m.door), w: text.length * FONT + 14 };
  });
  const levels = labelLevels(labels, 6);
  const oy = 56 + Math.max(0, ...levels) * LEVEL + 12;
  const P = (x: number, y: number, h = 0) => [ox + x + K * y, oy - Q * y - h] as const;
  const pts = (ps: (readonly [number, number])[]) => ps.map(p => p.join(',')).join(' ');
  const W = ox + len + K * DEPTH + 64, H = oy + Q * 34 + 22;

  return (
    <div className="plat">
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <polygon points={pts([P(-6, 0), P(len + 6, 0), P(len + 6, DEPTH), P(-6, DEPTH)])} fill="var(--card-2)" stroke="var(--line)" />
        <polygon points={pts([P(-6, 0), P(len + 6, 0), P(len + 6, 5), P(-6, 5)])} fill="var(--warn)" opacity=".5" />
        {labels.map(({ m, text, x, w }, i) => {
          const on = m.kinds.includes(goal), [a, b] = P(x, 34), top = b - 40 - levels[i] * LEVEL;
          const cx = Math.min(Math.max(a, w / 2 + 2), W - w / 2 - 2); // the tag stays inside the drawing; its leader stays on the door
          return (
            <g key={`${m.car}-${m.door}`}>
              <line x1={a} y1={b} x2={a} y2={top + 24} stroke={on ? 'var(--accent)' : 'var(--faint)'} strokeDasharray="3 3" />
              <circle cx={a} cy={b} r={3} fill={on ? 'var(--accent)' : 'var(--faint)'} />
              <rect x={cx - w / 2} y={top} width={w} height={24} rx={7} fill={on ? 'var(--accent-soft)' : 'var(--card)'} stroke={on ? 'var(--accent)' : 'var(--line)'} />
              <text x={cx} y={top + 12} textAnchor="middle" dominantBaseline="central" fontSize={FONT} fontWeight={on ? 700 : 400}
                fill={on ? 'var(--accent)' : 'var(--sub)'}>{text}</text>
            </g>
          );
        })}
        <g className="plat-train">
          {Array.from({ length: cars }, (_, i) => {
            const car = i + 1, x0 = (cars - car) * L + 2, x1 = x0 + L - 4, [na, nb] = P((x0 + x1) / 2, -30);
            return (
              <g key={car}>
                <polygon points={pts([P(x0, -30, 20), P(x1, -30, 20), P(x1, -10, 20), P(x0, -10, 20)])} fill={color} opacity=".55" />
                <polygon points={pts([P(x0, -30), P(x1, -30), P(x1, -30, 20), P(x0, -30, 20)])} fill={color} />
                {Array.from({ length: doors }, (_, j) => {
                  const on = lit.some(m => m.car === car && m.door === j + 1), [a, b] = P(xOf(car, j + 1), -30);
                  return <rect key={j} x={a - 3} y={b - 16} width={6} height={14} rx={1} fill={on ? 'var(--accent)' : 'rgba(255,255,255,.6)'} className={on ? 'plat-lit' : undefined} />;
                })}
                <text x={na} y={nb + 15} textAnchor="middle" fontSize={12} fill="var(--sub)">{car}</text>
              </g>
            );
          })}
        </g>
        <text x={P(len + 10, -20)[0]} y={P(len + 10, -20)[1] + 4} fontSize={13} fill="var(--sub)">{heading} →</text>
      </svg>
      {kinds.length > 1 && (
        <div className="plat-goals" role="group" aria-label="어디로 가세요">
          {kinds.map(k => (
            <button key={k} className={`pill tap-pill${k === goal ? ' on' : ''}`} aria-pressed={k === goal} onClick={() => setPick(k)}>{k}</button>
          ))}
        </div>
      )}
    </div>
  );
}
