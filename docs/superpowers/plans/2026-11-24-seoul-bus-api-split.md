# 서울 버스 API 나눠 쓰기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 서울 버스 정류장 화면·노선 위치·알림이 각자 다른 서울 상세기능(각 하루 1만)을 쓰게 해 한도를 나눈다.

**Architecture:** 정류장 화면은 `getStationByUid` 먼저(노선 사본은 대체), 노선 화면 위치는 `getBusPosByRtid` 먼저(노선 사본은 대체),
Worker는 서울 정류장마다 'route'(같은 노선 3곳 이상, 노선 사본 1회) / 'pair'(노선 1개, `getArrInfoByRoute`) / 'station'(`getStationByUid`)을 고른다.
한도는 `lib/quota.ts` `LIMITS`에 새 카운터 `seoul_route_stop`과 실제 1만 기준 숫자, 화면 몫 출퇴근 몰아 쓰기(`paced`).

**Tech Stack:** Next.js route handlers, Cloudflare Worker, node --test

**Spec:** docs/superpowers/specs/2026-11-24-seoul-bus-api-split-design.md

## Global Constraints

- 갱신 간격(캐시 20초, 위치 10초)은 바꾸지 않는다.
- 한도: `seoul_arrival` 화면 9,000 paced / Worker 9,800, `seoul_location` 화면 9,500 paced, `seoul_route_arrival` 화면 9,500 paced(Worker 몫 없음), `seoul_route_stop` 화면 0 / Worker 9,800.
- 같은 노선 기준: `BUSY_ROUTE_STOPS = 3`.
- `sta_order`가 0 또는 없으면 'pair'를 쓰지 않는다.

## Review Focus

- 'pair' 호출이 실패하거나 한도 거절이면 같은 회차에 'station'으로 넘어가야 함(알림이 한 회차 빠지지 않게).
- 'station'이 한도 거절이면 노선 사본으로 넘어가야 함(지금은 그 회차를 건너뜀).
- `getStationByUid`가 `[]`(결과 없음, 밤 등)를 주면 노선 사본으로 넘어가지 말고 빈 결과 그대로.
- Worker의 subrequest 계산(`used`)에 새 호출이 모두 들어가야 함.
- 노선 화면에서 서울 위치 한도가 끝나면 노선 사본 위치로 넘어가야 함.

---

### Task 1: 한도 숫자

**Files:** Modify `lib/quota.ts` (LIMITS), Test `tests/quota.test.ts`

- [ ] 테스트 `LIMITS: 서울 버스는 실제 하루 1만 기준, 화면 몫은 출퇴근에 몰아 씀`: `seoul_route_arrival` = {screen 9500, paced true, worker 없음}, `seoul_arrival` = {screen 9000, worker 9800, paced true}, `seoul_location` = {screen 9500, paced true}, `seoul_route_stop` = {screen 0, worker 9800}.
- [ ] 실패 확인 → LIMITS 고침(주석: 2026-11-24 활용신청 화면 확인, 상세기능마다 1만) → 통과 → 커밋.

### Task 2: 서울 정류장·노선 호출과 Worker 계획

**Files:** Modify `lib/seoul.ts`, Test `tests/seoul.test.ts`

**Interfaces — Produces:**
- `fetchSeoulRouteStopArrivals(stId: string, busRouteId: number, ord: number, serviceKey: string): Promise<Arrival[] | null>` — `arrive/getArrInfoByRoute?stId&busRouteId&ord`, `parseSeoulArrivals`로.
- `BUSY_ROUTE_STOPS = 3`
- `type SeoulPick = 'route' | 'pair' | 'station'`
- `planSeoulStops(stops: Map<string, { routeId: number; ord: number }[]>): { pick: Map<string, SeoulPick>; busy: number[] }` — 노선마다 정류장 수를 세어 3곳 이상이면 busy. 정류장의 노선이 모두 busy → 'route', 노선 1개이고 ord > 0 → 'pair', 그 밖 'station'.

- [ ] 테스트 `planSeoulStops`: (a) 노선 A를 정류장 3곳이 보면 셋 다 'route', busy=[A]; (b) 노선 1개·ord 12 → 'pair'; (c) 노선 1개·ord 0 → 'station'; (d) 노선 2개(하나만 busy) → 'station'.
- [ ] 실패 확인 → 구현 → 통과 → 커밋.

### Task 3: 정류장 화면은 정류장 호출 먼저

**Files:** Modify `lib/stop-arrivals.ts` (`seoulStop`), Test `tests/stop-arrivals.test.ts`

- [ ] 기존 두 테스트를 바꿈: `seoulStop uses getStationByUid first and asks no route copy` (station 결과 그대로, `asked` 비어 있음), `seoulStop falls back to route copies when the stop call fails` (station null → 지금의 합치기 결과). 새 테스트: station `[]` → `[]`, 노선 사본 안 부름.
- [ ] 실패 확인 → `seoulStop` 순서 바꿈 → 통과 → 커밋.

### Task 4: 노선 화면 서울 위치는 버스위치 먼저

**Files:** Modify `app/api/routes/[routeId]/[kind]/route.ts` (positions)

- [ ] 서울이면 `upstream('seoul_location', fetchBusPositions)` 먼저, 비면 `seoulBuses()`; 마지막 대체에서 서울은 다시 부르지 않음. 주석 갱신.
- [ ] `npx tsc --noEmit` 통과 → 커밋. (단위 테스트 없음: 순서만 바뀌는 연결부. 실제 화면은 Task 6에서 확인)

### Task 5: Worker 서울 알림

**Files:** Modify `worker/src/index.ts` (round의 서울 부분)

**Interfaces — Consumes:** Task 2의 `planSeoulStops`, `fetchSeoulRouteStopArrivals`, `BUSY_ROUTE_STOPS`; 기존 `stationFromRoutes`, `fetchRouteArrivals`, `fetchStationArrivals`, `countCall`.

- [ ] 서울 정류장마다 `{routeId, ord}`(본 노선 ord = 알림 `staOrder`, 추가 노선은 자기 `staOrder`)로 `planSeoulStops`.
- [ ] busy 노선만 노선 사본 → 'route' 정류장은 `stationFromRoutes`, null이면 'station'으로.
- [ ] 'pair' 정류장: `countCall(sql, 'seoul_route_stop', n)`로 한 번에 예약, 넘친 만큼과 실패한 것은 'station'으로.
- [ ] 'station' 정류장: 지금의 direct 경로(`seoul_arrival` 예약). 한도 거절된 서울 정류장은 그 노선들의 사본을 받아 `stationFromRoutes`로, 그것도 없으면 이번 회차 건너뜀.
- [ ] `used`에 모든 호출 포함. src 로그는 'route' | 'pair' | 'stop'.
- [ ] Worker 타입 검사(`npx tsc --noEmit --allowImportingTsExtensions --module esnext --target es2022 --moduleResolution bundler --skipLibCheck --strict worker/src/index.ts`, subway.ts groupBy 오류만 남음)와 `npx wrangler deploy --dry-run` 통과 → 커밋.

### Task 6: 문서와 확인

**Files:** Modify `docs/PROJECT_SUMMARY.md` (4장 표의 "타유 사용" 칸, 3장 새 항목)

- [ ] 4장 표: `getStationByUidItem` = 서울 정류장 화면(먼저)·알림, `getBusPosByRtidList` = 서울 노선 위치(먼저), `getArrInfoByRouteList` = 서울 알림(노선 1개), `getArrInfoByRouteAllList` = 대체·같은 노선 3곳 이상 알림·경기 정류장의 서울 노선. "주의" 줄은 고친 한도로.
- [ ] 3장 새 항목(3-43 서울 버스 API 나눠 쓰기): 배치, 측정 근거 한 줄, 설계 링크.
- [ ] `npm test`, `npx tsc --noEmit` 통과. dev 서버에서 서울 정류장 화면·서울 노선 화면이 뜨는지 확인 → 커밋.
