// The home's alert card under the list (docs/design/home-samples-2026-12-22/10.html, picked by the user 12-23): which bus each side of the road offers,
// and at night when to leave for the last train. Pure.
import { canQuickOnceBus } from './alert-presets.ts';
import type { Arrival } from './alert-logic.ts';
import { leaveBy } from './home-now.ts';
import { minutesUntil } from './subway-tt.ts';

/** Of one side's buses, soonest first: the one with an alert on, else the first still far enough for one. */
export const askable = <T extends { sec: number | null; a?: Arrival | null }>(rows: T[], on: (r: T) => boolean): T | undefined =>
  rows.find(on) ?? rows.find(r => r.a && r.sec !== null && canQuickOnceBus(r.a.locationNo1, r.sec));

export type LastRow = { updn: string; time: string; dest: string; leave: string; now: boolean; left: number };
/** known: the line has a timetable (its rows may all have left). */
export type LastLine = { id: string; known: boolean; rows: LastRow[] };

/** lasts: "<line>|<updn>" → its last train, null = no timetable. walk: minutes to the platform. A train I can't reach any more is left out. */
export function lastLines(lasts: Record<string, { time: string; dest: string } | null>, walk: number, clock: string): LastLine[] {
  const out = new Map<string, LastLine>();
  for (const [key, l] of Object.entries(lasts)) {
    const [id, updn] = key.split('|'), line = out.get(id) ?? out.set(id, { id, known: false, rows: [] }).get(id)!;
    if (!l) continue;
    line.known = true;
    const left = minutesUntil(l.time, clock);
    if (left > walk) line.rows.push({ updn, time: l.time, dest: l.dest, leave: leaveBy(l.time, walk), now: left - walk < 2, left });
  }
  return [...out.values()];
}
