# Subway Live Push Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Cloudflare collector polls the Seoul train-position API every 5 s for the whole network and pushes per-station arrival views over WebSocket. Subway screens get fresher data, and cost no longer grows with the number of users.

**Architecture:**
- A new Worker `tayou-live` (folder `live/`) holds one `LiveCollector` Durable Object (alarm every 5 s) and four `LiveHub` Durable Objects (hibernating WebSockets tagged by station).
- Pure logic lives in `lib/` with node tests: the station graph, timetable segment times, train state, learning on top of the timetable, ETA, the station view, and shadow stats.
- The collector computes every station's view in the exact `SubwayLine[]` shape that `/api/subway/arrivals` returns today, and sends only changed views to the hubs that have sockets.
- The screen swaps its 15 s polling for the socket and falls back to polling whenever the socket is down.

**Tech Stack:** Cloudflare Workers Paid + Durable Objects (SQLite-backed, WebSocket Hibernation API, alarms, RPC), TypeScript run by node type stripping, `node --test`, Next.js 16 client component, wrangler.

**Spec:** `docs/superpowers/specs/2026-11-17-subway-live-push-design.md`

## Global Constraints

- Collection interval `POLL_MS = 5_000` (user decision, 2026-11-17).
- Never make arrivals staler than today. Every report states the worst-case lag: collect 5 s + push ≤ 1 s.
- Station views use the existing `SubwayLine` / `SubwayDirection` / `SubwayTrain` types from `lib/subway.ts`.
- `updn` stays the arrival-API string (`상행`/`하행`/`내선`/`외선`). Alerts and `/api/subway/last` key on it.
- Position-API `updnLine` (`0`/`1`) maps to those strings **per line**. On 2026-11-17, 9호선 `0` = 하행 while 1/2/4/경의중앙/수인분당 `0` = 상행/내선. Never hard-code the mapping; learn it in the graph script.
- Position `trainSttus`: `0` 진입, `1` 도착, `2` 출발, `3` = heading to `statnId` (it left the station before it). The arrival API at that station shows the same train as 전역 출발/전역 도착.
- Position line names (URL-encoded, 19 lines, 2026-11-17): 1호선 … 9호선, 경의중앙선, 공항철도, 경춘선, 수인분당선, 신분당선, 우이신설선, 서해선, 경강선, GTX-A, 신림선. `중앙선` returns INFO-200.
- Allowed WebSocket/CORS origins: `https://tayou.co.kr`, `https://www.tayou.co.kr`, `https://tayou-sigma.vercel.app`, `http://localhost:3000`. The Android app loads `https://tayou.co.kr`.
- Hubs: `HUBS = 4` (`hub-0` … `hub-3`). At most 32,768 sockets per Durable Object.
- Ask the user before `wrangler deploy`, `wrangler secret put`, Vercel env changes, or any push to `main`. Local `.env` `DATABASE_URL` is production, and scripts here only read from it.
- Leave `worker/` (alerts) untouched.
- Tests: `tests/*.test.ts`, `node --test`, imports with the `.ts` extension, no enums, namespaces, or parameter properties (type stripping). Code comments in English, screen copy in Korean.

## Review Focus

1. **Express trains** (1·4·9호선, 경의중앙, 수인분당, 공항철도) that skip my station must not be listed as coming to it. Task 4 test `express train skips a non-express station`.
2. **Branches** (2호선 성수·신정지선, 5호선 마천/하남): a train bound for the other branch must not appear at stations on this one. Task 1 test `route follows the train's branch`, Task 4 test `other-branch train not listed`.
3. **2호선 loop:** inner and outer trains wrap past the highest station id. A train must reach stations "behind" it in id order. Task 1 test `route wraps around a loop`.
4. **Same train twice / moving backwards** (1·4호선, live 2026-11-17: #0079 청량리 출발 + 회기 도착; #4559 남태령 출발 + 경마공원 도착). Keep the furthest-along newest row and never step back. Task 3 tests.
5. **Socket dies, tab hidden, or unknown station:** the screen must fall back to polling and never freeze on old data. Task 8 tests `down() on close`, `no reconnect after 4404`, `closes when hidden`.

---

## File Structure

| File | Responsibility |
|---|---|
| `lib/subway-graph.ts` | Graph type, build from API rows, merge, route along a train's way, lookups |
| `lib/subway-graph.json` | Generated network graph (committed) |
| `scripts/import-subway-graph.ts` | Crawls the arrival ALL feed + position feed a few times, writes the JSON |
| `lib/subway-segments.ts`, `lib/subway-segments.json`, `scripts/import-subway-segments.ts` | Scheduled stop-to-stop and dwell times from the Seoul timetable (start values) |
| `lib/subway-live.ts` | Position parsing, train state with no going back, events, segment learning, ETA, station view |
| `lib/subway-live-stats.ts` | Shadow-mode measurements (ETA error, which feed is fresher, feed refresh interval) |
| `live/wrangler.toml`, `live/src/index.ts`, `live/src/collector.ts`, `live/src/hub.ts` | The `tayou-live` Worker and its two Durable Objects |
| `scripts/live-smoke.ts` | Connects to a running live Worker (local or deployed) and prints a view, a snapshot and stats |
| `lib/subway-live-client.ts` | Browser socket with backoff and visibility handling, merge with polled lines |
| `components/Subway.tsx` | `useSubwayArrivals` uses the socket when `NEXT_PUBLIC_SUBWAY_LIVE_URL` is set |

Ruling on spec §7 step 2 (30-minute recording of every line): replaced by hand-made fixtures taken from real 2026-11-17 rows plus the shadow run. A full recording is about 140 MB, too large to commit, and the shadow run measures the same thing on live data.

---

### Task 1: Station graph

**Files:**
- Create: `lib/subway-graph.ts`, `scripts/import-subway-graph.ts`, `lib/subway-graph.json` (generated)
- Modify: `package.json` (script `"import-subway-graph": "node --env-file=.env scripts/import-subway-graph.ts"`)
- Test: `tests/subway-graph.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Graph = {
    stations: Record<string, { name: string; api: string; line: string }>; // statnId → our station name (subway_stations.name), real-time name, subwayId
    next: Record<string, string[]>;   // `${statnId}|${updn}` → next statnIds (updn = 상행/하행/내선/외선)
    express: string[];                // statnIds where 급행/특급/직통 trains were seen (they stop there)
    posUpdn: Record<string, { '0': string; '1': string }>; // subwayId → position updnLine → arrival updn
  };
  export type ArrivalRow = Record<'subwayId' | 'updnLine' | 'statnId' | 'statnFid' | 'statnTid' | 'statnNm' | 'btrainNo' | 'btrainSttus', string>;
  export type PositionRow = Record<'subwayId' | 'statnId' | 'statnNm' | 'trainNo' | 'recptnDt' | 'updnLine' | 'statnTid' | 'statnTnm' | 'trainSttus' | 'directAt' | 'lstcarAt', string>;
  export function buildGraph(rows: ArrivalRow[], positions: PositionRow[], nameOf: (api: string) => string | undefined): Graph;
  export function mergeGraphs(a: Graph, b: Graph): Graph;
  export function route(g: Graph, from: string, to: string, updn: string, terminal: string): string[] | null; // [from … to]
  export function prevOf(g: Graph, id: string, updn: string): string[];
  export function directionsAt(g: Graph, id: string): string[];
  export function headingOf(g: Graph, id: string, updn: string): string; // name of the first next station, '' at a terminal
  export function stationIds(g: Graph, name: string): string[];
  ```

- [ ] **Step 1: Write the failing tests** in `tests/subway-graph.test.ts`. Build a small fixture graph with `buildGraph` from hand-made rows:
  - A 2호선-like loop `A1→A2→A3→A4→A1` on 내선.
  - A branch on 하행: `B1→B2`, then `B2→B3a` and `B2→B3b`.
  - Positions for posUpdn: line `1009` where trains seen as `updnLine '0'` match arrival rows `하행`.

  ```ts
  test('edges come from statnFid→statnId and statnId→statnTid, empty and self ids skipped', ...)
    // next['A1|내선'] deep-equals ['A2']; a row with statnTid '' adds nothing
  test('posUpdn is a per-line majority vote by train number', ...)
    // g.posUpdn['1009'] deep-equals { '0': '하행', '1': '상행' }; a line with no matching trains is absent
  test('express lists stations where 급행 trains appear', ...)
  test('route wraps around a loop', ...)
    // route(g, 'A3', 'A1', '내선', 'A2') deep-equals ['A3', 'A4', 'A1']
  test('route follows the train\'s branch', ...)
    // route(g, 'B1', 'B3a', '하행', 'B3b') === null ; route(g, 'B1', 'B3a', '하행', 'B3a') deep-equals ['B1', 'B2', 'B3a']
  test('route with a terminal off the graph falls back to the shortest path', ...)
  test('mergeGraphs unions edges without duplicates and keeps both posUpdn tables', ...)
  test('headingOf, prevOf, directionsAt, stationIds', ...)
  ```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `node --test tests/subway-graph.test.ts`. Expected: FAIL, cannot find module `lib/subway-graph.ts`.

- [ ] **Step 3: Implement `lib/subway-graph.ts`.**
  - `route`: BFS along `next[id|updn]` from `from`, with a visited set and at most 120 hops.
    - If the BFS reaches `terminal`, take the path from→terminal. Return its prefix ending at `to` if it contains `to`, else `null`.
    - If `terminal` is not in `g.stations`, return the shortest path to `to`, or `null`.
  - `buildGraph`: run the posUpdn vote over rows whose `btrainNo === trainNo && subwayId` match.
  - `express`: statnIds of arrival rows whose `btrainSttus` is not `일반` or empty.

- [ ] **Step 4: Run the tests and confirm they pass.** Run `node --test tests/subway-graph.test.ts`. Expected: PASS.

- [ ] **Step 5: Write `scripts/import-subway-graph.ts`.** Usage: `npm run import-subway-graph -- [rounds=3] [gapSec=120]`.
  - Each round fetches the arrival ALL feed (`0/1000` and `1000/1999`, key `SEOUL_SUBWAY_ARRIVAL_KEY`) and the 19 position lines (key `SEOUL_SUBWAY_POSITION_KEY`).
  - `nameOf`: built from `select name, api_name from subway_stations`. Split `api_name` on `API_NAME_SEP`.
  - Merge with the existing `lib/subway-graph.json` if present. Write it sorted (stable diffs).
  - Print: station count, edge count, the posUpdn table, lines without posUpdn, real-time names with no station name, and position statnIds missing from the graph.

- [ ] **Step 6: Run the script and check the output.** Run `npm run import-subway-graph -- 3 120`.
  - Expected: about 680+ stations.
  - Expected: posUpdn for all 19 position lines, with `1009 { '0': '하행', '1': '상행' }`.
  - Expected: few or no missing statnIds. If lines lack posUpdn or statnIds are missing, run it again at another hour (it merges).

- [ ] **Step 7: Commit.**
  ```bash
  git add lib/subway-graph.ts lib/subway-graph.json scripts/import-subway-graph.ts package.json tests/subway-graph.test.ts
  git commit -m "subway live: station graph from the arrival and position feeds"
  ```

### Task 2: Timetable segment times (start values)

**Files:**
- Create: `lib/subway-segments.ts`, `scripts/import-subway-segments.ts`, `lib/subway-segments.json` (generated)
- Modify: `package.json` (script `"import-subway-segments": "node --env-file=.env scripts/import-subway-segments.ts"`)
- Test: `tests/subway-segments.test.ts`

**Interfaces:**
- Consumes: `Graph`, `stationIds` from Task 1. `TtRow` shape, `inoutOf`, and the timetable URL pattern of `lib/subway-last.ts` / `lib/subway-tt.ts`. The `subway_lines` table (name, line = `LINES[id].tt`, station_cd).
- Produces:
  ```ts
  export type Times = { run: Record<string, number>; dwell: Record<string, number> }; // run `${fromStatnId}>${toStatnId}`, dwell `${statnId}|${updn}` (seconds)
  export type TtStop = { statnId: string; updn: string; trainNo: string; arrive: number | null; leave: number | null }; // seconds of the service day; null = missing or broken
  export function ttSeconds(t: string): number | null; // "13:14:30" → 47670; "24:20:00" → 87600; "12::4:1:" or "00:00:00" → null
  export function segmentTimes(stops: TtStop[], g: Graph): Times; // medians over trains, for graph edges only
  ```
  Task 4 imports `Times` from here. It does not define its own.

- [ ] **Step 1: Write the failing tests** in `tests/subway-segments.test.ts`:
  ```ts
  test('ttSeconds parses, keeps 24:xx past midnight, rejects broken and 00:00:00', ...)
    // '13:14:30' → 47670; '24:20:00' → 87600; '12::4:1:' → null; '00:00:00' → null
  test('run = median of (B arrive − A leave) for the same train on a graph edge A→B', ...)
    // 역삼 leave 13:15:00, 강남 arrive 13:16:00 (and two more trains) → run['역삼id>강남id'] === 60
  test('dwell = median of (leave − arrive) per station and direction', ...)
  test('pairs that are not a graph edge, negative or over 900 s are skipped', ...)
  ```
- [ ] **Step 2: Run them and confirm they fail.** Run `node --test tests/subway-segments.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `lib/subway-segments.ts`.**
- [ ] **Step 4: Run them and confirm they pass.** Run `node --test tests/subway-segments.test.ts`. Expected: PASS.
- [ ] **Step 5: Write `scripts/import-subway-segments.ts`.**
  - For every `subway_lines` row whose line maps to a graph line (via `LINES[id].tt`), call `SearchSTNTimeTableByIDService/1/1000/{station_cd}/1/{inout}/` for inout 1 and 2. This is weekday only, about 1,400 calls.
  - Map each row to a `TtStop`:
    - `statnId`: `stationIds(g, name)` filtered to that line.
    - `updn`: the graph direction whose `inoutOf` equals inout.
  - Count calls with `countCall(sql, 'seoul_subway_tt', n)` and stop above `SUBWAY_TT_LIMIT`.
  - Run 8 requests at a time.
  - Write `lib/subway-segments.json` sorted.
  - Print: segments found / graph edges per line, and lines with no timetable.
- [ ] **Step 6: Run the script and check the output.** Run `npm run import-subway-segments`.
  - Expected: most 1–8호선 and 2호선 edges filled.
  - Expected: 역삼→강남 (내선/외선) about 60–90 s.
  - 수인분당 and parts of 9호선 may be missing. That is fine: Task 4 falls back to `SUBWAY_PER_STOP_SEC`.
- [ ] **Step 7: Commit.** Message: `subway live: scheduled segment times from the timetable`.

### Task 3: Train state (parse, dedupe, no going back, events)

**Files:**
- Create: `lib/subway-live.ts`
- Test: `tests/subway-live.test.ts`

**Interfaces:**
- Consumes: `Graph`, `PositionRow`, `route` from Task 1.
- Produces:
  ```ts
  export const POLL_MS = 5_000;
  export const POSITION_LINES: Record<string, string>; // subwayId → position line name (the 19 in Global Constraints)
  export const MISSING_DROP = 3; // successful fetches a train may be absent before it is dropped
  export type LiveTrain = { line: string; no: string; updn: string; st: string; sttus: '0' | '1' | '2' | '3'; t: number; term: string; dest: string; express: boolean; last: boolean; miss: number };
  export type LiveEvent = { id: string; line: string; updn: string; express: boolean; kind: 'arrive' | 'depart'; st: string; t: number };
  export const trainId: (t: Pick<LiveTrain, 'line' | 'no' | 'updn'>) => string; // `${line}|${no}|${updn}`
  export function ahead(a: LiveTrain, b: LiveTrain, g: Graph): boolean; // a is further along than b on b's way
  export function parsePositions(json: unknown, g: Graph): LiveTrain[] | null; // INFO-200 → [], other errors → null
  export function advance(prev: Map<string, LiveTrain>, rows: LiveTrain[], g: Graph, now: number): { state: Map<string, LiveTrain>; events: LiveEvent[] };
  ```

- [ ] **Step 1: Write the failing tests.** Use a small graph fixture for 1호선 (`청량리→회기` on 상행 etc.) and real 2026-11-17 rows:
  ```ts
  test('maps updnLine through posUpdn and strips 종착 from the destination', ...)
    // statnTnm '성수종착' → dest '성수'; directAt '1' → express true; lstcarAt '1' → last true; t = recptnDt as KST
  test('a line with no posUpdn gives null (stale)', ...)
  test('same train twice: the newest row wins', ...)
    // #0079: 청량리 sttus 2 @10:13:22 and 회기 sttus 1 @10:13:34 → one train at 회기, sttus '1'
  test('same train twice at the same time: the one further along wins', ...)
  test('a row behind the known position is ignored', ...)
    // prev at 회기 '1'; new row 청량리 '2' → state keeps 회기
  test('same station, status order 3 < 0 < 1 < 2 never goes back', ...)
    // prev 회기 '2'; new 회기 '1' → keeps '2'
  test('events: arrive on first 0/1 at a station, depart on 2', ...)
  test('a train seen as 3 at X after 0/1 at the station before gives a depart event there', ...)
  test('a missing train is dropped after MISSING_DROP fetches', ...)
  test('a train whose last event is older than STALE_SEC is dropped', ...)
  ```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `node --test tests/subway-live.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement the Task 3 part of `lib/subway-live.ts`.**
  - `ahead(a, b)`: true when they are at the same station with a higher status rank (`3 < 0 < 1 < 2`), or when `route(g, b.st, a.st, b.updn, b.term)` has ≥ 2 stations.
  - Reuse `STALE_SEC` from `lib/subway.ts`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run `node --test tests/subway-live.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit.** Message: `subway live: train state from the position feed`.

### Task 4: Learned segment times, ETA, station view

**Files:**
- Modify: `lib/subway-live.ts`
- Test: `tests/subway-live.test.ts`

**Interfaces:**
- Consumes: Task 1 lookups, `Times` from Task 2, Task 3 types.
- Produces:
  ```ts
  export const ALPHA = 0.2; // EWMA weight of a new sample
  export const DEFAULT_DWELL_SEC = 30;
  export function learn(times: Times, events: LiveEvent[], last: Map<string, LiveEvent>, g: Graph): void; // mutates times and last
  export function eta(tr: LiveTrain, target: string, g: Graph, times: Times): { stops: number; sec: number } | null; // sec counted from tr.t
  export type StationView = { lines: SubwayLine[]; stale: string[] }; // stale: line ids the collector could not fill
  export function stationView(name: string, trains: Iterable<LiveTrain>, g: Graph, times: Times, stale: Set<string>): StationView | null; // null = name not in graph
  ```

- [ ] **Step 1: Write the failing tests.**
  ```ts
  test('learn: depart A then arrive B (one hop) updates run A>B by EWMA', ...)
    // key with a timetable value 90: sample 120 → 90 + ALPHA * (120 - 90) = 96; key with no value: first sample sets it
  test('learn: arrive then depart at one station updates dwell', ...)
  test('learn ignores multi-hop gaps, express trains, run outside 20–900 s, dwell outside 5–300 s', ...)
  test('eta at the station itself: 0 stops, 0 s when 0/1; null when 2', ...)
  test('eta sums runs and dwells; unknown run uses SUBWAY_PER_STOP_SEC', ...)
    // train '2' at A, target C via B: run A>B + dwell B + run B>C
  test('eta for status 3 at X counts one more stop and the run into X', ...)
  test('express train skips a non-express station', ...)
    // tr.express, target not in g.express → null; target in g.express → no intermediate dwells
  test('other-branch train not listed', ...)
  test('stationView: same shape as /api/subway/arrivals, 2 soonest per direction, heading from the graph', ...)
    // line { id, name: LINES[id].name, color }, direction { updn: '상행', heading: next station name },
    // train { no, dest, kind: '급행' | '일반', last, rawSec: sec, stops, arriving, status, now, at: tr.t }
  test('stationView lists a direction with no trains as empty, and stale lines only in stale', ...)
  test('stationView is the same string for the same input (no clock inside)', ...)
  test('stationView of an unknown name is null', ...)
  ```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `node --test tests/subway-live.test.ts`. Expected: FAIL, functions missing.

- [ ] **Step 3: Implement `learn`, `eta`, `stationView`.**
  - `eta` per status at station X, with path = `route(g, X, target, updn, term)`:
    - `0`/`1`: stops = hops. sec = `dwell(X)` + runs + intermediate dwells, or 0 when X is the target.
    - `2`: null when X is the target. Otherwise stops = hops, sec = runs + intermediate dwells.
    - `3`: stops = hops + 1. sec = the largest known run from `prevOf(X)` into X (or `SUBWAY_PER_STOP_SEC`), plus the `0`/`1` amount from X.
    - Express trains: no intermediate dwells.
  - `stationView` status text:
    - Arriving at the target: `'진입 중'` (`0`) or `'도착'` (`1`).
    - Otherwise `2` → `${name} 출발`, `3` → `${name} 가는 중`, `0`/`1` → `지금 ${name}`, where `name` is the train's station name.
  - Sort by `t + sec * 1000`. Line ids sorted numerically like `parseSubwayResponse`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run `node --test tests/subway-live.test.ts`, then `npm test`. Expected: PASS, and the full suite stays green.

- [ ] **Step 5: Commit.** Message: `subway live: learned segment times, ETA and station views`.

### Task 5: Shadow stats

**Files:**
- Create: `lib/subway-live-stats.ts`
- Test: `tests/subway-live-stats.test.ts`

**Interfaces:**
- Consumes: `LiveTrain`, `LiveEvent`, `eta`, `Times`, `Graph`.
- Produces:
  ```ts
  export type Shadow = {
    preds: Map<string, [madeAt: number, tt: number, learned: number][]>; // `${trainId}|${target}` → predicted arrival ms per model
    err: Record<'tt' | 'learned', Record<string, number[]>>; // model → line → |error| s, cap 2000 each
    lead: Record<string, number[]>;       // line → position first-seen minus arrival first-seen, s (negative = position first)
    change: Record<string, number[]>;     // line → s between changed responses
    seen: Map<string, { pos?: number; arr?: number }>; // `${no}|${statnId}|${kind}`
    lastHash: Record<string, { h: string; at: number }>;
  };
  export const SHADOW_STOPS = 3, PRED_EVERY_MS = 30_000;
  export function newShadow(): Shadow;
  export function recordPredictions(s: Shadow, trains: Iterable<LiveTrain>, g: Graph, models: { tt: Times; learned: Times }, now: number): void; // targets within SHADOW_STOPS, at most one per PRED_EVERY_MS
  export function recordArrivals(s: Shadow, events: LiveEvent[]): void; // scores preds with lead 30–600 s, then drops them
  export function recordSeen(s: Shadow, source: 'pos' | 'arr', key: string, line: string, at: number): void;
  export function recordResponse(s: Shadow, line: string, body: string, at: number): void;
  export function summary(s: Shadow): Record<string, { n: number; tt: { p50: number; p90: number }; learned: { p50: number; p90: number }; leadP50: number | null; changeP50: number | null }>;
  ```

- [ ] **Step 1: Write the failing tests:** `prediction scored on arrival for both models`, `prediction made under 30 s before arrival not scored`, `one prediction per 30 s`, `lead computed once both feeds saw the event`, `change interval only when the body changes`, `summary percentiles`.
- [ ] **Step 2: Run them and confirm they fail.** Run `node --test tests/subway-live-stats.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Drop preds older than 20 min on each `recordPredictions` so memory stays flat. The hash can be the body length plus a cheap string hash; no crypto is needed.
- [ ] **Step 4: Run them and confirm they pass.** Run `node --test tests/subway-live-stats.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `subway live: shadow-mode measurements`.

### Task 6: The `tayou-live` Worker

**Files:**
- Create: `live/wrangler.toml`, `live/src/index.ts`, `live/src/collector.ts`, `live/src/hub.ts`, `scripts/live-smoke.ts`
- Modify: `.gitignore` (add `live/.dev.vars`)

**Interfaces:**
- Consumes: everything in Tasks 1–5. `lib/subway-graph.json` is imported as JSON.
- Produces:
  - HTTP `GET /live?st=<name>`: WebSocket. Messages:
    - `{ t: 'view', st, srv, lines: SubwayLine[], stale: string[] }` (`srv` = server ms).
    - Unknown station: close code `4404`.
  - HTTP `GET /snapshot?st=<name>`: `{ st, srv, lines, stale }`, or 404. CORS for the allowed origins, `Cache-Control: no-store`.
  - HTTP `GET /stats`: `summary()` plus `{ trains, lines: { [id]: { ok: boolean; lastOkAgoSec: number } } }`.
  - Collector RPC: `view(name): { lines; stale } | null`, `hubActive(hub: string, active: boolean): void`, `stats()`, `ensure(): void` (sets the alarm if none).
  - Hub RPC: `push(changed: Record<string, string>)` (value = the JSON message string).

- [ ] **Step 1: Write `live/wrangler.toml`.**
  - `name = "tayou-live"`, `main = "src/index.ts"`, `compatibility_date = "2026-10-01"`, `workers_dev = true`.
  - Durable Object bindings `COLLECTOR` → `LiveCollector` and `HUB` → `LiveHub`.
  - `[[migrations]] tag = "v1"`, `new_sqlite_classes = ["LiveCollector", "LiveHub"]`.
  - Cron `"* * * * *"`; its handler calls `COLLECTOR.ensure()` so the alarm loop restarts after any stop.
  - Secrets (comment): `SEOUL_SUBWAY_POSITION_KEY`, `SEOUL_SUBWAY_ARRIVAL_KEY`.

- [ ] **Step 2: Write `live/src/collector.ts`.** `LiveCollector extends DurableObject`.
  - Constructor (`blockConcurrencyWhile`):
    - `tt` = `lib/subway-segments.json`, never changed.
    - `learned` = `ctx.storage.get('times')`, or else a deep copy of `tt`.
    - Constant `VIEW_MODEL: 'learned' | 'tt' = 'learned'` picks which one the station views use (spec 4-3).
  - `alarm()`:
    - `setAlarm(Date.now() + POLL_MS)` first, so a slow round never stretches the cadence.
    - Fetch the 19 lines in parallel with `AbortSignal.timeout(4000)`, and call `recordResponse` for each.
    - Run `parsePositions` and `advance` per line. A line whose fetch failed keeps its trains.
    - Run `learn(learned, …)`, `recordArrivals`, and `recordPredictions(…, { tt, learned }, now)`.
    - For freshness, fetch `realtimeStationArrival` for the sample stations `서울`, `강남`, `잠실`, `사당`, `신도림` and call `recordSeen('arr', …)` for arvlCd 0/1 (arrive) and 2 (depart). Position events call `recordSeen('pos', …)`.
    - A line is stale if its last success is more than 60 s ago, or it has no posUpdn.
    - Compute `stationView` for every station name in the graph. Compare each message string with the last one and send the changed ones to the hubs marked active.
    - Every 60 rounds, `ctx.storage.put('times', learned)`.
  - Wrap the round in try/catch, log the error, and keep the alarm going.

- [ ] **Step 3: Write `live/src/hub.ts`.** `LiveHub extends DurableObject`.
  - `fetch` (WebSocket upgrade):
    - Read the hub name from header `x-hub` and store it once in storage.
    - `acceptWebSocket(server, ['st:' + name])`.
    - `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))`.
    - Get the current view with `collector.view(name)` and send it. If null, close with 4404.
    - When the socket count goes 0 → 1, call `collector.hubActive(hub, true)`.
  - `push(changed)`: send each message to `getWebSockets('st:' + name)`, wrapping each send in try/catch.
  - `webSocketClose` / `webSocketError`: if no other open sockets remain, call `hubActive(hub, false)`.

- [ ] **Step 4: Write `live/src/index.ts`.**
  - Check the `Origin` header against the allowed list. Missing Origin is allowed for `/stats` and `/snapshot`; `/live` without an allowed Origin → 403.
  - `/live`: pick `hub-${Math.floor(Math.random() * HUBS)}` and forward with header `x-hub`.
  - `/snapshot` and `/stats`: collector RPC.
  - `scheduled`: `COLLECTOR.ensure()`.
  - Export both classes.

- [ ] **Step 5: Write `scripts/live-smoke.ts`.** Usage: `node scripts/live-smoke.ts <base http url> [station=강남]`.
  - Connects a WebSocket to `/live` (with Origin `http://localhost:3000`) and prints the first message's line ids, per-direction train counts, and `stale`.
  - Waits 12 s and prints whether a second message arrived.
  - Fetches `/snapshot` and `/stats` and prints summaries.
  - Exits non-zero if no view arrives within 15 s.

- [ ] **Step 6: Build check.** Run `cd live && npx wrangler deploy --dry-run --outdir ../.cache/live-dry`. Expected: bundles with no errors, and both Durable Object classes are listed.

- [ ] **Step 7: Local run.**
  - Create `live/.dev.vars` with the two keys from `.env`.
  - Start `npx wrangler dev` in `live/` in the background, then call `/stats` once to start the alarm (or wait for the cron).
  - Run `node scripts/live-smoke.ts http://localhost:8787 강남`.
  - Expected: a view with lines `1002` and `1077` and both directions, `stale` empty or only lines that failed, and stats showing 19 lines `ok`.
  - Compare the view by eye with `curl "http://localhost:3000/api/subway/arrivals?name=강남"` (dev server): same lines and directions, similar trains.

- [ ] **Step 8: Run the full tests.** Run `npm test`. Expected: all pass.

- [ ] **Step 9: Commit.** Message: `subway live: tayou-live worker (collector + WebSocket hubs)`.

### Task 7: Deploy the Worker in shadow mode — STOP and ask first

- [ ] **Step 1: Ask the user.** Ask for approval to run, in `live/`:
  - `npx wrangler secret put SEOUL_SUBWAY_POSITION_KEY` and `… SEOUL_SUBWAY_ARRIVAL_KEY` (values piped from `.env`).
  - `npx wrangler deploy`.

  Say that screens do not change, and that the Worker costs about $5–15/month at current traffic, most of it inside the plan's included usage.
- [ ] **Step 2: After a yes, deploy and smoke-test.** Run the deploy, then `node scripts/live-smoke.ts https://tayou-live.<account>.workers.dev 강남`. Expected: same as Task 6 Step 7.
- [ ] **Step 3: Run for at least one weekday including rush hour.** Then read `/stats` and report to the user, per line:
  - ETA error p50/p90 for trains within 3 stops, for "timetable only" and "timetable + learning" side by side. If learning does not lower the error, recommend `VIEW_MODEL = 'tt'` and dropping `learn` (spec 4-3).
  - `leadP50`: negative means the position feed is first.
  - `changeP50`: the Seoul refresh interval.
  - Whether the spec §6 switch rule passes: lead ≥ 0 s not worse, p50 ≤ 30 s, p90 ≤ 60 s.

  If `changeP50` ≥ 10 s on every line, say so: the interval could go to 10 s with no loss (spec §6). That is the user's call.

### Task 8: Screen uses the socket (only after the shadow rule passes and the user agrees)

**Files:**
- Create: `lib/subway-live-client.ts`
- Modify: `components/Subway.tsx` (`useSubwayArrivals`, about lines 252–272)
- Test: `tests/subway-live-client.test.ts`

**Interfaces:**
- Consumes: the Task 6 message format, `SubwayLine` types.
- Produces:
  ```ts
  export type LiveView = { st: string; srv: number; lines: SubwayLine[]; stale: string[] };
  export const backoffMs: (attempt: number) => number; // 1000·2^attempt, max 30_000
  export function mergeLive(live: SubwayLine[], polled: SubwayLine[] | null, stale: string[]): SubwayLine[]; // live + polled lines whose id is stale, sorted by id
  export function toClientClock(lines: SubwayLine[], offsetMs: number): SubwayLine[]; // train.at - offset (offset = srv - Date.now() at receipt)
  type Deps = { WebSocket: typeof WebSocket; doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>; setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout };
  export function connectLive(base: string, name: string, on: { view(v: LiveView): void; down(): void }, deps?: Deps): () => void;
  ```

- [ ] **Step 1: Write the failing tests** with a fake WebSocket and a fake document:
  - `opens ws to <base>/live?st=<encoded> when visible`
  - `view() on a view message`
  - `down() on close, reconnect after backoff`
  - `no reconnect after 4404`
  - `closes when hidden, reopens when visible`
  - `stop() closes and cancels timers`
  - `mergeLive takes stale lines from the poll`
  - `toClientClock shifts at`
  - `backoffMs caps at 30 s`
- [ ] **Step 2: Run them and confirm they fail.** Run `node --test tests/subway-live-client.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `lib/subway-live-client.ts`.**
- [ ] **Step 4: Run them and confirm they pass.** Run `node --test tests/subway-live-client.test.ts`. Expected: PASS.
- [ ] **Step 5: Change `useSubwayArrivals` in `components/Subway.tsx`.**
  - `const LIVE = process.env.NEXT_PUBLIC_SUBWAY_LIVE_URL`.
  - With `LIVE`: `connectLive` sets `live` (lines put through `toClientClock`). `down()` sets `live` to null.
  - Polling runs only while `!LIVE || !live || live.stale.length > 0`. It is the existing `pollVisible` loop, unchanged.
  - Returned `lines`: `live ? mergeLive(live.lines, polled.lines, live.stale) : polled.lines`. `realtime` and `error` come from the poll as today.
  - Without `LIVE`, behaviour is exactly today's.
- [ ] **Step 6: Check in the browser.**
  - Set `.env.local` `NEXT_PUBLIC_SUBWAY_LIVE_URL=http://localhost:8787` and run `wrangler dev` plus the `tayou-dev` preview.
  - Open `/subway`, pick 강남. Check:
    - The network tab shows one WebSocket and no `/api/subway/arrivals` polling.
    - Cards and the track match.
  - Stop `wrangler dev`. Check that polling resumes within 15 s and the cards keep updating.
  - Restart it. Check that the socket comes back and polling stops.
  - Check the console for errors. Take a screenshot.
- [ ] **Step 7: Run the full tests and build.** Run `npm test && npm run build`. Expected: both pass.
- [ ] **Step 8: Commit.** Message: `subway: live push on the subway screen, polling as fallback`.
- [ ] **Step 9: STOP and ask the user.** Ask before setting `NEXT_PUBLIC_SUBWAY_LIVE_URL` in Vercel (production) and pushing to `main`.
