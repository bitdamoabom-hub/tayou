# 길찾기 2단계: 갈아타기 (버스↔버스, 버스↔지하철, 지하철↔지하철) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

상태: **계획** (11-27). 사용자 요청: "갈아타기 어떻게 구현할껀지 계획세워봐". 1단계(바로 가는 노선, `lib/direct-route.ts`·`/api/route/direct`·`components/RoutePlanner.tsx`)는 만들었고 아직 커밋 전이다.

**Goal:** 출발지(내 위치)에서 목적지까지 1~2번 갈아타서 가는 방법을, 외부 길찾기 API 없이 서버 메모리에서 계산해 1단계 결과 옆에 보여 준다.

**Architecture:** 한 달에 한 번 DB의 버스 노선·정류장으로 그래프 파일(`lib/transit-graph.json`)을 만들어 코드와 같이 배포한다. 요청이 오면 그 파일과 이미 있는 지하철 그래프(`lib/subway-graph.json`)로 메모리에서 노선망을 만들고, 배차 간격 기반 RAPTOR(라운드 = 탄 차의 수)로 계산한다. 화면은 1단계처럼 구간마다 탈 곳의 실시간 도착을 붙여 "언제 도착하나"를 다시 계산한다.

**Tech Stack:** Next.js 16 route handler, postgres.js(이름 조회 한 번), `node --test`, 기존 i18n 사전.

**Spec:** [docs/superpowers/specs/2026-11-23-transfer-routing-design.md](../specs/2026-11-23-transfer-routing-design.md) (방법 A). 이 계획이 spec과 다르게 정한 것은 아래 "결정"에 적었다.

## 조사 결과 (11-27 운영 DB, 임시 스크립트로 잼)

| 항목 | 값 |
|---|---|
| 버스 노선 | 2,976개 (서울 목록에 있는 것 1,356개, `route_tp`는 TAGO 이름 "일반버스"·"직행좌석버스" 또는 서울 코드 "2" 마을·"3" 간선·"4" 지선·"6" 광역) |
| 노선별 정류장 줄 | 195,144줄, 이 중 **좌표 없는 정류장 6,184줄(3%)** |
| 노선에 쓰이는 정류장 | 좌표 있는 것 42,899곳 |
| 그래프 파일 크기 | id·좌표·노선별 정류장 번호·구간 시간: **약 3.0MB, gzip 0.7MB** (이름 빼고) |
| 250m 안 다른 정류장 | 평균 3.8곳, 최대 27곳. 격자로 전체를 훑어도 68ms → 미리 저장하지 않고 요청 때 격자로 찾는다 |
| 지하철 그래프 | 19개 노선, 691개 역(노선별 id), 갈라지는 곳 6곳(1호선 구로, 2호선 성수·신도림 지선, 5호선 강동, 6호선 응암 순환, 경의중앙), 2호선은 순환 |
| 배차 간격 | DB에 없음. 서울은 `getBusRouteList`(이미 부르는 1번 호출)의 `term`, 경기는 TAGO `getRouteInfoIem`(노선마다 1번, 약 1,620번 더) |
| 운행 시간 | DB에 없음. 같은 두 응답의 첫차·막차(서울 `firstBusTm`/`lastBusTm`, TAGO `startvehicletime`/`endvehicletime`) |
| 지하철 환승 걷는 시간 | 데이터 없음(`fast_transfers`는 칸·문만) → 4분 고정 |

## 결정 (spec과 다른 점)

1. **1단계는 그대로 두고 갈아타기만 더한다.** `/api/route/direct`(묶은 버스 카드, 실시간)는 손대지 않는다. 새 `/api/route/transfer`는 1~2번 갈아타는 방법만 돌려준다. RAPTOR의 1라운드(바로 가는 것)는 비교용으로만 쓴다.
2. **갈아탈 가치가 있을 때만 보여 준다.** 갈아타는 횟수가 하나 늘 때마다 그보다 적게 갈아타는 가장 빠른 방법보다 **5분(300초) 이상** 빨라야 남긴다. 바로 가는 게 없으면 1번 환승이 가장 빠른 방법이 된다. 최대 3개.
3. **갈아탄 뒤 구간도 실시간을 쓴다** ([Arrival accuracy first]). spec은 첫 차만 실시간이었지만, 갈아탈 곳의 도착 예측이 내가 닿는 시각까지 있으면 그걸 쓰고, 없으면 배차 간격의 절반으로 어림한다("약"). 1단계와 같은 도착 API(CDN 캐시 공유)라 공공 API 호출은 정류장 수만큼만 는다.
4. **운행 시간 밖 노선은 뺀다.** 1단계는 실시간으로 걸러졌지만 갈아탈 차는 서버가 골라야 해서, 심야(N)·퇴근 전용 노선이 낮에 끼면 안 된다. 버스는 첫차~막차, 지하철은 05:30~24:00로 거른다.
5. **정류장 이름은 파일에 넣지 않는다.** 결과에 나온 정류장 몇 개만 DB에서 이름·지역을 한 번 읽는다(파일 크기 절반 절약). 출발·도착 근처 찾기는 메모리 격자로 해서 DB의 근처 조회는 없다.
6. **걷기 합계 1.2km 제한은 따로 두지 않는다.** 구조상 걷기는 출발 ≤800m + 환승 ≤250m×2 + 도착 ≤800m로 묶이고, 1단계도 같은 출발·도착 반경을 쓴다.
7. **급행(9호선 등)은 이번에 일반으로만 계산한다.** `shortcut:` 주석으로 남긴다.

## Global Constraints

- 사용자에게 하는 모든 말은 한국어. 코드 주석은 지금 파일들처럼 영어.
- main에 push = 운영 배포. push·vercel·wrangler는 사용자 허락 뒤에만. **커밋도 사용자가 시킬 때만** 한다(Task 끝의 "멈춤"은 커밋하지 말고 보고하라는 뜻).
- `next-env.d.ts`는 절대 커밋하지 않는다.
- 도착 정보의 신선도를 비용과 바꾸지 않는다: 도착 API 캐시를 늘리지 않고, 화면은 보는 동안 30초마다 새로 받는다(`pollVisible`).
- 운영 DB 스키마 변경(마이그레이션 적용)과 `import-bus-routes` 실행(TAGO 약 3,800번)은 사용자에게 먼저 묻는다.
- 화면 문구는 `lib/i18n/dict/route.ts`에 ko·en·zh·ja 네 언어를 같이 채운다. 영어 단수는 `_one` 키(`{n}` 유지). `npm run check:i18n -- --strict` 통과.
- 검사: `node --test "tests/**/*.test.ts"`, `npx tsc --noEmit`(`.next` 오류는 무시), `npm run check:i18n -- --strict`.
- 1단계 상수를 다시 쓴다(새로 만들지 않는다): `BUS_RADIUS_M=500`, `SUBWAY_RADIUS_M=800`, `walkSec`, `busMps`, `STATION_SEC=120`(역 입구↔승강장), `ROAD=1.1`, `catchSec`(30초 여유) — 모두 `lib/direct-route.ts`.

## Review Focus

1. **밤 12시 이후·새벽**: 지하철이 끊기고 심야버스만 다닐 때 → 다니는 노선만 쓰고, 없으면 "없어요"가 나와야 한다(낮 노선으로 계산하면 안 됨). 테스트: Task 3 `service window`.
2. **2호선 순환을 한 바퀴 넘어가는 구간**(예: 시청→을지로입구는 짧은 쪽, 성수→신도림은 반대 방향도 가능) → 짧은 방향으로 탄다. 테스트: Task 2 `ring line wraps`.
3. **좌표 없는 정류장이 낀 노선**(6,184줄) → 그 정류장은 건너뛰고, 구간 시간이 0이나 엄청 큰 값이 되면 안 된다. 테스트: Task 1 `missing coordinates`.
4. **아주 가까운 목적지**(300m) → 갈아타는 방법이 아니라 1단계의 걷기 카드만. 테스트: Task 3 `no transfer when walking`.
5. **서울·경기 밖**(인천 버스 등, 노선 없음) → 오류 없이 빈 결과. 테스트: Task 3 `outside coverage`.

---

### Task 1: 배차 간격·운행 시간 가져오기 + 그래프 파일 만들기

**Files:**
- Create: `db/045-bus-route-service.sql`
- Modify: `scripts/import-bus-routes.ts` (서울 목록 `term`·첫차·막차, 경기 `getRouteInfoIem`)
- Modify: `lib/tago.ts` (응답 파싱 함수), `lib/direct-route.ts` (`ROAD` export)
- Create: `lib/transit-graph.ts` (`TransitFile` 타입과 `buildRoute`만; Task 2가 넓힘 — 스크립트를 import하면 빌드가 돌기 때문)
- Create: `scripts/build-transit-graph.ts`, `lib/transit-graph.json`(생성물, 커밋 대상)
- Modify: `package.json` (`"build-transit-graph": "node --env-file=.env scripts/build-transit-graph.ts"`)
- Test: `tests/transit-graph-build.test.ts`

**Interfaces:**
- Produces: `bus_routes.term_min smallint`, `bus_routes.first_tm text`, `bus_routes.last_tm text` (HHMM, null 가능)
- Produces: `parseHhmm(v: unknown): string | null` in `lib/tago.ts` — `"0430"`, `430`, `"20261127043000"`(서울 14자리) → `"0430"`, 그 밖은 null
- Produces: `buildRoute(stops: { id: string; lng: number | null; lat: number | null }[], tp: string | null): { idx: string[]; cum: number[] }` in `lib/transit-graph.ts` — 좌표 없는 정류장을 빼고, `cum[i]` = 첫 정류장부터의 초(`distM` 합 × `ROAD` ÷ `busMps(tp)`, 반올림)
- Produces: `lib/transit-graph.json`과 `export type TransitFile` (Task 2가 읽음):
  ```ts
  type TransitFile = {
    built: string;                         // YYYY-MM-DD
    stops: [id: string, lng5: number, lat5: number, rg: 1 | 2 | 3][]; // 좌표 ×1e5 정수, rg: 1 gg, 2 seoul, 3 둘 다
    routes: [routeId: string, no: string, tp: string | null, inSeoul: 0 | 1, termMin: number | null,
             firstTm: string | null, lastTm: string | null, stops: number[], cum: number[]][]; // stops = stops 배열 번호
    subway: Record<string, [lng5: number, lat5: number]>; // subway_stations.name → 좌표
  };
  ```

- [ ] **Step 1: 응답 모양 확인** — 서울 `getBusRouteList` 1번, TAGO `getRouteInfoIem`(cityCode=31010 수원, 노선 1개) 1번을 불러 `term`, `firstBusTm`, `lastBusTm`, `intervaltime`, `startvehicletime`, `endvehicletime`의 실제 값 모양을 적는다. 필드가 없으면 여기서 멈추고 보고한다.
- [ ] **Step 2: 실패하는 테스트**
  ```ts
  test('parseHhmm: TAGO 4 digits, numbers, Seoul 14 digits', () => {
    assert.equal(parseHhmm('0430'), '0430'); assert.equal(parseHhmm(530), '0530');
    assert.equal(parseHhmm('20261127233000'), '2330'); assert.equal(parseHhmm(''), null); assert.equal(parseHhmm('25:00'), null);
  });
  test('buildRoute: missing coordinates are skipped, times keep adding up', () => {
    const r = buildRoute([{ id: 'a', lng: 127, lat: 37.5 }, { id: 'x', lng: null, lat: null }, { id: 'b', lng: 127.01, lat: 37.5 }], '3');
    assert.deepEqual(r.idx, ['a', 'b']);
    assert.equal(r.cum[0], 0);
    assert.ok(Math.abs(r.cum[1] - (885 * 1.1) / busMps('3')) < 5); // 0.01° ≈ 885 m at 37.5°N
  });
  ```
- [ ] **Step 3: 실패 확인** — `node --test tests/transit-graph-build.test.ts` → `parseHhmm`/`buildRoute` 없음으로 FAIL
- [ ] **Step 4: 구현** — `db/045-bus-route-service.sql`: `alter table bus_routes add column if not exists term_min smallint, add column if not exists first_tm text, add column if not exists last_tm text;` (파일 첫 줄 주석: 무엇을 왜). import: `save()`가 세 값을 받아 쓰고, 경기 루프에서 `getRouteInfoIem`을 정류장 호출 옆에서 같이 부른다(`tago()` 그대로, 호출 수는 `tago_route`에 세짐). 서울은 `list`에서 `term`·첫차·막차를 읽어 `in_seoul` 노선 모두에 update(서울 값이 우선). 빌드 스크립트: 정류장(`stations`, id별 `min` 좌표 + `array_agg(region)`), 노선, 노선별 정류장(seq 순), `subway_stations`를 읽어 위 모양으로 쓴다. 헤더 주석에 "import-bus-routes 다음에 실행"을 적고, `import-bus-routes.ts` 헤더에도 한 줄 적는다.
- [ ] **Step 5: 테스트 통과 확인** — 같은 명령 → PASS
- [ ] **Step 6: 운영 반영 (사용자 허락 뒤)** — 마이그레이션 적용 → `npm run import-bus-routes` → `npm run build-transit-graph`. 확인: `select count(*) filter (where term_min is not null), count(*) filter (where first_tm is not null) from bus_routes` 가 각각 2,500 이상, `lib/transit-graph.json` 3MB 안팎.
- [ ] **Step 7: 멈춤** — 바뀐 파일 목록과 위 숫자를 보고한다.

### Task 2: 메모리 노선망 (버스 + 지하철 하나로)

**Files:**
- Modify: `lib/transit-graph.ts` (Task 1의 `TransitFile`·`buildRoute` 옆에 추가)
- Test: `tests/transit-graph.test.ts`

**Interfaces:**
- Consumes: `TransitFile` (Task 1), `Graph`·`Times` (`lib/subway-graph.ts`, `lib/subway-segments.ts`), `g`·`times` 값은 테스트에서 json 직접 import(1단계 테스트처럼)
- Produces:
  ```ts
  export type NetStop = { lng: number; lat: number; bus?: { id: string; rg: 1 | 2 | 3 }; sub?: { statnId: string; name: string; line: string } };
  export type NetRoute = { kind: 'bus' | 'subway'; id: string; name: string; tp: string | null; inSeoul: boolean; color?: string;
    updn?: string; headway: number; // 지하철 id = 노선 id('1002'), 갈래마다 route가 따로 있음 first: number | null; last: number | null; // 초, 운행 시간은 KST 하루의 분
    stops: number[]; cum: number[] };
  export type Net = { stops: NetStop[]; routes: NetRoute[]; at: number[][]; /* stop → routes 번호 */ pos: Map<number, number>[] /* route → stop → 첫 위치 */ };
  export function buildNet(file: TransitFile, g: Graph, times: Times): Net;
  export function subwaySequences(g: Graph, times: Times): { line: string; updn: string; ids: string[]; cum: number[] }[];
  export function nearStops(net: Net, p: LatLng, radiusM: number, kind?: 'bus' | 'subway'): { stop: number; d: number }[];
  export const headwaySec: (r: Pick<NetRoute, 'kind' | 'tp' | 'id'>, termMin: number | null) => number;
  ```

- [ ] **Step 1: 실패하는 테스트** (`withExpress(graphJson, expressJson)`·`segmentsJson`으로 실제 지하철 데이터, 버스는 가짜 `TransitFile` 2~3개 노선)
  - `subwaySequences: branches give one sequence each` — 1호선(1001) 하행에 구로 뒤 인천 방향과 천안 방향 시퀀스가 각각 있고, 2호선 성수지선·신정지선 시퀀스가 있다.
  - `ring line wraps` — 2호선 내선·외선 시퀀스는 한 바퀴 넘게(역 수 > 43) 이어져, 시청 다음에 을지로입구가 나오는 시퀀스가 있고 그 구간 `cum` 차이가 60~300초.
  - `buildNet: subway stops get station coordinates; same-name platforms are separate stops` — `시청`의 1호선·2호선 승강장이 서로 다른 stop이고 좌표는 `file.subway['시청']`.
  - `nearStops` — 가짜 정류장 3곳(100m, 400m, 600m)에서 반경 500 → 2곳, 거리순.
  - `headwaySec` — 버스 `termMin=8` → 480, 없음+"2"(마을) → 600, 없음+"직행좌석버스" → 900, 지하철 1002 → 360, 1067 → 1200, 모르는 노선 → 600.
- [ ] **Step 2: 실패 확인** — `node --test tests/transit-graph.test.ts` → FAIL (모듈 없음)
- [ ] **Step 3: 구현** — 지하철 시퀀스: `g.next`에서 그 방향으로 들어오는 곳이 없는 역마다 출발해 갈라지는 곳에서 갈래별로 따라가고, 들어오는 곳이 모두 있는 순환(2호선, 6호선 응암)은 가장 작은 id에서 출발해 처음 역을 다시 만날 때까지 + 한 바퀴 더 붙인다. 구간 초는 `pathSec`(`lib/subway-eta.ts`)과 같은 규칙: `times.run["a>b"] ?? SUBWAY_PER_STOP_SEC`, 중간역 `times.dwell["id|updn"] ?? DEFAULT_DWELL_SEC`(급행 정차 판단 없이 모든 역 정차, `shortcut:` 주석). 지하철 배차(초): `{ 1001~1009: 360, 1092: 420, 1094: 420, 1032: 900, 1067: 1200, 1081: 1200 }`, 그 밖 600 (`shortcut: 시간대 없는 고정값, 시간표 API로 바꿀 때까지`). 버스 배차: `termMin`×60, 없으면 `busMps`와 같은 종류 판별로 광역·직행·좌석 900, 그 밖 600. 운행 시간: 버스는 `firstTm`/`lastTm`, 지하철은 330(05:30)~1440. 격자는 0.003°(약 300m) 칸, `nearStops`는 주변 9칸을 보고 `distM`으로 거른다. 순환 시퀀스는 한 노선에 같은 역이 두 번 나오므로 `pos`는 첫 위치만 기억하고, 스캔은 위치 번호로 한다.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 멈춤**

### Task 3: RAPTOR 계산과 결과 고르기

**Files:**
- Create: `lib/transit-route.ts`
- Test: `tests/transit-route.test.ts`

**Interfaces:**
- Consumes: `Net`, `NetRoute`, `nearStops` (Task 2); `walkSec`, `walkOnly`, `STATION_SEC`(export 필요), `BUS_RADIUS_M`, `SUBWAY_RADIUS_M`, `catchSec` (`lib/direct-route.ts`)
- Produces:
  ```ts
  export const XFER_RADIUS_M = 250, XFER_SLACK_SEC = 60, MAX_RIDES = 3, WORTH_SEC = 300, MAX_TRIPS = 3;
  export type RawLeg = { route: number; board: number; off: number; boardPos: number; offPos: number; walkAfter: number }; // stop·route 번호, walkAfter 초
  export type Journey = { rides: number; walkIn: number; legs: RawLeg[]; arrive: number }; // arrive: 출발부터 초(기다림 = 배차/2)
  export function raptor(net: Net, from: LatLng, to: LatLng, minuteOfDay: number): Journey[]; // 탄 차 수별 가장 빠른 것: 0 = 걷기만(`walkOnly`가 있을 때, legs 빈 배열), 1~3
  export function pickJourneys(js: Journey[]): Journey[]; // rides ≥ 2이고 arrive + WORTH_SEC ≤ (더 적게 탄 것 중 가장 빠른 arrive)인 것, 최대 MAX_TRIPS
  export function sameLegRoutes(net: Net, leg: RawLeg, minuteOfDay: number): number[]; // 같은 두 정류장을 같은 순서로 지나는 다니는 노선(자기 포함)
  export type TripTiming = { total: number; first: number | null; estimated: boolean };
  export function tripTiming(walkIn: number, legs: { ride: number; headway: number; walkAfter: number }[], secs: (number[] | null)[]): TripTiming;
  ```
  `tripTiming`: t = walkIn; 구간마다 `catchSec(secs[i] ?? [], t + (i ? XFER_SLACK_SEC : 0))`로 탈 차를 고르고, 없으면 t + 배차/2 (estimated = true); t = 탄 시각 + ride + walkAfter. `first` = 첫 구간에서 고른 실시간 초(없으면 null).

- [ ] **Step 1: 실패하는 테스트** (가짜 `Net`을 손으로 만든다: 일직선 정류장 0..9, 100m 간격 아닌 1km 간격)
  - `direct beats a transfer that is not 5 min faster` — 노선 A가 0→9를 바로 가고, B(0→5)+C(5→9)가 2분 빠름 → `pickJourneys` 빈 배열.
  - `one transfer when nothing goes straight` — A 0→5, B 5→9 → rides 2인 여행 1개, legs[0].off = legs[1].board = 5, arrive = 걷기 + 배차/2 + 탐 + 60(여유) + 배차/2 + 탐 + 걷기.
  - `walk transfer within 250 m` — A 0→5, B는 5에서 200m 떨어진 정류장 10에서 출발 → legs[0].walkAfter = `walkSec(200)`.
  - `two transfers, never three` — A→B→C로만 갈 수 있으면 rides 3, D까지 필요하면 결과 없음.
  - `service window` — B의 운행이 23:30~04:00이면 12:00에는 결과 없음, 00:30에는 있음(자정 넘는 창).
  - `no transfer when walking` — 출발·도착이 300m면 `pickJourneys(raptor(...))` 빈 배열 (Review Focus 4).
  - `sameLegRoutes` — 같은 두 정류장을 지나는 노선 2개 + 반대 순서 1개 → 2개.
  - `outside coverage` — 출발 근처(500m/800m)에 정류장이 하나도 없으면(인천 송도 같은 곳) 빈 배열, 오류 없음 (Review Focus 5).
  - `tripTiming` — 실시간 [120, 900], walkIn 300 → 첫 차 900; 두 번째 구간 실시간 없음 → estimated, total에 배차/2 더함; 실시간이 닿는 시각보다 늦게 있으면 그 차.
- [ ] **Step 2: 실패 확인** — `node --test tests/transit-route.test.ts` → FAIL
- [ ] **Step 3: 구현** — 배차 기반 RAPTOR:
  ```
  tau[k][s] = k번 탄 뒤 s에 닿는 가장 이른 초, best[s] = 모든 라운드 최소, target = 도착 정류장 best + 걷기의 최소
  tau[0]: 출발 근처(버스 500m, 지하철 800m + STATION_SEC) 정류장에 walkSec
  k = 1..3:
    바뀐 정류장을 지나는 다니는 노선마다, 그 정류장 중 가장 앞 위치부터 끝까지 훑는다
      et(탈 수 있는 가장 좋은 '탄 시각 − cum') 가 있으면 arr = et + cum[p]; arr < min(best[s], target)이면 기록(부모: 노선, 탄 위치, 내린 위치)
      tau[k-1][s]가 있으면 cand = tau[k-1][s] + (k > 1 ? XFER_SLACK_SEC : 0) + headway/2 − cum[p]; 더 작으면 et, 탄 위치 갱신
    이번 라운드에 새로 기록된 정류장마다 250m 안 정류장으로 걷기(walkSec + 지하철 끝마다 STATION_SEC; 같은 이름 승강장은 거리 0이라 4분) → tau[k], 부모: 걷기
    target 갱신, 라운드 k의 가장 좋은 도착 정류장에서 부모를 거꾸로 따라가 Journey를 만든다
  ```
  같은 정류장에서 걸어서 다시 걷기(걷기 두 번 연속)는 하지 않는다.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 실제 데이터 속도 확인** — 임시 스크립트(저장소 밖)로 `buildNet` 1번 + 강남역→코엑스, 수원역→강남역, 일산(정발산)→잠실, 사당→판교, 구로디지털단지→광화문 `raptor`를 잰다. 기대: `buildNet` < 500ms, 검색 1번 < 150ms. 넘으면 멈추고 보고.
- [ ] **Step 6: 멈춤** — 다섯 경로의 결과(노선 이름, 갈아타는 곳, 분)를 보고한다. 사용자가 카카오맵과 비교할 수 있게.

### Task 4: `/api/route/transfer`

**Files:**
- Create: `app/api/route/transfer/route.ts`
- Test: `tests/transit-trips.test.ts`
- Create: `lib/transit-trips.ts` (Journey → 화면용 Trip, DB 없이 테스트 가능하게)

**Interfaces:**
- Consumes: `buildNet`, `raptor`, `pickJourneys`, `sameLegRoutes` (Task 2·3); `TransferNext` (`lib/routine-transfer.ts`); `headingOf` (`lib/subway-graph.ts`); `LINES` (`lib/subway.ts`)
- Produces:
  ```ts
  export type TripLeg = { board: TransferNext; off: { name: string; lng: number; lat: number }; ride: number; stops: number;
    headway: number; walkAfter: number; color?: string; routes?: { routeId: string; routeName: string }[] };
  export type Trip = { key: string; walkIn: number; legs: TripLeg[] };
  export function toTrips(net: Net, js: Journey[], names: Map<string, { name: string; regions: string[] }>, minuteOfDay: number): Trip[];
  // GET /api/route/transfer?from=lng,lat&to=lng,lat → { trips: Trip[] }
  ```
  버스 `board.region`은 1단계 `regionFor`와 같은 규칙(서울 노선이고 서울 사본이 있으면 'seoul', 아니면 'gg') — `regionFor`를 export해서 쓴다. 지하철 `heading`은 1단계처럼 `headingOf(g, statnId, updn).replace(/\(.*\)$/, '')`. 이름이 DB에 없는 정류장이 낀 여행은 버린다.

- [ ] **Step 1: 실패하는 테스트** — 가짜 `Net` + Journey 1개(버스→지하철)로 `toTrips`: 버스 구간 `board.kind === 'bus'`, `routes`에 `sameLegRoutes` 결과 이름, 지하철 구간 `board.lineId`·`updn`·`color`; `names`에 없는 정류장이면 빈 배열.
- [ ] **Step 2: 실패 확인** — `node --test tests/transit-trips.test.ts` → FAIL
- [ ] **Step 3: 구현** — `toTrips`, 그리고 route handler: `parseLngLat`·`inKorea` 검사(1단계와 같은 400 응답), `memo`로 `buildNet`을 인스턴스당 1번, KST 지금 분으로 `raptor` → `pickJourneys` → 결과 정류장 id들로 `select id::text, min(name) name, array_agg(region) regions from stations where id = any(...) group by id` 1번 → `toTrips`. 응답 헤더 `Cache-Control: public, max-age=60, s-maxage=60`(운행 시간에 따라 바뀜). 오류는 1단계처럼 `console.error` + 502 `err.routeFail`. 서울·경기 밖이면 근처 정류장이 없어 `{ trips: [] }` (Task 3 `outside coverage`).
- [ ] **Step 4: 통과 확인** — 테스트 PASS, 개발 서버에서 `curl "http://localhost:3000/api/route/transfer?from=126.8822,37.4846&to=126.9769,37.5759"`(구로디지털단지→광화문)이 trips를 돌려줌
- [ ] **Step 5: 멈춤**

### Task 5: 화면 — 갈아타는 카드

**Files:**
- Modify: `components/RoutePlanner.tsx`
- Modify: `lib/i18n/dict/route.ts`
- Modify: `app/globals.css` (`.rp-` 블록 끝에 추가)

**Interfaces:**
- Consumes: `Trip`, `TripLeg` (Task 4), `tripTiming` (Task 3), 1단계의 `nextUrl`, `optionSecs`와 같은 방식(버스 구간은 `routes` 전부의 도착을 합침)
- Produces: 새 문구 키 `route.xfer` = ko `'{n}번 환승'`, en `'{n} transfers'` / `'{n} transfer'`(`_one`), zh `'换乘{n}次'`, ja `'乗り換え{n}回'`; `route.estimated` = ko `'갈아탄 뒤 기다리는 시간은 어림이에요'` (en/zh/ja 같은 뜻). 바뀌는 키: `route.homeAsk` → `'어디 가세요? 버스·지하철 길찾기'`, `route.none` → `'두 번 안에 갈아타서 가는 버스·지하철이 없어요.'`, `route.finding` → `'버스·지하철 길을 찾는 중…'` (네 언어 모두).

- [ ] **Step 1: 구현** — `/api/route/direct`와 `/api/route/transfer`를 같이 부르고(하나가 실패해도 다른 결과는 보여 줌), 도착 URL 목록에 모든 Trip 구간의 `board`를 더한다(중복 제거, 지금처럼 30초 `pollVisible`). 구간 i의 실시간 초는 1단계 `rows`와 같은 방식(버스는 `secLeft`로 셈)으로 만들고 `tripTiming`에 넘긴다. 카드 모양: 머리 줄 = 구간마다 버스 번호 칩(최대 2개 + 외 N개) 또는 노선 색 칩, 칩 사이 `›`; 오른쪽 `route.total`(estimated면 흐리게); 둘째 줄 `route.xfer` · `route.walk`(걷기 합) · 첫 차(`route.first`/`firstSoon`/`noLive`); 구간마다 `route.ride` 한 줄. 카드를 누르면 첫 구간 탈 곳 화면(1단계 링크 규칙). 1단계 카드와 갈아타는 카드를 한 목록에서 "약 N분" 순으로 섞는다. `route.estimated`는 갈아타는 카드가 하나라도 있을 때 `route.note` 아래에.
- [ ] **Step 2: 검사** — `npx tsc --noEmit`, `node --test "tests/**/*.test.ts"`, `npm run check:i18n -- --strict` 모두 통과
- [ ] **Step 3: 개발 서버 확인** — 위치를 강남역으로 흉내 내고(1단계 확인 때처럼 `navigator.geolocation` 대체 후 홈 링크로 이동) "광화문"·"잠실종합운동장"·"판교역" 검색: 갈아타는 카드가 나오고, 첫 차·환승 횟수·걷기·총 시간이 보이는지 휴대폰 크기 스크린샷. 콘솔 오류 없음(로그인 안 된 401 제외).
- [ ] **Step 4: 멈춤** — 스크린샷과 함께 보고하고 커밋·배포를 묻는다. 배포 전 `KAKAO_REST_API_KEY` Vercel 환경 변수 확인을 다시 알린다.

## 이번에 안 하는 것

- 탄 뒤 갈아탈 차 알림(spec 2-2: 탔어요 하차 알림에 다음 차 넣기) — 화면이 자리 잡은 뒤 3단계.
- 급행 따로 계산, 지하철 시간대별 배차, 버스 출퇴근 정체 보정, 출구 좌표로 걷기 — `shortcut:` 주석으로 남김.
- 지도에서 목적지 찍기, 즐겨찾기·최근 목적지 — 검색만으로 먼저 써 보고 결정.
- 인천 버스·TAGO 전용 지하철(인천 1·2호선 등) — 노선 데이터 범위를 넓힐 때.
