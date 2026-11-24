# 루틴 여러 버스 고르기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 출퇴근 루틴의 버스 구간에서 같은 정류장의 버스를 여러 개(본 노선 + 3개까지) 고를 수 있게 하고, 그중 먼저 오는 버스로 알림을 보낸다.

**Architecture:** 구간 하나에 알림 하나는 그대로 두고, `alerts.also_routes`에 추가 노선 `[{routeId, routeName, staOrder}]`을 넣는다. 판단(`lib/alert-logic.ts`)은 본 노선과 추가 노선을 차례로 보고 처음 울릴 버스 하나로 알린다. Worker는 추가 노선까지 도착 정보를 가져온다. 하차 정류장은 본 노선 기준(이름+순번)으로 저장하고, 추가 노선에서는 이름으로 찾는다.

**Tech Stack:** Next.js(App Router), Cloudflare Worker, Postgres(`postgres` 패키지), node --test.

**Spec:** 이 대화에서 사용자와 정한 내용(별도 설계서 없음):
- 버스만 여러 개. 지하철은 그대로 한 방면.
- 구간의 첫 탑승만 해당. 환승 뒤 버스(`routines.transfer.next`)는 한 노선 그대로.
- 알림 한도는 구간당 1개로 센다.
- 놓쳤어요는 추가 노선까지 복사.
- 홈은 고른 노선의 도착을 합쳐 보여 준다.
- 반대로 채우기는 노선마다 뒤집고, 돌아오는 길에 같은 정류장에서 타는 노선만 남긴다.

## Global Constraints

- 추가 노선은 **최대 3개**(본 노선 포함 4개). 본 노선과 겹치거나 서로 겹치면 400.
- `kind = 'last'`(막차) 알림은 추가 노선을 무시한다. 루틴은 언제나 `kind = 'arrival'`.
- DB 마이그레이션은 `db/038-alert-also-routes.sql`. 운영 DB에는 **사용자 승인 뒤, 코드 배포 전에** 적용한다.
- 푸시·배포(push to main, `wrangler deploy`)는 사용자 승인 뒤에만 한다.
- 한국어 문구:
  - 카드: `143번 외 2`
  - 알림 메시지: 실제로 오는 노선 이름(`🚌 6512번이 …`)
- 도착 정보의 신선도는 줄이지 않는다(캐시·주기 그대로).
- 커밋하지 않는 파일: `next-env.d.ts`, `.claude/`, `docs/brand/*.png`, `docs/superpowers/specs/2026-11-23-transfer-routing-design.md`.

## Review Focus

1. **추가 노선이 그 정류장을 지나지 않거나 Seoul 노선 전체 데이터에 정류장이 없는 경우.** 기대: 그 정류장만 정류장 자체 호출(fallback)로 넘어가고, 다른 노선 알림은 그대로 판단한다. Task 3에서 `fromRoutes`가 `parts.every(p => p.length)`를 지키는지 확인한다.
2. **본 노선과 추가 노선이 같은 판단 주기에 동시에 울릴 조건.** 기대: 메시지 하나, 본 노선 우선. Task 2에 테스트가 있다.
3. **놓쳤어요(`skipPlate`) 뒤 다른 노선 버스가 먼저 오는 경우.** 기대: 그 버스로 알린다. 번호판으로 거르기 때문에 노선과 상관없이 같은 버스만 빠진다. Task 2에 테스트가 있다.
4. **추가 노선을 타고 탔어요를 누를 때 하차 정류장 이름이 그 노선에 없는 경우.** 기대: 미리 고르지 않고 사용자가 고른다. Task 6에 테스트가 있다.
5. **038 전 알림 행(`also_routes` null).** 기대: 지금과 똑같이 동작한다. Task 1과 Task 2에 테스트가 있다.

---

### Task 1: DB 038 + 입력 검사 + 저장 + 놓쳤어요 복사

**Files:**
- Create: `db/038-alert-also-routes.sql`
- Modify: `lib/alert-input.ts`, `lib/routine-set.ts` (`parseLeg`), `lib/routine-save.ts:20-30` (`insertAlert`), `app/api/alerts/[id]/again/route.ts`
- Test: `tests/alert-input.test.ts`, `tests/routine-set.test.ts`

**Interfaces:**
- Produces: `export type AlsoRoute = { routeId: number; routeName: string; staOrder: number }` (in `lib/alert-input.ts`). `AlertInput.alsoRoutes: AlsoRoute[]` is always an array, `[]` when the field is missing.
- `parseAlertInput` reads `b.alsoRoutes`. A missing field means `[]`.

- [ ] **Step 1: Write the migration.** `alter table alerts add column if not exists also_routes jsonb;` with a one-line comment. null and `[]` mean the same thing.
- [ ] **Step 2: Write the failing tests** in `tests/alert-input.test.ts`:
  - `alsoRoutes 없으면 빈 배열`: `value.alsoRoutes` deepEquals `[]`.
  - `alsoRoutes 3개까지 받음`: 3 valid entries come back as numbers.
  - `alsoRoutes 4개면 거절`: `ok === false`.
  - `alsoRoutes에 본 노선이나 중복 있으면 거절`: `ok === false` for both cases.
  - `alsoRoutes 모양 틀리면 거절`: a non-digit routeId, an empty routeName and a missing staOrder each give `ok === false`.
- [ ] **Step 3: Run the tests and watch them fail.** `node --test tests/alert-input.test.ts` should FAIL.
- [ ] **Step 4: Implement in `parseAlertInput`.**
  - Use the existing `int`/`shortText(…, 20)` checks. Error text: `'함께 볼 버스 정보가 올바르지 않아요.'`
  - Force `[]` when `kind === 'last'`.
- [ ] **Step 5: Wire it through.**
  - `insertAlert` saves `also_routes = ${a.alsoRoutes.length ? sql.json(a.alsoRoutes) : null}`.
  - `again/route.ts` copies `a.also_routes` into the new row.
  - `parseLeg` already passes `b.alert` into `parseAlertInput`. In `tests/routine-set.test.ts`, add `parseLeg 버스 구간이 alsoRoutes를 넘김`.
- [ ] **Step 6: Run the tests and watch them pass.** `npm test` and `npx tsc --noEmit` should be all green.
- [ ] **Step 7: Commit.** Message: `루틴 여러 버스: also_routes 칸(DB 038)과 입력 검사·저장·놓쳤어요 복사`

### Task 2: Notify on whichever chosen bus fits first (`lib/alert-logic.ts`)

**Files:**
- Modify: `lib/alert-logic.ts` (`AlertRow`, `planStation`, `needsConfirm`)
- Test: `tests/alert-logic.test.ts`

**Interfaces:**
- Consumes: `AlsoRoute` from Task 1.
- Produces:
  - `AlertRow.alsoRoutes?: AlsoRoute[] | null`
  - `export const routesOf = (a: AlertRow): { routeId: number; routeName: string; staOrder: number | null }[]`. It returns the main route first, with `staOrder: null` (the caller knows the main route's order), then the extra routes. For `kind === 'last'` it returns the main route only.
  - `export function decideAny(a: AlertRow, arrivals: Arrival[]): Decision`

- [ ] **Step 1: Write the failing tests:**
  - `decideAny: 추가 노선만 조건 맞으면 그 노선 이름으로 알림`. Main route 6 stops away, extra route 6512 at 1 stop; threshold 2. Expect `notify`, and `message` includes `6512번`.
  - `decideAny: 둘 다 맞으면 본 노선`. The message includes the main route's name.
  - `decideAny: 아무것도 안 맞으면 diff는 가장 가까운 값`. Expect the `diff` from the nearest route.
  - `decideAny: skipPlate는 어느 노선이든 그 번호판만 뺀다`. The missed plate is on the main route and the extra route has a bus 1 stop away, so expect a notify for the extra route.
  - `planStation: alsoRoutes 없는 옛 알림은 그대로`. The existing `planStation` case gives the same result with `alsoRoutes: null`.
  - `needsConfirm: 추가 노선이 TAGO에서 울릴 조건이면 true`.
- [ ] **Step 2: Run the tests and watch them fail.** `node --test tests/alert-logic.test.ts` should FAIL with "decideAny is not a function".
- [ ] **Step 3: Implement.**
  - `decideAny` calls `decide({ ...a, routeId, routeName }, arrivals.find(r => r.routeId === routeId))` for each `routesOf(a)`.
  - It returns the first notify. Otherwise it returns `{ notify: false, diff }` with the smallest non-null diff.
  - `planStation` and `needsConfirm` use `decideAny` in place of the single `find`.
  - `needsConfirm`'s `last` branch keeps the main route only.
- [ ] **Step 4: Run the tests and watch them pass.** `npm test` should be all green.
- [ ] **Step 5: Commit.** Message: `알림 판단: 루틴 추가 노선 중 먼저 맞는 버스로 알림`

### Task 3: Worker fetches the extra routes too

**Files:**
- Modify: `worker/src/index.ts` (select ~60-79, `seoulRoutes`/`fromRoutes` ~98-111, `ggRoutes`/`citiesOf` ~115-127)

**Interfaces:**
- Consumes: `routesOf` and `AlertRow.alsoRoutes` from Task 2.

- [ ] **Step 1: Map the new column.** Add `a.also_routes` to the select, and in the row mapping set `alsoRoutes: r.also_routes ?? null`. Before reading it, normalize staOrder with `Number`.
- [ ] **Step 2: Seoul.**
  - `seoulRoutes` collects every `routesOf(i.row).map(r => r.routeId)`.
  - `fromRoutes` builds `(routeId, staOrder)` pairs from `routesOf`, filling in `i.staOrder` when staOrder is null, and dedupes by routeId.
  - Each pair calls `routeItemsAt(routeData.get(id) ?? [], i.stationId, staOrder || null)`. Keep the `parts.every(p => p.length)` rule.
- [ ] **Step 3: Gyeonggi.** `ggRoutes`, and the `ids` inside `citiesOf`, come from `rowsOf(k).flatMap(r => routesOf(r).map(x => x.routeId))`.
- [ ] **Step 4: Check that it builds.** Run `cd worker && npx tsc --noEmit` (or the worker's typecheck script), then `npm test`. Both should be green.
- [ ] **Step 5: Commit.** Message: `Worker: 루틴 추가 노선 도착도 가져옴(서울 노선 전체·경기 TAGO 도시)`

### Task 4: APIs, types and display (card, 알림 요약, home)

**Files:**
- Modify:
  - `app/api/routines/route.ts`
  - `app/api/routines/sets/route.ts`
  - `app/api/alerts/route.ts:16`
  - `lib/routine.ts` (`Routine` type)
  - `lib/routine-set.ts` (`SetLeg`)
  - `lib/alerts-summary.ts:31` (`legWhat`), `legPlace`
  - `components/alerts/RoutineCard.tsx:15`
  - `lib/my-bus.ts` (`pickMyBus`)
  - the `AlertItem` type (`lib/alerts-client.ts:11`)
- Test: `tests/alerts-summary.test.ts`, `tests/my-bus.test.ts`

**Interfaces:**
- Produces: `alsoRoutes: AlsoRoute[]` on these API responses (empty array when there are none):
  - `/api/routines`: each routine
  - `/api/routines/sets`: each bus leg
  - `/api/alerts`: each item, as `also_routes`, following the snake_case of `AlertItem`
- Produces: `export const busNames = (main: string, also?: { routeName: string }[] | null) => string`. It returns `143번` or `143번 외 2`. Lives in `lib/alerts-summary.ts`.

- [ ] **Step 1: Write the failing tests:**
  - `legWhat: 추가 노선 있으면 "버스 143번 외 2"`.
  - `pickMyBus: 알림 추가 노선이 더 빨리 오면 그 버스`. Alert main route 143 arrives in 8 min, extra route 6512 in 3 min, so expect `routeId 6512` and `reason 'alert'`.
- [ ] **Step 2: Run the tests and watch them fail.** `node --test tests/alerts-summary.test.ts tests/my-bus.test.ts` should FAIL.
- [ ] **Step 3: Implement.**
  - The APIs select `also_routes` and return `?? []`.
  - `legWhat` and `RoutineCard` use `busNames`.
  - `pickMyBus` treats an alert as matching an arrival when the arrival's route is the alert's `route_id` or one of its `also_routes`.
- [ ] **Step 4: Run the tests and watch them pass.** `npm test` and `npx tsc --noEmit` should be green.
- [ ] **Step 5: Commit.** Message: `루틴 여러 버스: API·카드("외 N")·홈 내 버스에 추가 노선`

### Task 5: Builder multi-select

**Files:**
- Modify: `components/RoutineBuilder.tsx`. Touch these places:
  - `Draft` type, line 29
  - `draftOf`, around line 62
  - `same`, line 304
  - step 2 chips, lines 426-430
  - the save body, `body()` at line 51
  - the summary text from `which()`
- Test: browser check with the scratchpad harness (`harness.js`)

**Interfaces:**
- Consumes: `AlsoRoute`; `alsoRoutes` from `/api/routines/sets` (Task 4).
- Produces: `Draft.also: AlsoRoute[]`. It defaults to `[]` and resets to `[]` whenever `place` or `what` changes.

- [ ] **Step 1: Step 2 chips.**
  - The first tap picks the main route, as today, with `what` set.
  - Tapping another bus chip toggles it in `d.also`, using `a.staOrder` from the arrival.
  - Tapping the main route again does nothing.
  - Under 4 routes total, other chips stay enabled. At 4, chips that are not picked get `disabled`.
  - For subway the chips stay single-select.
  - Chosen chips show `aria-pressed="true"`. Add the hint `<small>같은 곳에서 타는 버스를 더 고를 수 있어요 (4개까지)</small>`.
- [ ] **Step 2: Save and load.**
  - The bus leg's `alert` body includes `alsoRoutes: d.also`.
  - `draftOf` restores `also` from `l.alsoRoutes`.
  - The step 4 summary and the hero text use `busNames`.
- [ ] **Step 3: Browser check.**
  - Start the dev server preview.
  - Run the harness flow, then select a second chip on step 2 and save.
  - Expect `window.__posts` to have one set POST whose bus leg has `alsoRoutes.length === 1`.
  - Run it again with 4 chips and check that a 5th chip is disabled.
- [ ] **Step 4: Check types and tests.** `npx tsc --noEmit` and `npm test` should be green.
- [ ] **Step 5: Commit.** Message: `루틴 만들기: 같은 정류장 버스 여러 개 고르기(4개까지)`

### Task 6: 탔어요 on an extra route

**Files:**
- Modify: `lib/routine-transfer.ts:128-142` (`RideRoutine`, `rideDests`), `components/BusRideSheet.tsx:47,63`
- Test: `tests/routine-transfer.test.ts`

**Interfaces:**
- Consumes: `Routine.alsoRoutes` (Task 4).
- Produces: `rideDests` matches a bus ride when `ride.routeId` is the routine's `routeId` or one of its `alsoRoutes`. For an extra route, every dest it returns has `seq: null`, because the stored seq belongs to the main route.

- [ ] **Step 1: Write the failing tests:**
  - `rideDests: 추가 노선으로 타면 같은 하차 이름, seq null`.
  - `rideDests: 본 노선은 seq 그대로`. This one is a regression check.
- [ ] **Step 2: Run the tests and watch them fail.** `node --test tests/routine-transfer.test.ts` should FAIL.
- [ ] **Step 3: Implement.**
  - Add `alsoRoutes?: { routeId: number }[] | null` to `RideRoutine`.
  - In `BusRideSheet`, keep both the seq list and the name list from `rideDests`.
  - Preselect `nearestAhead(ahead.map(s => s.seq), seqs)`. If that finds nothing, fall back to the first `ahead` stop whose name is in `names`.
  - If neither finds a stop, preselect nothing (Review Focus 4).
- [ ] **Step 4: Run the tests and watch them pass.** `npm test` and `npx tsc --noEmit` should be green.
- [ ] **Step 5: Commit.** Message: `탔어요: 루틴 추가 노선으로 타도 내릴 곳 미리 고름(이름으로)`

### Task 7: Reverse fill for each route

**Files:**
- Modify: `lib/routine-reverse.ts` (next to `reverseGoBus`), `components/RoutineBuilder.tsx` (`useReverse`)
- Test: `tests/routine-reverse.test.ts`

**Interfaces:**
- Consumes: the existing `reverseGoBus`, `reverseBusRide` and `findMySeq`; `Draft.also` (Task 5).
- Produces: `export function reverseAlso(stops: RouteStop[], from: { id: string; seq: number }, offName: string, board: { id: string }): Turned | null`.
  - It finds the get-off stop by name after `from.seq` and reverses that ride.
  - It returns the result only when the reversed boarding stop's `id` equals `board.id`, the main route's reversed boarding stop. Otherwise it returns null.

- [ ] **Step 1: Write the failing tests:**
  - `reverseAlso: 돌아오는 길도 같은 정류장에서 타면 남김`.
  - `reverseAlso: 돌아오는 정류장이 다르면 null`.
  - `reverseAlso: 하차 이름이 노선에 없으면 null`.
- [ ] **Step 2: Run the tests and watch them fail.** `node --test tests/routine-reverse.test.ts` should FAIL.
- [ ] **Step 3: Implement.**
  - In `useReverse`, fetch each extra route's stops (`/api/routes/${id}/stops`, as at line 219).
  - Call `reverseAlso` on each and put the non-null results into the back draft's `also`.
  - Add `외 N` to the reverse card text through `busNames`.
- [ ] **Step 4: Run the tests and watch them pass.** `npm test` and `npx tsc --noEmit` should be green. Do a harness check that the reverse card shows `외 1` when the go leg has one extra route.
- [ ] **Step 5: Commit.** Message: `반대로 채우기: 추가 노선도 돌아오는 정류장이 같으면 함께 채움`

### Task 8: Docs

**Files:**
- Modify: `docs/PROJECT_SUMMARY.md`. Add 038 to the DB list, add a multi-bus line to the routine section and add an 11-24 changelog line.

- [ ] **Step 1:** Write it. Include the deploy order: DB 038, then the main push, then `wrangler deploy`.
- [ ] **Step 2: Commit.** Message: `문서: 루틴 여러 버스(DB 038)`

## 배포 순서 (승인 뒤)

1. 운영 DB에 038 적용. 칸만 추가하는 것이라 옛 코드에 영향이 없다.
2. main에 푸시해 Vercel에 배포한다.
3. `cd worker && npx wrangler deploy`. 배포 전에는 Worker가 추가 노선을 모르고 본 노선으로만 판단한다. 지금과 같으니 문제없다.
