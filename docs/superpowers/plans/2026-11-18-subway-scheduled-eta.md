# 지하철 "약 N분"을 구간 시간으로 계산 Implementation Plan

> **상태 (2026-11-18):** Task 1~3·5 완료(로컬, 커밋·배포 전). Task 4는 스크립트만 완료, 배포 뒤 실측 남음. 지난 30분 표본 재계산: "약 N분" 1분 안 43%→72%, 2분 안 74%→90% (목표 80/95 미달 — 10분+ 먼 열차, 4호선 과천 구간, 1호선 급행이 "일반"으로 오는 경우가 주 원인).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** API가 초 단위 시간(`barvlDt`)을 주지 않는 노선(코레일 1·4호선 구간, 경의중앙, 수인분당, 신분당, 공항철도 등)의 "약 N분"을 "정거장 수 × 2분" 대신 역 사이 시간표 소요 시간으로 계산해서, 화면과 도착 알림이 더 맞게 한다.

**Architecture:** 서버가 도착 정보를 받은 직후(`/api/subway/arrivals`와 워커 모두 `dropPassingExpress` 다음) 새 `withSchedule`이 열차마다 `sched`(받은 시각부터 이 역 도착까지 초)를 붙인다. 열차가 지금 있는 역(`arvlMsg3`)에서 이 역까지 그래프를 따라 `lib/subway-segments.json`의 구간·정차 시간을 더한 값이다. `secondsLeft`는 `rawSec`이 없을 때 `sched`를 먼저 쓴다. 1~9호선 밖 노선의 구간 시간은 TAGO 지하철정보 시간표에서 새 스크립트로 받아 같은 파일에 더한다.

**Tech Stack:** TypeScript, node:test, Next.js route, Cloudflare Worker, data.go.kr TAGO `SubwayInfo` API.

**Spec:** 별도 문서 없음. 2026-11-18 대화에서 정함. 근거는 같은 날 운영 30분 측정 결과예요(268건).
- API 초 단위 시간: 1분 안 93%, 2분 안 99%.
- 정거장 수×2분 추정: 1분 안 43%, 2분 안 74%, 상위 10% 오차 5분 넘음, 17%는 표시보다 1분 넘게 일찍 옴.
- 영등포 1호선·정부과천청사 4호선·공덕 경의중앙·공항철도·신분당은 초 단위 시간을 한 번도 안 줬음.

## Global Constraints

- 도착 시간의 신선도는 절대 희생하지 않는다(CDN 캐시 추가·폴링 늦추기 없음). 이 작업은 계산만 바꾼다.
- `rawSec`(API 초 단위)이 있으면 지금처럼 그것만 쓴다. `sched`는 `rawSec`이 없을 때만 쓴다.
- `sched`를 못 구하면(역 이름이 그래프에 없음, 길이 없음, 정거장 수와 안 맞음) 지금처럼 `stops × SUBWAY_PER_STOP_SEC`.
- 화면 표시는 지금처럼 "약 N분"(`estimated: true`).
- `lib/subway.ts`에 그래프·구간 JSON을 import하지 않는다(클라이언트 번들에 들어감). 계산은 새 `lib/subway-eta.ts`.
- TAGO 키는 `DATA_GO_KR_SERVICE_KEY`(이미 URL 인코딩됨, 문자열 그대로 붙이기). 출력·로그에 키를 찍지 않는다.
- 운영 DB 쓰기 없음. 배포는 사용자가 "배포해" 할 때만이며, 웹(main)과 워커 둘 다 필요(워커 알림도 `secondsLeft`를 씀).

## Review Focus

1. 열차가 지금 있는 역 이름이 API 이름(`서울`, `청량리`)이라 그래프 `name`(`서울역`, `청량리(서울시립대입구)`)과 다를 때: `api` 필드로도 찾아서 `sched`가 나와야 함 — Task 2 테스트.
2. 갈림길(경의중앙 용산/서울역, 1호선 구로 분기, 경춘 상봉/광운대): 이 역으로 가는 길만 따라가고, 다른 갈래 열차는 길이 없으니 `sched: null` — Task 2 테스트.
3. 데이터가 어긋남(열차 위치 역에서 이 역까지 구간 수가 `stops`와 2 이상 차이): `sched: null`로 폴백 — Task 2 테스트.
4. 급행 열차: 지나치는 역의 정차 시간은 더하지 않음(`isExpressStop(...) === false`) — Task 2 테스트(9호선). 1호선·경의중앙은 `subway-express.json`이 급행 노선 전체의 합집합이라 지나치는 역을 몰라서 정차를 다 더함(조금 늦게 나옴, 안전한 쪽). 노선별 정차역(`subway-express-services.json`)까지 쓰는 건 이번 범위 밖.
5. TAGO 방향(U/D)이 그래프 상하행과 반대로 짝지어지는 경우(공덕 경의중앙에서 실제로 450초라는 엉뚱한 값이 나왔음): 그 방향 열차의 종착역이 그래프에서 그쪽으로 닿는 방향만 고르고, 짝지은 차이가 퍼져 있으면(IQR > 60초) 버림 — Task 3 테스트.

---

### Task 1: TAGO 시간표에서 구간 시간 뽑는 순수 함수

**Files:**
- Modify: `lib/subway-segments.ts`
- Test: `tests/subway-segments.test.ts`

**Interfaces:**
- Produces: `tagoSeconds(t: string): number | null` — `"054330"` → 20610, `""`·`"0"`·형식 오류 → null
- Produces: `pairedRun(depsA: number[], arrsB: number[]): number | null` — A 출발마다 그 뒤 B에 처음 도착하는 시각과의 차이(0 < d ≤ 900)를 모아, 중앙값. 짝이 10개 미만이거나 25%~75% 폭이 60초를 넘으면 null.
- Produces: `medianDwell(rows: { arr: number | null; dep: number | null }[]): number | null` — dep − arr(0~300초)의 중앙값, 없으면 null.

- [ ] **Step 1: 실패하는 테스트**

```ts
test('tagoSeconds: HHMMSS to seconds of the day, empty or broken → null', () => {
  assert.equal(tagoSeconds('054330'), 20610);
  assert.equal(tagoSeconds('001030'), 630);
  assert.equal(tagoSeconds(''), null);
  assert.equal(tagoSeconds('0'), null);
  assert.equal(tagoSeconds('12:00'), null);
});

test('pairedRun: median gap to the first arrival after each departure; spread or too few → null', () => {
  const deps = Array.from({ length: 20 }, (_, i) => 20000 + i * 300);
  assert.equal(pairedRun(deps, deps.map(d => d + 90)), 90);
  assert.equal(pairedRun(deps.slice(0, 5), deps.slice(0, 5).map(d => d + 90)), null); // fewer than 10 pairs
  assert.equal(pairedRun(deps, deps.map((d, i) => d + (i % 2 ? 60 : 280))), null); // wrong direction: gaps all over
});

test('medianDwell: leave − arrive between 0 and 300 s', () => {
  assert.equal(medianDwell([{ arr: 100, dep: 130 }, { arr: 200, dep: 230 }, { arr: null, dep: 300 }, { arr: 10, dep: 900 }]), 30);
  assert.equal(medianDwell([{ arr: null, dep: 5 }]), null);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/subway-segments.test.ts` / Expected: FAIL (`tagoSeconds` export 없음)
- [ ] **Step 3: 구현** — `lib/subway-segments.ts`에 세 함수. 기존 `median`을 재사용.
- [ ] **Step 4: 통과 확인** — Run: `node --test tests/subway-segments.test.ts` / Expected: PASS

### Task 2: `withSchedule`과 `secondsLeft`

**Files:**
- Create: `lib/subway-eta.ts`
- Modify: `lib/subway.ts` (`SubwayTrain.sched?`, `secondsLeft`)
- Modify: `app/api/subway/arrivals/route.ts`, `worker/src/subway.ts` (`dropPassingExpress` 다음에 `withSchedule`)
- Test: `tests/subway-eta.test.ts`, `tests/subway.test.ts`

**Interfaces:**
- Produces: `SubwayTrain.sched?: number | null` — `at`부터 이 역 도착까지 초(시간표 구간 기준). 옵션 필드라 기존 테스트 픽스처는 그대로.
- Produces: `withSchedule(lines: SubwayLine[], name: string, g: Graph, times: Times, ex: ExpressStops): SubwayLine[]` — 열차마다 `sched`를 채운 새 배열. `rawSec`이 있거나 `arriving`이면 건드리지 않음.
- Produces: `scheduledSec(g, times, ex, lineId, updn, from: string, to: string, kind: string, stops: number | null): number | null`
  - `from`/`to`는 역 이름. 그 노선 역 중 `name` 또는 `api`가 같은 id.
  - 길은 `g.next[`${id}|${updn}`]`를 따라 최대 40역 너비 우선 탐색.
  - 값 = 구간 `times.run[a>b]`(없으면 `SUBWAY_PER_STOP_SEC`)의 합 + 중간 역 정차 `times.dwell[id|updn]`(없으면 `DEFAULT_DWELL_SEC`)의 합. 출발역과 이 역의 정차는 넣지 않음.
  - 급행(`isExpressKind(kind)`)이면 `isExpressStop(ex, lineId, name) === false`인 중간 역의 정차는 빼기.
  - 길이 없거나, `stops`가 있고 구간 수와 2 이상 차이 나면 null.
- Consumes: `secondsLeft`는 `rawSec` → `arriving` → `sched`(`max(0, round(sched − elapsed))`, `estimated: true`) → `stops × 120` 순서.

- [ ] **Step 1: 실패하는 테스트** (`tests/subway-eta.test.ts`, 실제 `lib/subway-graph.json`·`lib/subway-segments.json` 사용)

```ts
test('scheduledSec: 4호선 금정 → 정부과천청사 상행 = runs + middle dwells from the timetable', () => {
  const s = scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 4)!;
  assert.equal(s, expected('1004', '상행', ['금정', '범계', '평촌', '인덕원', '정부과천청사'])); // helper sums times.run + dwell of 범계·평촌·인덕원
  assert.ok(s !== 4 * 120);
});

test('scheduledSec: the API name finds the station (서울 = 서울역)', () => {
  assert.notEqual(scheduledSec(g, times, ex, '1001', '하행', '서울', '영등포', '일반', null), null);
});

test('scheduledSec: no way from there (other branch, wrong direction) or stops far off → null', () => {
  assert.equal(scheduledSec(g, times, ex, '1004', '하행', '금정', '정부과천청사', '일반', 4), null); // wrong direction
  assert.equal(scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 9), null); // 4 edges vs stops 9
  assert.equal(scheduledSec(g, times, ex, '1001', '하행', '개봉', '가산디지털단지', '일반', null), null); // 경인선 → 경부선 갈래: no way
});

test('scheduledSec: an express adds no dwell where it does not stop', () => {
  // 9호선 김포공항 → 당산 상행: 급행은 공항시장·신방화·양천향교·증미·등촌·신목동·선유도를 지나침 (1호선은 subway-express.json이 노선 전체의 합집합이라 지나치는 역이 안 보임)
  const local = scheduledSec(g, times, ex, '1009', '상행', '김포공항', '당산', '일반', null)!;
  const exp = scheduledSec(g, times, ex, '1009', '상행', '김포공항', '당산', '급행', null)!;
  assert.ok(exp < local);
});

test('withSchedule: fills sched only for trains without rawSec and not arriving', () => {
  const base = { dest: '불암산', kind: '일반', last: false, stops: 4, status: '', now: '금정', at: 0 };
  const lines = [{ id: '1004', name: '4호선', color: '', directions: [{ updn: '상행', heading: '과천', trains: [
    { ...base, no: 'A', rawSec: 300, arriving: false }, { ...base, no: 'B', rawSec: null, arriving: true, stops: 0 }, { ...base, no: 'C', rawSec: null, arriving: false },
  ] }] }];
  const [a, b, c] = withSchedule(lines, '정부과천청사', g, times, ex)[0].directions[0].trains;
  assert.equal(a.sched, undefined);
  assert.equal(b.sched, undefined);
  assert.equal(c.sched, scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 4));
});
```

`tests/subway.test.ts`에 추가:

```ts
test('secondsLeft: without rawSec, sched (timetable) beats stops × 120, counted from at', () => {
  const t: SubwayTrain = { no: '1', dest: '불암산', kind: '일반', last: false, rawSec: null, stops: 4, arriving: false, status: '', now: '금정', at: 0, sched: 400 };
  assert.deepEqual(secondsLeft(t, 100_000), { sec: 300, estimated: true, stale: false });
  assert.deepEqual(secondsLeft({ ...t, sched: null }, 100_000), { sec: 480, estimated: true, stale: false });
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/subway-eta.test.ts tests/subway.test.ts` / Expected: FAIL (`lib/subway-eta.ts` 없음, `sched` 무시됨)
- [ ] **Step 3: 구현** — `lib/subway-eta.ts`(위 인터페이스), `secondsLeft`에 `sched` 분기, 라우트와 워커에서 `dropPassingExpress(...)` 결과에 `withSchedule(..., name, graph, segments, expressJson)`. 워커는 이미 `graphJson`을 import하고 있음, `lib/subway-segments.json` import 추가.
- [ ] **Step 4: 통과 확인** — Run: `node --test "tests/**/*.test.ts"` 와 `npx tsc --noEmit -p .` / Expected: 전부 PASS

### Task 3: TAGO에서 1~9호선 밖 노선 구간 시간 받기

**Files:**
- Create: `scripts/import-subway-segments-tago.ts` (+ `package.json` 스크립트 `import-subway-segments-tago`)
- Modify (생성물): `lib/subway-segments.json`
- Test: `tests/subway-segments.test.ts`

**Interfaces:**
- Consumes: Task 1 함수들, `lib/subway-graph.json`
- Produces: `lib/subway-segments.json`에 1032·1063·1065·1067·1075·1077·1081·1092·1093·1094 노선 키 추가(기존 키는 덮어쓰지 않음)
- Produces (순수, 테스트용): `tagoDirection(g, fromId: string, updn: string, terminals: string[]): boolean` — 이 방향 열차들의 종착역 이름 중 하나라도 그래프에서 `fromId`부터 `updn`으로 닿으면 true

- [ ] **Step 1: 실패하는 테스트**

```ts
test('tagoDirection: picks the TAGO direction whose terminals lie ahead in the graph', () => {
  const 공덕 = idOf('공덕', '1063');
  assert.equal(tagoDirection(g, 공덕, '상행', ['문산']), dirToward(공덕, '문산')); // helper: true when 문산 is reachable going 상행
  assert.notEqual(tagoDirection(g, 공덕, '상행', ['문산']), tagoDirection(g, 공덕, '하행', ['문산']));
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/subway-segments.test.ts` / Expected: FAIL
- [ ] **Step 3: 스크립트**
  - 노선 이름 → id: `{ 경의중앙: '1063', 공항: '1065', 경춘: '1067', 수인분당: '1075', 신분당: '1077', 경강: '1081', 우이신설: '1092', 서해선: '1093', 신림선: '1094', 'GTX-A': '1032' }`(2026-11-18 응답에서 본 `subwayRouteName`).
  - 역 이름(괄호·끝의 "역" 빼고 비교)마다 `GetKwrdFndSubwaySttnList` 1번 → 그 노선 항목의 `subwayStationId`.
  - 역마다 `GetSubwaySttnAcctoSchdulList`(`dailyTypeCode=01`, U·D, `numOfRows=1000`) 2번.
  - 그래프 간선 A→B(그 노선, updn)마다 `tagoDirection`으로 TAGO 방향을 고르고 `pairedRun(A 출발들, B 도착들)`. null이면 건너뜀.
  - 정차는 `medianDwell`, 없으면 키를 안 만듦(계산 쪽 기본값 사용).
  - 못 맞춘 역·간선 수를 출력하고, `--dry`면 파일을 안 씀. 호출 약 240 + 480 = 720번(키 일일 한도 안).
  - 실행: `npm run import-subway-segments-tago -- --dry` → 출력 확인 → `npm run import-subway-segments-tago`.
- [ ] **Step 4: 확인** — 출력에서 2026-11-18에 손으로 뽑은 값과 대조: 수인분당 선릉→선정릉 90초, 경의중앙 공덕→효창공원앞 120초, 공덕→서강대 150초, 신분당 신사→논현 69초. `node --test "tests/**/*.test.ts"` PASS.

### Task 4: 정확도 다시 재기

**Files:**
- Create: `scripts/subway-accuracy.mjs` (2026-11-18 측정에 쓴 수집·분석을 한 파일로: `collect <out> <rounds>`, `analyze <file>`)

- [ ] **Step 1:** 스크립트 저장(측정 대상 역: 강남, 정부과천청사, 영등포, 공덕; 15초 간격). 운영 API(`/api/subway/arrivals`)와 서울시 위치 API만 읽음.
- [ ] **Step 2:** 배포 뒤(사용자 승인 후) 30분 수집 → 분석. 기대: "정거장 수 추정" 줄이 1분 안 80% 이상, 2분 안 95% 이상, "표시보다 1분+ 일찍 옴" 10% 미만. 못 미치면 노선별 표에서 원인 노선을 적고 멈춤.

### Task 5: 마무리

- [ ] `node --test "tests/**/*.test.ts"`, `npx tsc --noEmit -p .`, `npx next typegen` 통과
- [ ] 이 계획 맨 위에 상태 줄과 만들면서 정한 것 추가
- [ ] 커밋·배포는 사용자가 요청할 때(웹 + 워커)
