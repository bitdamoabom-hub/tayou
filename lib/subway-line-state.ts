// One line's trains from the position feed, kept in this server's memory between calls so a train never steps back
// (the feed sometimes repeats an older row). Used by /api/subway/line until live/ takes over at launch.
import { advance, parsePositions, type LiveTrain } from './subway-live.ts';
import type { Graph } from './subway-graph.ts';

/** fetchJson: the feed's JSON for a line (subwayId), null/throw on failure. Returns null when this fetch failed. */
export function makeLineState(fetchJson: (line: string) => Promise<unknown>, g: Graph, now: () => number) {
  const states = new Map<string, Map<string, LiveTrain>>();
  return async (line: string): Promise<LiveTrain[] | null> => {
    const rows = parsePositions(await fetchJson(line).catch(() => null), g);
    if (!rows) return null;
    const { state } = advance(states.get(line) ?? new Map(), rows, g, now());
    states.set(line, state);
    return [...state.values()];
  };
}
