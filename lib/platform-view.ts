// 승강장 그림 (components/PlatformView.tsx): the 빠른 하차 / 빠른 환승 doors of one direction, drawn on a platform.
// Visual aid only: no exit numbers (no public data ties a car door to an exit).
import { FACILITIES, type FastExit, type FastTransfer } from './fast-info.ts';

export type Mark = { car: number; door: number; kinds: string[] }; // kinds: facilities, then lines to change to

/** One mark per car-door: ways out first (FACILITIES order), then transfer lines in data order. */
export function platformMarks(exits: Omit<FastExit, 'stn'>[], transfers: Omit<FastTransfer, 'stn'>[]): Mark[] {
  const by = new Map<string, Mark>();
  const add = (car: number, door: number, kind: string) => {
    const k = `${car}-${door}`;
    const m = by.get(k) ?? by.set(k, { car, door, kinds: [] }).get(k)!;
    if (!m.kinds.includes(kind)) m.kinds.push(kind);
  };
  for (const f of FACILITIES) for (const e of exits) if (e.facility === f) add(e.car, e.door, f);
  for (const t of transfers) add(t.car, t.door, t.toLine);
  return [...by.values()].sort((a, b) => a.car - b.car || a.door - b.door);
}

// shortcut: usual train lengths for Seoul Metro lines 1~9 only; other lines draw as long as their data reaches (8 when unknown).
export const CARS: Record<string, number> = { '1호선': 10, '2호선': 10, '3호선': 10, '4호선': 10, '5호선': 8, '6호선': 8, '7호선': 8, '8호선': 6, '9호선': 6 };

export function trainShape(line: string, marks: Mark[]): { cars: number; doors: number } {
  const maxCar = Math.max(0, ...marks.map(m => m.car)), maxDoor = Math.max(4, ...marks.map(m => m.door));
  return { cars: Math.max(CARS[line] ?? (maxCar || 8), maxCar), doors: maxDoor };
}

/** Labels in x order: each one goes to the lowest level where it clears the last label on that level by `gap`. */
export function labelLevels(items: { x: number; w: number }[], gap: number): number[] {
  const ends: number[] = [];
  return items.map(({ x, w }) => {
    let lv = ends.findIndex(e => e + gap <= x - w / 2);
    if (lv < 0) lv = ends.length;
    ends[lv] = x + w / 2;
    return lv;
  });
}

export type Icon = 'stairs' | 'escalator' | 'elevator' | 'transfer';
export const kindIcon = (k: string): Icon => (k === '계단' ? 'stairs' : k === '에스컬레이터' ? 'escalator' : k === '엘리베이터' ? 'elevator' : 'transfer');
