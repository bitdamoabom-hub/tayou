# 홈 "내 버스" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put "where is the bus I need to catch" at the top of home: a live mini route strip, a departure verdict from the user's walk time, an ETA error range (home and alert form), next bus / seats / crowd, an arrival buzz, a collapsed "정보 없음" group, and an animated login loader.

**Architecture:** Two new pure modules (`lib/eta.ts`, `lib/my-bus.ts`) hold every rule and are unit-tested. UI: a new `MyBusHero` (reusing the existing `/api/routes/[routeId]/stops|positions` endpoints and `lib/bus-position.ts`), a `WalkSheet`, and a `LoginLoader`. Per-stop walk time and the pinned route live in the existing localStorage favorites. No Worker, DB or API-route changes.

**Tech Stack:** Next.js 16 (app router, client components), TypeScript, node:test, plain CSS in `app/globals.css`.

**Spec:** `docs/superpowers/specs/2026-11-15-home-my-bus-design.md`

## Global Constraints
- No new dependencies. No changes to `worker/`, `db/`, or `app/api/`.
- All copy is Korean and matches the spec's wording ("여유 있어요", "지금 나가세요", "빠듯해요", "이번 건 어려워요", "보통 3~6분", "운행 정보 없는 버스 N개").
- Colors come from the existing CSS variables (`--accent #3ddcff`, `--card`, `--sub`, …). Every animation is disabled under `@media (prefers-reduced-motion: reduce)`.
- Times inside `lib/eta.ts` are seconds; only text helpers produce minutes.
- Position polling: 15s, only while the page is visible, only when the hero bus is ≤ 15 stops away; stop polling on any error or 429 and fall back to the arrival-only strip.
- Tests: `npm test` (node --test). Files keep CRLF line endings (edit with the Edit tool, not a Python text-mode write).
- Deploying (push to main) needs the user's approval.

## Review Focus
1. Tab hidden for minutes, then shown: the countdown must not sit at "0분"/"어려워요" from stale data. The hero refetches on `visibilitychange` (home already does) and recomputes from the new `fetchedAt`.
2. Position API returns 429 (quota) or 502: the hero keeps working on arrival data alone (strip of dots + "N정거장 전"), no error banner over the verdict.
3. The hero bus disappears from the arrivals list or its plate changes between polls: pick again; never show a strip for a bus not in the current arrivals.
4. Logged out (no alerts, `me === null`): hero still shows using pinned / soonest.
5. Arrival plate and position plate formats can differ (Seoul `plainNo` vs arrival `plateNo1`): if no plate match, use `approaching(buses, mySeq)[0]`.

---

### Task 1: ETA, error range and departure verdict (`lib/eta.ts`)

**Files:**
- Create: `lib/eta.ts`
- Test: `tests/eta.test.ts`

**Interfaces:**
- Produces:
  - `export const PER_STOP_SEC = 90, WALK_SLACK_SEC = 60;`
  - `export type Band = { eta: number; early: number; late: number; estimated: boolean }` (seconds)
  - `export function etaBand(sec: number | null, loc: number | null, elapsedSec?: number): Band | null` — `eta = max(0, sec − elapsed)`; when `sec` is null and `loc` isn't, `eta = max(0, loc × 90 − elapsed)` and `estimated: true`; both null → `null`. `early = max(0, eta − max(45, 0.2·eta))`, `late = eta + max(60, 0.3·eta)`.
  - `export function rangeText(b: Band): string` — `보통 ${floor(early/60)}~${ceil(late/60)}분`, with `hi = lo + 1` when `hi ≤ lo`.
  - `export type Verdict = { kind: 'relaxed' | 'go' | 'hurry' | 'if-late' | 'missed'; leaveIn: number }` (`leaveIn` seconds)
  - `export function verdict(b: Band, walkSec: number, loc: number | null): Verdict` — `leaveIn = early − walk − 60`; `loc ≤ 1 && eta < 60` → `missed`; `leaveIn > 60` → `relaxed`; `leaveIn ≥ −30` → `go`; `eta − walk ≥ 0` → `hurry`; `late − walk ≥ 0` → `if-late`; else `missed`.
  - `export function keepGo(goLeaveIn: number | null, v: Verdict): Verdict` — when `goLeaveIn !== null && v.kind === 'relaxed' && v.leaveIn ≤ goLeaveIn + 120` return `{ kind: 'go', leaveIn: v.leaveIn }`, else `v`.
  - `export function stopsPace(sec: number | null, loc: number | null): { pace: number; estimated: boolean }` — `sec/loc` when both > 0, else `{ pace: 90, estimated: true }`.
  - `export function recommendStops(paceSec: number, walkSec: number): number` — smallest N in 3..10 with `etaBand(N·pace, null)!.early ≥ walk + 60`; 10 if none.

- [ ] **Step 1: Write the failing tests**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etaBand, rangeText, verdict, keepGo, stopsPace, recommendStops } from '../lib/eta.ts';

test('etaBand: counts down from the fetch and widens the late side', () => {
  assert.deepEqual(etaBand(300, 3), { eta: 300, early: 240, late: 390, estimated: false });
  assert.deepEqual(etaBand(300, 3, 100), { eta: 200, early: 155, late: 260, estimated: false });
  assert.deepEqual(etaBand(20, 1, 60), { eta: 0, early: 0, late: 60, estimated: false });
  assert.deepEqual(etaBand(null, 4), { eta: 360, early: 288, late: 468, estimated: true });
  assert.equal(etaBand(null, null), null);
});

test('rangeText: whole minutes, never an empty range', () => {
  assert.equal(rangeText(etaBand(240, 3)!), '보통 3~6분');
  assert.equal(rangeText(etaBand(30, 1)!), '보통 0~2분');
});

test('verdict: judged by the early end', () => {
  assert.deepEqual(verdict(etaBand(540, 6)!, 180, 6), { kind: 'relaxed', leaveIn: 192 });
  assert.deepEqual(verdict(etaBand(300, 3)!, 180, 3), { kind: 'go', leaveIn: 0 });
  assert.equal(verdict(etaBand(200, 2)!, 180, 2).kind, 'hurry');
  assert.equal(verdict(etaBand(150, 2)!, 180, 2).kind, 'if-late');
  assert.equal(verdict(etaBand(60, 3)!, 180, 3).kind, 'missed');
  assert.equal(verdict(etaBand(50, 1)!, 0, 1).kind, 'missed'); // 1 stop away, < 1 min: too late even next door
});

test('keepGo: once "지금 나가세요", only a 2+ minute slip goes back to relaxed', () => {
  assert.equal(keepGo(0, { kind: 'relaxed', leaveIn: 100 }).kind, 'go');
  assert.equal(keepGo(0, { kind: 'relaxed', leaveIn: 121 }).kind, 'relaxed');
  assert.equal(keepGo(null, { kind: 'relaxed', leaveIn: 100 }).kind, 'relaxed');
});

test('stopsPace and recommendStops', () => {
  assert.deepEqual(stopsPace(300, 3), { pace: 100, estimated: false });
  assert.deepEqual(stopsPace(null, 3), { pace: 90, estimated: true });
  assert.equal(recommendStops(90, 180), 4);  // 4×90=360 → early 288 ≥ 240
  assert.equal(recommendStops(90, 0), 3);
  assert.equal(recommendStops(30, 1800), 10);
});
```

- [ ] **Step 2: Run to see it fail** — Run: `node --test tests/eta.test.ts` — Expected: FAIL, cannot find module `../lib/eta.ts`.
- [ ] **Step 3: Implement `lib/eta.ts`** per the Interfaces block (pure, no imports).
- [ ] **Step 4: Run to see it pass** — Run: `node --test tests/eta.test.ts` — Expected: all pass.
- [ ] **Step 5: Commit** — `git add lib/eta.ts tests/eta.test.ts && git commit -m "eta: error range and departure verdict"`

### Task 2: Picking "내 버스" and the strip rows (`lib/my-bus.ts`)

**Files:**
- Create: `lib/my-bus.ts`
- Test: `tests/my-bus.test.ts`

**Interfaces:**
- Consumes: `Arrival` (`lib/alert-logic.ts`), `AlertItem` (`lib/alerts-client.ts`, type-only import), `RouteStop` (`lib/bus-position.ts`).
- Produces:
  - `export type MyBusPick = { arrival: Arrival; reason: 'alert' | 'pinned' | 'soonest'; alert?: AlertItem }`
  - `export const hasInfo = (a: Arrival) => a.locationNo1 !== null || a.predictTimeSec1 !== null;`
  - `export function pickMyBus(arrivals: Arrival[], stop: { region: string; id: string; pinned?: number }, watching: AlertItem[]): MyBusPick | null` — `watching` is already filtered to status `'watching'`. Order: (1) an alert with `kind !== 'last'`, same `region`/`station_id`, whose `route_id` matches an arrival with info — earliest `predictTimeSec1` (null last); (2) `pinned` route if it has info; (3) the arrival with the smallest `predictTimeSec1`, else smallest `locationNo1`; (4) `null`.
  - `export function pickStartStop(favorites: { region: string; id: string }[], watching: AlertItem[]): string | null` — `"region:id"` of the first favorite with a watching non-`last` alert, else `null`.
  - `export type StripRow = { kind: 'stop'; stop: RouteStop; mine: boolean } | { kind: 'gap'; count: number }`
  - `export function stripRows(stops: RouteStop[], busSeq: number, mySeq: number): StripRow[]` — all stops `busSeq..mySeq` when `mySeq − busSeq ≤ 5`; otherwise `[stop busSeq, gap(mySeq − busSeq − 3), stop mySeq−2, stop mySeq−1, stop mySeq]`. Stops missing from `stops` are skipped.
  - `export function splitNoInfo(arrivals: Arrival[]): { live: Arrival[]; noInfo: Arrival[] }` — by `hasInfo`, order kept.

- [ ] **Step 1: Write the failing tests** — `tests/my-bus.test.ts`, reusing the `arr()` builder style from `tests/alert-logic.test.ts`:
  - `pickMyBus`: a watching alert for route B beats a sooner route A (`reason: 'alert'`); an alert on another station is ignored; a `kind: 'last'` alert is ignored; `pinned` beats soonest (`reason: 'pinned'`); a pinned route with no info falls through to soonest; soonest by seconds, then by stops when no seconds; all no-info → `null`.
  - `pickStartStop`: returns `"seoul:122000212"` when that favorite has a watching alert; `null` with none.
  - `stripRows`: bus 3 stops away → 4 stop rows, last `mine: true`; bus 9 away → `[stop, {kind:'gap',count:6}, stop, stop, stop(mine)]`.
  - `splitNoInfo`: keeps order, moves no-info routes out.
- [ ] **Step 2: Run to see it fail** — `node --test tests/my-bus.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `lib/my-bus.ts`** per Interfaces.
- [ ] **Step 4: Run to see it pass** — `node --test tests/my-bus.test.ts` — Expected: all pass.
- [ ] **Step 5: Commit** — `git add lib/my-bus.ts tests/my-bus.test.ts && git commit -m "my-bus: pick the bus to show and the strip rows"`

### Task 3: Hero card on home

**Files:**
- Modify: `lib/favorites.ts` (fields + setters)
- Modify: `components/BusView.tsx` (export `once`, `getJson`; no behavior change)
- Create: `components/MyBusHero.tsx`, `components/WalkSheet.tsx`
- Modify: `components/MyBuses.tsx`, `app/globals.css`

**Interfaces:**
- Consumes: Task 1 and Task 2 exports; `findMySeq`, `approaching`, `type BusPos`, `type RouteStop` from `lib/bus-position.ts`; `buzz` from `lib/haptics.ts`; `statusOf` from `lib/alerts-client.ts`.
- Produces:
  - `Favorite` gains `walkMin?: number; pinned?: number`.
  - `export function setWalkMin(s: Pick<Station,'region'|'id'>, min: number | null): void` (clamped 1..30, null clears)
  - `export function togglePin(s: Pick<Station,'region'|'id'>, routeId: number): void` (same route again clears)
  - `MyBusHero` props: `{ stop: Favorite; pick: MyBusPick; fetchedAt: Date; onOpen: () => void; onAlert?: () => void; onWalk: () => void }`
  - `WalkSheet` props: `{ stop: Favorite; initial: number | null; onClose: () => void }` — −/+ stepper 1..30, saves with `setWalkMin`.

- [ ] **Step 1: Favorites fields and setters.** Add the two fields and functions next to `renameFavorite`, same `write(read().map(...))` pattern.
- [ ] **Step 2: Export `once` and `getJson` from `BusView.tsx`.** Run `npx tsc --noEmit -p .` — Expected: no output.
- [ ] **Step 3: `MyBusHero`.**
  - **Countdown:** a 1s `setInterval` re-renders; `elapsed = (Date.now() − fetchedAt) / 1000`; `band = etaBand(pick.arrival.predictTimeSec1, pick.arrival.locationNo1, elapsed)`.
  - **Walk time:** `walk = stop.walkMin ?? pick.alert?.lead_min ?? null`. With a walk time, `verdict` → `keepGo` (`goLeaveIn` kept in a ref per `plateNo1`) → the verdict row (colors per mockup). Without one, show the "🚶 걸음 시간을 정하면 언제 나갈지 알려 드려요" chip, which calls `onWalk`.
  - **Missed:** compute the same for bus 2 (`predictTimeSec2`, `locationNo2`) and show "다음 버스 N분".
  - **Chips:** seats (`remainSeatCnt1 ≥ 0`), crowd (from positions when known), 저상, "놓치면 다음 N분".
  - **Strip:** when `locationNo1 ≤ 15`, fetch stops via `once()` and positions every 15s via `getJson()`, paused while `document.hidden`. Choose the bus by plate match, else `approaching(buses, mySeq)[0]`, and render `stripRows`. On any fetch error or 429, stop polling and render the dot-strip fallback from `locationNo1`.
  - **Reason label:** "평일 8시 알림" uses the alert's start hour, "★ 고정", or "가장 빨리 와요".
  - **Buzz:** when `locationNo1 ≤ 1` for a plate not yet buzzed, call `buzz(200)` and add the `flash` class once.
- [ ] **Step 4: `WalkSheet`** using the existing `Sheet` component and `.stepper` styles.
- [ ] **Step 5: `MyBuses` integration.**
  - **Start stop:** the initial `selKey` comes from `pickStartStop(favorites, watching)`, where `watching = alerts.filter(a => statusOf(a, me?.pausedUntil) === 'watching')`. Apply it only until the user taps a stop.
  - **Hero:** render `<MyBusHero>` above the list when `pickMyBus` returns a pick. `onOpen` calls `setBus`; `onAlert` opens the alert form (only when logged in).
  - **List:** show `live` without the hero's arrival. Each card gets a ★ button calling `togglePin`.
  - **No info:** `noInfo` folds into a "운행 정보 없는 버스 N개 ⌄" toggle (local state).
  - **Fetch time:** expose `fetchedAt` from `useArrivals` (already `at`).
- [ ] **Step 6: CSS** for the hero, strip, verdict states, chips, walk sheet, and flash animation, plus the reduced-motion rule.
- [ ] **Step 7: Verify.**
  - `npx tsc --noEmit -p . && npm test` — Expected: no type errors, all tests pass.
  - Then run the `tayou-dev` preview at 375×812 with a favorite stop. Expected: the hero shows the stop names, the countdown ticks, "보통 a~b분" appears, and setting a walk time shows a verdict. With the network tab blocking `/api/routes`, the dot strip appears with no error.
- [ ] **Step 8: Commit** — `git commit -m "home: 내 버스 hero with live strip, walk time and departure verdict"`

### Task 4: Error range and recommendation in the alert form

**Files:**
- Modify: `components/WhenField.tsx`, `components/AlertForm.tsx`, `app/globals.css`

**Interfaces:**
- Consumes: `etaBand`, `rangeText`, `stopsPace`, `recommendStops`, `WALK_SLACK_SEC` (Task 1); `useFavorites`, `sameStop` (favorites).
- Produces: `WhenField` gains props `pace: { pace: number; estimated: boolean }` and `walkMin: number | null`.

- [ ] **Step 1: `AlertForm`** passes `pace={stopsPace(arrival.predictTimeSec1, arrival.locationNo1)}` and `walkMin` from the favorite matching `station` (or `null`).
- [ ] **Step 2: `WhenField`, 정거장 전 mode.**
  - Under the stepper, show `${n}정거장 전 ≈ 약 ${round(n·pace/60)}분 전 알림 · 버스에 따라 ${rangeText(...)}`, with "(평균 기준)" when `estimated`.
  - With `walkMin`, also show "걸어서 ${walkMin}분이면 ${rec}정거장 전을 추천해요" and a [추천값으로] button that sets `threshold: rec`. Hide the button when `rec === threshold`.
- [ ] **Step 3: `WhenField`, 나갈 시간 mode.** Show the line "버스가 빨리 오면 1~2분 일찍, 늦으면 조금 늦게 알림이 갈 수 있어요."
- [ ] **Step 4: Verify.**
  - `npx tsc --noEmit -p . && npm test` — Expected: pass.
  - In the preview, open the alert form from a bus card. Expected: the lines update as −/+ changes; the recommendation appears after a walk time is set on the home hero.
- [ ] **Step 5: Commit** — `git commit -m "alert form: show the time range for N stops and a recommended N"`

### Task 5: Login loader

**Files:**
- Create: `components/LoginLoader.tsx`
- Modify: `app/login/page.tsx`, `app/globals.css`

**Interfaces:**
- Produces: `export default function LoginLoader({ step }: { step: 'going' | 'checking' | 'done' })` — logo, 3 stop dots plus a bus icon travelling across, and the label "구글로 이동하는 중…" / "계정 확인하는 중…" / "환영해요 ✓".

- [ ] **Step 1: `LoginLoader`** with CSS keyframes (the bus moves left to right over ~1.6s, dots light in turn) and a static fallback under `prefers-reduced-motion`.
- [ ] **Step 2: Login page states.**
  - Map the states: `checking` → loader `checking`; `busy` → `going`; while POSTing `/api/auth/firebase` → `checking`; on ok → `done` for 600ms, then `location.replace('/me?welcome=1')`.
  - Keep the error state and the button as they are.
- [ ] **Step 3: Verify.**
  - `npx tsc --noEmit -p .` — Expected: no output.
  - Preview `/login?go=1` — Expected: the loader animates until the Google page opens.
  - Preview `/login` — Expected: the loader shows briefly, then the button.
- [ ] **Step 4: Commit** — `git commit -m "login: animated bus loader"`

### Task 6: Whole-feature check

- [ ] **Step 1:** `npm test && npx next build` — Expected: all tests pass, build succeeds.
- [ ] **Step 2:** In the preview at 375×812, check each Review Focus item:
  - Hide the tab for 2 minutes, then return.
  - Block `/api/routes` to simulate the 429/502 fallback.
  - Use a logged-out session.
  - Use a Seoul stop (plate format) and a Gyeonggi stop.
- [ ] **Step 3:** Ask the user before pushing to main.
