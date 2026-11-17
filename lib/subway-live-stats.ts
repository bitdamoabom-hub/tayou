// Shadow-mode measurements, read at /stats before any screen switches to the live feed (spec §6):
// ETA error for "timetable only" vs "timetable + learning", which feed shows an event first, and how often each line's feed changes.
import { route, type Graph } from './subway-graph.ts';
import { eta, type LiveEvent, type LiveTrain } from './subway-live.ts';
import type { Times } from './subway-segments.ts';

export type Shadow = {
  preds: Map<string, [madeAt: number, tt: number, learned: number][]>; // `${trainId}|${target}` → predicted arrival ms per model
  err: Record<'tt' | 'learned', Record<string, number[]>>; // model → line → |error| s
  lead: Record<string, number[]>; // line → position first-seen minus arrival first-seen, s (negative = position first)
  change: Record<string, number[]>; // line → s between changed responses
  seen: Map<string, { pos?: number; arr?: number; done?: boolean }>; // `${no}|${statnId}|${kind}`
  lastHash: Record<string, { h: string; at: number }>;
};

/** Predictions are scored for trains this many stops out or fewer (the switch rule's "3정거장 이내"). */
export const SHADOW_STOPS = 3;
export const PRED_EVERY_MS = 30_000;
const LEAD_MS = [30_000, 600_000]; // a prediction counts if made 30 s – 10 min before the arrival
const KEEP_MS = 20 * 60_000;
const CAP = 2000;

export const newShadow = (): Shadow => ({ preds: new Map(), err: { tt: {}, learned: {} }, lead: {}, change: {}, seen: new Map(), lastHash: {} });
const push = (o: Record<string, number[]>, k: string, v: number) => { const a = (o[k] ??= []); a.push(v); if (a.length > CAP) a.shift(); };

export function recordPredictions(s: Shadow, trains: Iterable<LiveTrain>, g: Graph, models: { tt: Times; learned: Times }, now: number): void {
  for (const [k, list] of s.preds) if (now - list[list.length - 1][0] > KEEP_MS) s.preds.delete(k);
  for (const tr of trains) {
    const way = route(g, tr.st, tr.term, tr.updn, tr.term);
    if (!way) continue;
    for (const target of way.slice(tr.sttus === '3' ? 0 : 1, SHADOW_STOPS + 1)) {
      const a = eta(tr, target, g, models.tt), b = eta(tr, target, g, models.learned);
      if (!a || !b || a.stops === 0 || a.stops > SHADOW_STOPS) continue;
      const key = `${tr.line}|${tr.no}|${tr.updn}|${target}`;
      const list = s.preds.get(key) ?? s.preds.set(key, []).get(key)!;
      if (list.length && now - list[list.length - 1][0] < PRED_EVERY_MS) continue;
      list.push([now, tr.t + a.sec * 1000, tr.t + b.sec * 1000]);
    }
  }
}

export function recordArrivals(s: Shadow, events: LiveEvent[]): void {
  for (const e of events) {
    if (e.kind !== 'arrive') continue;
    const key = `${e.id}|${e.st}`;
    for (const [madeAt, tt, learned] of s.preds.get(key) ?? []) {
      const lead = e.t - madeAt;
      if (lead < LEAD_MS[0] || lead > LEAD_MS[1]) continue;
      push(s.err.tt, e.line, Math.abs(tt - e.t) / 1000);
      push(s.err.learned, e.line, Math.abs(learned - e.t) / 1000);
    }
    s.preds.delete(key);
  }
}

/** First time each feed showed an event (at = our poll time); the difference is recorded once both have. */
export function recordSeen(s: Shadow, source: 'pos' | 'arr', key: string, line: string, at: number): void {
  if (s.seen.size > 50_000) for (const [k, v] of s.seen) if (at - Math.min(v.pos ?? at, v.arr ?? at) > KEEP_MS) s.seen.delete(k);
  const v = s.seen.get(key) ?? s.seen.set(key, {}).get(key)!;
  v[source] ??= at;
  if (!v.done && v.pos !== undefined && v.arr !== undefined) { v.done = true; push(s.lead, line, (v.pos - v.arr) / 1000); }
}

/** Seconds between responses whose content changed: how often Seoul actually refreshes the line. */
export function recordResponse(s: Shadow, line: string, body: string, at: number): void {
  let h = 0;
  for (let i = 0; i < body.length; i++) h = (h * 31 + body.charCodeAt(i)) | 0;
  const hash = `${body.length}:${h}`, prev = s.lastHash[line];
  if (prev?.h === hash) return;
  if (prev) push(s.change, line, (at - prev.at) / 1000);
  s.lastHash[line] = { h: hash, at };
}

const pct = (xs: number[] | undefined, q: number) => { if (!xs?.length) return null; const v = [...xs].sort((a, b) => a - b); return v[Math.ceil(q * v.length) - 1]; };

export function summary(s: Shadow): Record<string, { n: number; tt: { p50: number; p90: number }; learned: { p50: number; p90: number }; leadP50: number | null; changeP50: number | null }> {
  const lines = new Set([...Object.keys(s.err.tt), ...Object.keys(s.err.learned), ...Object.keys(s.lead), ...Object.keys(s.change)]);
  return Object.fromEntries([...lines].sort().map(l => [l, {
    n: s.err.tt[l]?.length ?? 0,
    tt: { p50: pct(s.err.tt[l], 0.5) ?? 0, p90: pct(s.err.tt[l], 0.9) ?? 0 },
    learned: { p50: pct(s.err.learned[l], 0.5) ?? 0, p90: pct(s.err.learned[l], 0.9) ?? 0 },
    leadP50: pct(s.lead[l], 0.5), changeP50: pct(s.change[l], 0.5),
  }]));
}
