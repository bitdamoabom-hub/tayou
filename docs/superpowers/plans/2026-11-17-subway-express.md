# 지하철 급행 (급행만 보기 · 급행 정차역 · 급행 알림) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal (built for 9호선; see "What was built"):** On lines with express trains, a user can see only the express trains coming to their station, see which stations express trains stop at, and get an arrival alert for express trains only.

**Architecture:** A static list of express stops per line and direction, built once from the Seoul timetable API (`EXPRESS_YN = 'D'`), drives everything: whether a station shows the "급행만" toggle, the 급행 marks in 노선 보기, and whether an express alert can be made. Arrival cards filter the existing arrival API rows to express trains. When none is listed, they ask a new route that estimates the next express from the position feed (the existing line state and `eta()`). Express alerts add one column to `subway_alerts` and filter trains in the Worker's existing arrival decision.

**Tech Stack:** Next.js route handlers, React client components, Cloudflare Worker cron, Postgres (Supabase), node:test.

**Spec:** none written. The user picked three features on 2026-11-17 ("급행만 보기랑 급행 정차역 표시랑 급행 알림 기능"). This plan is the design; rulings below say what was decided for them.

## Global Constraints

- Never trade arrival freshness for cost: express rows from the arrival API keep the current 10 s memory + 15 s poll. Position estimates are labelled "약" and say they are estimates. Worst case: 5 s memory + 15 s poll + the feed's own lag.
- The local `.env` DATABASE_URL is the production DB. The migration (Task 4) is applied only after the user says yes.
- Push to main = production deploy. Ask first. Never deploy `live/`.
- The Worker deploy (`wrangler deploy` in `worker/`) is asked for separately and goes out after the DB migration and before or with main.
- Korean UI copy matches the existing tone ("~예요/~어요").

## Data findings (2026-11-17, real calls)

| Line | Timetable `EXPRESS_YN` | Arrival feed marks 급행 | Observed list `g.express` |
|---|---|---|---|
| 1호선 | yes (`D`/`G`; e.g. 구로 하행 137 D of 391) | yes | many stations; includes some doubtful ones |
| 9호선 | yes (당산 상행 122 D of 245) | yes | correct 16 stations |
| 경의중앙, 수인분당 | no rows (INFO-200) | yes | missing |
| 공항철도 직통, 경춘 ITX | no rows | not seen | every station (wrong) |
| 4호선 | all `G` | — | — |

So v1 covers **1호선 and 9호선**, where an official source exists. 경의중앙 and 수인분당 come later from an official Korail source (Task 6, only if one is found). 공항철도 직통 and 경춘 ITX are out: the realtime feeds don't carry them.

## Review Focus

1. A station on an express line where express trains don't stop (e.g. 9호선 신목동): no toggle, no express alert option, and 노선 보기 still shows where the nearest express stop is.
2. "급행만" when the arrival API lists no express train: the position estimate shows, labelled "약 n분", or "지금 오는 급행이 없어요" when there is none.
3. 1호선 특급 stops at fewer stations than 급행: the mark says "급행 정차"; a 특급 may skip a marked station. Copy must not promise otherwise.
4. An express alert where the express is third in line and not yet in the arrival API's rows: the alert waits and fires once it is listed (alert thresholds are a few stops, so it will be).
5. Existing alerts after the migration: `express_only` defaults to false, so nothing changes for them.

---

### Task 1: Express stops list (static data)

**Files:**
- Create: `scripts/import-subway-express.ts`, `lib/subway-express.json`, `lib/subway-express.ts`
- Test: `tests/subway-express.test.ts`

**Interfaces:**
- Produces: `lib/subway-express.json` shaped `{ [lineId: string]: { [updn: string]: string[] } }` (station names as in `subway-graph.json`).
- Produces: `expressStops(lineId: string, updn: string): Set<string> | null` (null = this line has no list) and `isExpressStop(lineId, updn, name): boolean | null`.
- Produces: `stopsExpress(g: Graph, statnId: string, updn: string): boolean`: the list when the line has one, else `g.express`. `lib/subway-motion.ts` (`stops`) and `lib/subway-live.ts` (`eta`) switch to it.

- [ ] Write the script: for every `subway_lines` row of 01호선 and 09호선, call `ttUrl(key, station_cd, 1, inout)` for inout 1 and 2 (weekday). A station is an express stop for that direction if any row has `EXPRESS_YN === 'D'`. Map `inout` 1 → 상행/내선, 2 → 하행/외선 (same rule as `subway-last.ts`). Map names to graph names with the existing `matchKey`. Print unmatched names. Write the JSON. About 160 stations × 2 calls, run by hand once (re-run when timetables change). It uses `SEOUL_SUBWAY_ARRIVAL_KEY`.
- [ ] Run it. Expected for 9호선 하행: 김포공항, 마곡나루, 가양, 염창, 당산, 여의도, 노량진, 동작, 고속터미널, 신논현, 선정릉, 봉은사, 종합운동장, 석촌, 올림픽공원, 중앙보훈병원 (16). Check 1호선 by eye against Korail's 급행 stop maps: 구로~동인천 경인 급행, 용산~천안 경부 급행.
- [ ] Tests (fail first): 9호선 당산 하행 → true; 9호선 신목동 → false; 2호선 강남 → null; `stopsExpress` for 공항철도 falls back to `g.express`.
- [ ] Update the `subway-motion` and `subway-live` tests that use express to the new source; full suite green.
- [ ] Commit: `subway: express stops from the timetable (1·9호선)`.

### Task 2: 급행 marks in 노선 보기

**Files:** Modify `app/api/subway/line/route.ts`, `components/LineSheet.tsx`, `app/globals.css`.

**Interfaces:** Consumes `expressStops` (Task 1). The response gains `express: number[] | null` (row indexes where express trains stop; null = line has no list).

- [ ] Test first in `tests/subway-motion.test.ts` style or a route-level helper: 9호선 당산 하행 view marks 당산, 염창, 가양 rows and not 신목동.
- [ ] Route adds `express`. The sheet draws a small "급" chip after the station name on those rows. The legend line under the sheet reads "급 = 급행 정차역 (특급은 일부 역을 지나칠 수 있어요)". Only shown when `express` is not null.
- [ ] Check in the browser: 9호선 당산 하행 and 1호선 구로 하행.
- [ ] Commit: `subway: express stops marked in the line sheet`.

### Task 3: 급행만 보기 on the arrival card

**Files:**
- Create: `app/api/subway/express/route.ts`, `lib/subway-line-source.ts` (move `state`/`trainsOf`/`limitedAt` out of `app/api/subway/line/route.ts` so both routes share one memory per line)
- Modify: `components/Subway.tsx`, `app/globals.css`
- Test: `tests/subway-express.test.ts` (next-express helper)

**Interfaces:**
- Produces: `nextExpress(trains: LiveTrain[], meId: string, updn: string, g, times, now): { no, dest, sec, stops }[]` (up to 2, sorted by arrival, express trains only, using `eta()`).
- Produces: `GET /api/subway/express?line=1009&station=당산&updn=하행` → `{ at, trains: [{ no, dest, sec, stops }] }`. Errors are the same as `/api/subway/line` (400, 404, 429, 502). No cache header.

- [ ] Tests (fail first): an express train 3 stops up is returned with `eta`'s seconds; a local train is not; an express that won't stop at the target (not in the list) is not.
- [ ] UI: when `isExpressStop(line.id, d.updn, sel.name)` is true, the direction card shows a small `급행만` toggle (`.seg`-style pill, remembered per line in `localStorage`, wrapped in try/catch). When on:
  - Rows = the arrival rows with `kind !== '일반'`.
  - If there are none, fetch `/api/subway/express` (every 15 s while on and visible, `pollVisible`). Show up to 2 as "약 n분 · n정거장 전 · {dest}행 급행" with the note "열차 위치로 추정한 시간이에요".
  - If that is empty too: "지금 오는 급행이 없어요".
  - The track keeps showing all trains (it is the line, not the filter).
- [ ] Browser check on 9호선 당산 and 1호선 구로; the toggle is absent on 신목동 and on 2호선.
- [ ] Commit: `subway: express-only view on arrival cards`.

### Task 4: Express alert, DB and API

**Files:**
- Create: `db/020-subway-express-alerts.sql`: `alter table subway_alerts add column if not exists express_only boolean not null default false;`
- Modify: `db/schema.sql`, `lib/subway-alert-input.ts`, `app/api/subway/alerts/route.ts` and `[id]/route.ts` (read/write the column), `lib/subway-alert-logic.ts` (`SubwayAlertRow.expressOnly`)
- Test: `tests/subway-alert-input.test.ts`, `tests/subway-alert-logic.test.ts`

- [ ] Tests (fail first):
  - input: `expressOnly: true` is accepted for `kind: 'arrival'` only when `isExpressStop` is true for that station, line and direction. Otherwise the message is "이 역은 급행이 서지 않아요." For `kind: 'last'` it is always false.
  - logic: `decideSubwayArrival` with `expressOnly` ignores 일반 trains (a 일반 train 1 stop away doesn't notify; a 급행 train at the threshold does).
- [ ] Implement. `decideSubwayArrival` filters `trains` by `t.kind !== '일반'` when `a.expressOnly`; nothing else changes.
- [ ] **Ask the user** before applying `020` to the production DB. Apply it only after a yes.
- [ ] Commit: `subway: express-only arrival alerts (db 020, input, decision)`.

### Task 5: Express alert, Worker and form

**Files:** Modify `worker/src/subway.ts` (select `express_only`, pass it into the row), `components/SubwayAlertSheet.tsx`, `components/MyAlerts.tsx` (or wherever subway alerts are listed: show "급행만").

- [ ] Worker test or existing worker-logic test extended so a row with `express_only` reaches `decideSubwayArrival`.
- [ ] Form: on arrival alerts at an express stop, a "급행만 알림" switch under the stop stepper. The notification text says "급행" ("당산 급행 김포공항행이 2정거장 전이에요").
- [ ] Commit: `subway: express alert in the worker and the alert form`.
- [ ] Deploy order when the user approves: DB 020 (Task 4) → `worker/` → main.

### Task 6 (only if an official source is found): 경의중앙 · 수인분당

- [ ] Look for an official Korail stop list or API for 경의중앙 and 수인분당 급행 (data.go.kr, Korail site). If there is one, add those lines to `subway-express.json` with the source and date in the script header. If not, leave them out and record that in `docs/launch-todo.md`.

## Rulings (made in this plan)

- v1 = 1호선 and 9호선 only. Those are the lines with an official timetable flag. Cost if wrong: 경의중앙 and 수인분당 users don't get the features yet.
- The toggle and the express alert appear only at express stops on lines with a list. A toggle that can never show a train would confuse.
- "급행만" falls back to a position-feed estimate when the arrival API lists no express. The arrival API lists only about 2 trains per direction on 1~9호선, so the toggle would often be empty without it. This costs position-API calls (the shared 90,000/day counter) only while someone has the toggle on.
- 특급 is treated as 급행 (the arrival feed calls it 특급; the filter is `kind !== '일반'`), with copy that says 특급 may skip some marked stations.
- `g.express` stays as the fallback for lines without a list, so 노선 보기 movement for other lines doesn't change.

## What was built (2026-11-17)

Commits 7eda0c4 (stops), 7c08713 (line sheet marks), b6c5a62 (급행만 + /api/subway/express), 091ad7d (alert input, decision,
Worker, db/020), 83fbe83 (alert form).

- Ruling: **9호선 only**, not 1·9호선. The timetable's `EXPRESS_YN` is unusable on 1호선: K1037 is marked "D" yet stops at both 구로 and
  구일, two minutes apart. Express trains are found instead as trains that skip stations between their first and last stop. That gives
  exactly 9호선's 16 stations, but 1호선's timetable has no real express runs on the 경인 side, and the 경부 express platforms at
  구로·신도림 sit under other station codes. If wrong: 1호선 users get no express features until the CSV below is imported.
- Ruling: the list is one set per line, not per direction (9호선 express stops are the same both ways). If wrong: a one-way stop would show both ways.
- Ruling: the import script doesn't add to `seoul_subway_tt` (~80 calls once), so it never writes to the production DB.
- 9호선's arrival API lists 1 express + 1 local per direction at express stops, so "급행만" mostly fills from it. The position estimate
  shows where the arrival API is empty (seen at 신논현, where the arrival API returns no 9호선 rows: a separate issue to look at).
- Not checked in the browser: the alert form (needs a login) and saving an express alert (needs db/020 on the production DB).

## Next: 1호선 · 공항철도 (and maybe 경의중앙 · 수인분당) from 국토교통부 급행노선

data.go.kr fileData 15122969 "국토교통부_수도권 도시철도 급행노선" (CSV, 285 rows, 2026-06-17, yearly, 이용허락범위 제한 없음).
Columns 급행명 (EXPT_NM), 급행구성순서 (EXPT_CONS_ORDR), 역명 (STIN_NM). The description names 용산-동인천 급행 (16 stops), 특급 (9),
용산-신창 (23), 서울역-신창 (21), 서울역-인천공항 직통 (3). Which other lines it covers is not known until the file is opened.
Steps: download the CSV (user's OK), map each 급행명 to a line id, match names with `matchKey`, write the stops into
`lib/subway-express.json` next to 9호선 (the timetable result), and re-check 1호선's line sheet, toggle and alert.
