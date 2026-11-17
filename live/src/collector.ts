// The one collector: every POLL_MS it reads all position lines, keeps trains moving forward, learns segment times, measures
// itself (shadow stats) and sends the station views that changed to the hubs that have sockets. Spec §4-2, §4-3, §6.
import { DurableObject } from 'cloudflare:workers';
import graphJson from '../../lib/subway-graph.json';
import segmentsJson from '../../lib/subway-segments.json';
import expressJson from '../../lib/subway-express.json';
import type { Graph } from '../../lib/subway-graph.ts';
import type { Times } from '../../lib/subway-segments.ts';
import { withExpress } from '../../lib/subway-express.ts';
import { advance, learn, parsePositions, stationView, POLL_MS, POSITION_LINES, positionUrl, type LiveEvent, type LiveTrain } from '../../lib/subway-live.ts';
import { newShadow, recordArrivals, recordPredictions, recordResponse, recordSeen, summary } from '../../lib/subway-live-stats.ts';
import { subwayArrivalUrl } from '../../lib/subway.ts';
import { hub, type Env } from './env.ts';

const g = withExpress(graphJson as Graph, expressJson);
const tt = segmentsJson as Times;
/** Which segment times the screens use; 'tt' = timetable only, if the shadow run shows learning doesn't help (spec §4-3). */
const VIEW_MODEL: 'learned' | 'tt' = 'learned';
const STALE_LINE_MS = 60_000;
const FETCH_TIMEOUT_MS = 4000;
const SAVE_EVERY = 60; // rounds (5 min)
/** Real-time names polled on the arrival feed too, to see which feed shows an event first. */
const SAMPLE = ['서울', '강남', '잠실', '사당', '신도림'];
const SAMPLE_IDS = new Set(Object.entries(g.stations).filter(([, s]) => SAMPLE.includes(s.api)).map(([id]) => id));
const NAMES = [...new Set(Object.values(g.stations).map(s => s.name))];
const GRAPH_LINES = new Set(Object.values(g.stations).map(s => s.line));

export class LiveCollector extends DurableObject<Env> {
  lines = new Map<string, Map<string, LiveTrain>>();
  lastOk = new Map<string, number>();
  learned: Times = structuredClone(tt);
  last = new Map<string, LiveEvent>();
  shadow = newShadow();
  sent = new Map<string, string>(); // station → last view body sent
  active = new Set<string>(); // hubs with sockets
  rounds = 0;

  constructor(ctx: any, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.learned = (await ctx.storage.get('times')) ?? this.learned;
      this.active = new Set((await ctx.storage.get('active')) ?? []);
    });
  }

  async ensure() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 100);
  }

  async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + POLL_MS); // first, so a slow round never stretches the cadence
    try { await this.round(Date.now()); } catch (e) { console.error('round failed', e); }
  }

  async round(now: number) {
    const events: LiveEvent[] = [];
    await Promise.all(Object.entries(POSITION_LINES).map(async ([line, name]) => {
      try {
        const body = await (await fetch(positionUrl(this.env.SEOUL_SUBWAY_POSITION_KEY, name), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })).text();
        recordResponse(this.shadow, line, body, now);
        const rows = parsePositions(JSON.parse(body), g);
        if (!rows) return; // keep the line's trains; it turns stale after STALE_LINE_MS
        const next = advance(this.lines.get(line) ?? new Map(), rows, g, now);
        this.lines.set(line, next.state);
        this.lastOk.set(line, now);
        events.push(...next.events);
      } catch { /* timeout or bad body: same as above */ }
    }));
    await this.sampleArrivals(now);
    for (const e of events) if (SAMPLE_IDS.has(e.st)) recordSeen(this.shadow, 'pos', `${e.id.split('|')[1]}|${e.st}|${e.kind}`, e.line, now);

    learn(this.learned, events, this.last, g);
    recordArrivals(this.shadow, events);
    const trains = this.trains();
    recordPredictions(this.shadow, trains, g, { tt, learned: this.learned }, now);
    if (++this.rounds % SAVE_EVERY === 0) {
      await this.ctx.storage.put('times', this.learned);
      for (const [k, e] of this.last) if (now - e.t > 3600_000) this.last.delete(k);
    }

    const stale = this.staleLines(now);
    const changed: Record<string, string> = {};
    const srv = Date.now();
    for (const name of NAMES) {
      const body = JSON.stringify(stationView(name, trains, g, this.model(), stale));
      if (this.sent.get(name) === body) continue;
      this.sent.set(name, body);
      changed[name] = message(name, srv, body);
    }
    if (Object.keys(changed).length) await Promise.all([...this.active].map(h => hub(this.env, h).push(changed).catch((e: unknown) => console.error('push', h, e))));
  }

  async sampleArrivals(now: number) {
    await Promise.all(SAMPLE.map(async api => {
      try {
        const j: any = await (await fetch(subwayArrivalUrl(api, this.env.SEOUL_SUBWAY_ARRIVAL_KEY), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })).json();
        for (const r of j.realtimeArrivalList ?? []) {
          const kind = r.arvlCd === '0' || r.arvlCd === '1' ? 'arrive' : r.arvlCd === '2' ? 'depart' : null;
          if (kind) recordSeen(this.shadow, 'arr', `${r.btrainNo}|${r.statnId}|${kind}`, r.subwayId, now);
        }
      } catch { /* the sample is best effort */ }
    }));
  }

  trains(): LiveTrain[] { return [...this.lines.values()].flatMap(m => [...m.values()]); }
  model(): Times { return VIEW_MODEL === 'learned' ? this.learned : tt; }

  staleLines(now: number): Set<string> {
    const s = new Set<string>();
    for (const line of GRAPH_LINES) if (!POSITION_LINES[line] || !g.posUpdn[line] || now - (this.lastOk.get(line) ?? 0) > STALE_LINE_MS) s.add(line);
    return s;
  }

  /** The current message for one station, or null if the name isn't in the graph. */
  async view(name: string): Promise<string | null> {
    await this.ensure();
    const v = stationView(name, this.trains(), g, this.model(), this.staleLines(Date.now()));
    return v ? message(name, Date.now(), JSON.stringify(v)) : null;
  }

  async hubActive(name: string, on: boolean) {
    if (on === this.active.has(name)) return;
    if (on) this.active.add(name); else this.active.delete(name);
    await this.ctx.storage.put('active', [...this.active]);
  }

  async stats() {
    await this.ensure();
    const now = Date.now();
    return {
      rounds: this.rounds, trains: this.trains().length, activeHubs: [...this.active], viewModel: VIEW_MODEL,
      lines: Object.fromEntries(Object.keys(POSITION_LINES).map(l => [l, { ok: now - (this.lastOk.get(l) ?? 0) <= STALE_LINE_MS, lastOkAgoSec: this.lastOk.has(l) ? Math.round((now - this.lastOk.get(l)!) / 1000) : null }])),
      shadow: summary(this.shadow),
    };
  }
}

/** {"t":"view","st":…,"srv":…,"lines":[…],"stale":[…]} without re-serialising the body. */
const message = (st: string, srv: number, body: string) => `{"t":"view","st":${JSON.stringify(st)},"srv":${srv},${body.slice(1)}`;
