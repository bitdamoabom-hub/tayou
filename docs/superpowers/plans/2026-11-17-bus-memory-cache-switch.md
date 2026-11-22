# 버스 CDN 스위치 (테스트 배포 동안 서버 메모리 캐시) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 정식 출시 전에는 버스 실시간 데이터도 지하철처럼 CDN 없이 서버 메모리로만 처리합니다. 지금의 CDN 방식은 지우지 않고 스위치 하나(`BUS_CDN`)로 출시 때 다시 켭니다.

**Architecture:** 지금 버스 응답은 `Cache-Control: s-maxage`로 Vercel CDN에 보관됩니다(2026-11-17 배포). 스위치가 꺼져 있으면(기본) 실시간 응답에서 `s-maxage`를 빼고, 공공 API 호출마다 서버 메모리(인스턴스별) 캐시를 둡니다. 2026-11-17 이전의 버스 화면과 지금 지하철(`app/api/subway/arrivals/route.ts`, 10초 메모리)과 같은 방식입니다. 스위치를 켜면 지금 코드 그대로 동작합니다.

**Tech Stack:** Next.js 16 route handlers, Vercel, node:test.

**Spec:** 별도 설계 문서 없음. 사용자 요청(2026-11-17): "아직 정식 출시가 아니니까 CDN 사용 안 하고 서버에서 오는 요청만 처리, 지하철처럼. 구현한 기능은 출시 때 쓸 수 있게." 아래 "결정"이 설계를 대신합니다.

## 결정

| 데이터 | 스위치 꺼짐 (지금부터 테스트 배포) | 스위치 켜짐 (출시) |
|---|---|---|
| 정류장 도착정보 `/api/stations/{region}/{id}/arrivals` | CDN 없음. TAGO(도시·정류장별), 서울 노선 사본, 서울 정류장 API를 각각 메모리 20초 | `s-maxage=20` (지금 그대로) |
| 노선 도착정보 `/api/routes/{id}/arrivals` (서울 노선 사본) | CDN 없음. 노선별 메모리 20초. 같은 서버 안의 정류장 화면은 HTTP 대신 이 메모리를 직접 읽음 | `s-maxage=20`, 정류장 화면은 HTTP로 CDN 사본을 읽음 (지금 그대로) |
| 지도 위치 `positions` | CDN 없음. 노선별 메모리 10초 | `s-maxage=10, stale-while-revalidate=10` (지금 그대로) |
| 좌석 `seats` | CDN 없음. 노선별 메모리 60초 | `s-maxage=60` |
| 실패 429/502 | CDN 없음 (메모리 캐시는 실패를 저장하지 않음) | `s-maxage=60` / `10` |
| 노선 정류장 목록·노선 모양 `stops`, `line` | **하루 CDN 유지** (실시간 아님, 지하철 역 목록도 CDN 씀) | 같음 |

- 스위치: Vercel 환경 변수 `BUS_CDN`. 없거나 `1`이 아니면 꺼짐. 서버에서 요청마다 읽으므로 화면 코드에는 영향 없음(Vercel은 환경 변수를 바꾸면 재배포 필요).
- 공공 API 할당량(`lib/quota.ts` 메모리 카운터, 5초 동기화)은 그대로. CDN과 무관합니다.
- 알림 Worker(`worker/`)는 바꾸지 않습니다. 계속 `/api/routes/{id}/arrivals`를 HTTP로 읽고, 꺼짐 상태에선 그 요청을 받은 서버의 메모리 20초 사본을 받습니다.
- 정류장 결과 전체를 따로 메모리에 두지 않습니다. 공공 API 호출 단위로만 저장해서, 서울 정류장에서 "노선 사본 20초 + 정류장 20초"처럼 지연이 겹치지 않게 합니다.

**늦을 수 있는 최대 시간 (공공 API 자체 지연 별도):**

| 화면 | 지금 (CDN) | 스위치 꺼짐 |
|---|---|---|
| 정류장 도착 (경기) | 20초 + 화면 30초 = 50초 | 20초 + 30초 = 50초 (같음) |
| 정류장 도착 (서울) | 노선 사본 20초 + 정류장 20초 + 30초 = 70초 | 20초 + 30초 = 50초 (줄어듦) |
| 지도 위치 | 10초 + 이전 값 10초 + 15초 = 35초 | 10초 + 15초 = 25초 (줄어듦) |
| 알림 Worker (서울 노선) | 20초 | 20초 (같음) |

**비용·호출량 (테스트 규모에선 무시할 수준):** Vercel 서버가 여러 대 뜨면 서버마다 따로 공공 API를 부릅니다. 하루 50만 회짜리 API(TAGO, 서울 노선 전체)는 여유가 크고, 하루 1만 회짜리(GBIS 좌석 등)는 지금도 "가까울 때만 + 60초"라 영향이 작습니다. 사용자 요청마다 Vercel 함수가 실행됩니다(CDN이 대신 답하지 않음).

## Global Constraints

- 운영 배포(main 푸시, `wrangler deploy`)는 사용자 승인 후에만. 이 작업은 `worker/`를 바꾸지 않으므로 main 푸시만 필요.
- 도착 정보 최신성: 위 표보다 늦어지는 변경 금지.
- 스위치 기본값은 꺼짐. 켜짐일 때 응답 헤더는 지금 코드와 글자 하나까지 같아야 함.
- 새 의존성 없음.

## Review Focus

1. `BUS_CDN`이 없을 때 실시간 응답(arrivals, positions, seats, 429, 502)에 `s-maxage`가 하나도 없어야 함. 하나라도 남으면 테스트 배포에서 CDN이 계속 씀.
2. 서울 정류장: 꺼짐일 때 자기 서버로 HTTP 요청(`routeCopy`)을 하지 않고 메모리 사본을 직접 읽는지. HTTP로 가면 함수가 두 번 실행되고 다른 서버의 사본을 받음.
3. 메모리 캐시가 실패(null, 예외)를 저장하지 않는지. 저장하면 20초 동안 "불러오지 못했어요"가 고정됨.
4. 할당량 한도에 걸렸을 때(429) 캐시 없이도 공공 API를 더 부르지 않는지(`screenQuota.spend`가 거절).
5. 지도 위치(서울): `positions`가 노선 사본 메모리에서 `buses`를 읽어 공공 API 호출이 늘지 않는지.

---

### Task 1: 메모리 캐시와 스위치 헬퍼

**Files:**
- Create: `lib/memo.ts`, `lib/bus-cache.ts`
- Modify: `app/api/stations/[region]/[id]/arrivals/route.ts` (안에 있는 `memo`를 `lib/memo.ts`로 옮김)
- Test: `tests/memo.test.ts`, `tests/bus-cache.test.ts`

**Interfaces:**
- Produces:
  - `memo<K, T>(ms: number, fn: (key: K) => Promise<T>, keep: (v: T) => boolean = v => v != null): (key: K) => Promise<T>`: 지금 정류장 route의 `memo`와 동작 같음(같은 키는 ms 안에 promise 공유, 예외와 `keep`이 false인 값은 지움, 5,000개 넘으면 비움). 키 타입은 `number`에서 제네릭으로(문자열 키 `"31:228000677"` 필요), `keep`은 할당량 거절(`'limited'`)도 저장하지 않으려고 추가.
  - `busCdn(): boolean`: `process.env.BUS_CDN === '1'`.
  - `type BusKind = 'stop' | 'arrivals' | 'positions' | 'seats' | 'stops' | 'line' | 'quota' | 'failed'`
  - `busHeaders(kind: BusKind, cdn: boolean): Record<string, string>`: 켜짐이면 지금 값(stop/arrivals `public, s-maxage=20`, positions `public, s-maxage=10, stale-while-revalidate=10`, seats `public, s-maxage=60`, stops/line `public, max-age=3600, s-maxage=86400`, quota `public, s-maxage=60`, failed `public, s-maxage=10`). 꺼짐이면 stops/line만 같은 값, 나머지는 `{}`.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `tests/memo.test.ts`: `same key within ms shares one call` (fn 호출 1번), `after ms calls again`(가짜 시계 대신 ms=0), `null result is not kept` (두 번째 호출에서 fn 다시 실행), `rejection is not kept`.
  - `tests/bus-cache.test.ts`: `off: live kinds have no cache header` — `['stop','arrivals','positions','seats','quota','failed']` 각각 `busHeaders(k, false)`가 `{}`; `off: stops and line keep the day cache` — `'public, max-age=3600, s-maxage=86400'`; `on: same headers as the 2026-11-17 deploy` — 위 값 전부 그대로; `busCdn reads BUS_CDN` — env를 `'1'`/없음/`'0'`로 바꿔 true/false/false.
- [ ] **Step 2: 실행해서 실패 확인** — `node --test tests/memo.test.ts tests/bus-cache.test.ts` → 모듈 없음으로 FAIL.
- [ ] **Step 3: `lib/memo.ts`, `lib/bus-cache.ts` 구현.** 정류장 route는 `import { memo } from '@/lib/memo.ts'`로 바꾸고 안의 정의는 지움.
- [ ] **Step 4: 실행해서 통과 확인** — 같은 명령 PASS, 그리고 `npm test` 전체 PASS.
- [ ] **Step 5: 커밋** — `bus: memo and BUS_CDN header helpers (CDN off by default)`

### Task 2: 노선 route — 꺼짐이면 메모리, 켜짐이면 지금 그대로

**Files:**
- Create: `lib/bus-live.ts`
- Modify: `app/api/routes/[routeId]/[kind]/route.ts`
- Test: `tests/bus-live.test.ts`

**Interfaces:**
- Consumes: `memo`, `busCdn`, `busHeaders` (Task 1).
- Produces (`lib/bus-live.ts`, 같은 서버 인스턴스 안에서 두 route가 공유):
  - `type RouteCopy = { data: Arrival[]; buses: BusPos[] } | 'limited' | null` ('limited' = 할당량 거절, null = 공공 API 실패)
  - `makeRouteCopy(fetchCopy: (routeId: string) => Promise<{ data: Arrival[]; buses: BusPos[] } | null>, spend: () => Promise<boolean>): (routeId: string) => Promise<RouteCopy>` = `memo(20_000, …, v => typeof v === 'object' && v != null)`: spend가 거절하면 `'limited'`, 아니면 fetchCopy 결과.
  - `seoulRouteCopy` = `makeRouteCopy(id => fetchSeoulRouteArrivals(id, DATA_GO_KR_SERVICE_KEY), () => screenQuota.spend('seoul_route_arrival', 'screen'))`

- [ ] **Step 1: 실패하는 테스트** — `tests/bus-live.test.ts` (`makeRouteCopy`에 가짜 fetchCopy·spend 주입): `two reads within 20 s call upstream once`, `quota refused → limited and not cached` (다음 호출에서 spend 다시 물음), `upstream null → not cached`.
- [ ] **Step 2: 실패 확인** — `node --test tests/bus-live.test.ts` FAIL.
- [ ] **Step 3: 구현**
  - `lib/bus-live.ts`: `makeRouteCopy` + 운영용 `seoulRouteCopy`(screenQuota, `DATA_GO_KR_SERVICE_KEY`).
  - 노선 route:
    - 헤더는 `busHeaders(kind, busCdn())`로(429 → `'quota'`, 502 → `'failed'`). 파일 위 `DAY/LIVE/CACHE/QUOTA/FAILED` 상수는 `busHeaders`로 대체. `kind in CACHE` 검사는 허용 목록 `['stops','line','positions','arrivals','seats']`로.
    - `arrivals`: 꺼짐이면 `seoulRouteCopy(routeId)`, 켜짐이면 지금 코드.
    - `positions` 서울: 꺼짐이면 `seoulRouteCopy(routeId)`의 `buses`(HTTP 안 함), 켜짐이면 지금처럼 `routeArrivalsUrl` HTTP. 경기 TAGO 위치와 `seats`는 꺼짐일 때 `memo(10_000)` / `memo(60_000)`로 감쌈(키 routeId).
- [ ] **Step 4: 통과 확인** — `npm test` 전체 PASS, `npx tsc --noEmit -p .` 통과.
- [ ] **Step 5: 커밋** — `bus: route data from server memory unless BUS_CDN=1`

### Task 3: 정류장 route — 공공 API 호출 단위 메모리

**Files:**
- Modify: `app/api/stations/[region]/[id]/arrivals/route.ts`
- Test: 기존 `tests/stop-arrivals.test.ts`는 그대로 통과해야 함(deps 주입 구조 변경 없음)

**Interfaces:**
- Consumes: `memo`, `busCdn`, `busHeaders`, `seoulRouteCopy` (Task 1, 2).

- [ ] **Step 1: 구현** (route 파일은 deps 연결만 바꾸는 얇은 층이라, 로직 테스트는 Task 1·2와 `stop-arrivals` 테스트가 맡음)
  - 꺼짐일 때 deps:
    - `tago(city)`: `memo(20_000)` 키 `"${city}:${id}"`, 안에서 `spend('tago_arrival')` 후 `fetchTagoArrivals`.
    - `route(routeId)`: `seoulRouteCopy(String(routeId))`: 객체면 `data`, `'limited'`면 `limited = true` 후 null, null이면 null.
    - `station()`: `memo(20_000)` 키 `mobile_no`, 안에서 `spend('seoul_arrival')`.
    - `gbis`, `routesAt`: 지금 memo 그대로.
  - 켜짐일 때 deps: 지금 코드 그대로(`routeCopy`로 자기 CDN 사본 HTTP).
  - 헤더: `busHeaders('stop' | 'quota' | 'failed', busCdn())`. 파일 위 `FRESH/QUOTA/FAILED` 상수와 주석을 스위치 설명으로 바꿈.
  - `tago`·`station` memo 안에서 할당량 거절은 `'limited'`로 돌려 저장하지 않음(`keep`), 밖에서 `limited = true` 후 null.
- [ ] **Step 2: 확인** — `npm test` 전체 PASS, `npx tsc --noEmit -p .`, `npx next build` 성공.
- [ ] **Step 3: 커밋** — `bus: stop arrivals cache each upstream call in memory unless BUS_CDN=1`

### Task 4: 로컬 운영 서버 확인 + 문서

**Files:**
- Modify: `docs/PROJECT_SUMMARY.md` 8장(출시 때 할 일) (출시 때 할 일에 `BUS_CDN=1`), `docs/superpowers/specs/2026-11-17-bus-quota-design.md`의 CDN 문장 옆에 "테스트 배포 동안 꺼짐" 한 줄

- [ ] **Step 1: 꺼짐 확인** — `.claude/launch.json`의 `tayou-prod`(BUS_CDN 없음)로 띄우고:
  - 영통입구 `gg/228000677`, 교대역 `seoul/121000929`, 부천시청역 `gg/210000406` 도착: 200, 응답 헤더에 `s-maxage` 없음, 노선 수가 운영(2026-11-17: 12 / 27 / 14)과 비슷.
  - 같은 정류장을 20초 안에 두 번: `api_usage`가 아니라 서버 로그·응답 시간으로 두 번째가 빠른지(메모리).
  - 노선 `100100509` arrivals/positions, `200000069` positions, `210000007` stops: 200, positions에 `s-maxage` 없음, stops엔 하루 캐시 헤더 있음.
- [ ] **Step 2: 켜짐 확인** — `BUS_CDN=1`로 같은 서버를 띄워 위 요청의 헤더가 2026-11-17 배포와 같은지.
- [ ] **Step 3: 문서 수정 후 커밋** — `docs: BUS_CDN off during test deploys, on at launch`
- [ ] **Step 4: 배포는 사용자 승인 후** main 푸시만(Worker 변경 없음). 배포 뒤 운영에서 `x-vercel-cache` 헤더가 실시간 응답에 `MISS`/없음으로 나오는지 확인.
