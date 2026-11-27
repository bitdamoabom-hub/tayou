# 길찾기 지도: 버스 구간을 실제 도로로 그리기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 길찾기 카드 지도에서 버스 구간을 정류장 사이 곧은 선 대신 버스가 실제로 다니는 길 모양으로 그린다.

**Architecture:** 노선 모양은 버스 노선 지도(`components/BusView.tsx` BusRouteMap)가 이미 쓰는 `GET /api/routes/{routeId}/line`을 그대로 쓴다. 이 응답은 CDN에 하루 남아서(`lib/bus-cache.ts` `line: DAY`) 노선 하나에 공공 API가 하루 1번이다. 화면에서 노선 모양 전체(`[x, y, x, y, ...]`)를 탄 정류장~내릴 정류장만 잘라(새 순수 함수 `clipToLine`) 그리고, 못 자르면 지금처럼 곧은 선을 그린다. 지하철·걷기는 그대로.

**Tech Stack:** Next.js(이 저장소 버전), React 클라이언트 컴포넌트, 카카오 지도 SDK, `node --test`.

**Spec:** 별도 설계서 없음. 11-27 대화에서 정한 것 + `components/RouteMap.tsx` 머리 주석의 shortcut("clip the bus route's /api/routes/[id]/line if users want the real road").

## Global Constraints

- 새 API·새 서버 경로·새 의존성 없음. 공공 API 호출은 이미 있는 `line` 경로(카운터 `seoul_route` 9,500 / `gbis_route`)만, 카드를 펼칠 때만.
- 걷기 구간(내 위치↔정류장)은 곧은 점선 그대로 (카카오 길찾기 API는 사용자마다 호출이 생겨서 안 씀).
- 지하철 구간은 그대로 (선로 모양 데이터 없음).
- 노선 모양을 못 받거나(429·502·빈 배열) 못 자르면 지금 곧은 선 그대로. 지도가 안 나오는 일은 없어야 함.
- 카카오 지도는 지금처럼 `keptMap` 하나만 (지도 만들 때마다 과금).

## Review Focus

1. 왕복 노선: 가는 길과 오는 길이 길 건너 20~30m로 붙어 있음 → 오는 방향 정류장이 가는 길에 붙으면 안 됨 (Task 1 `ignores the other direction`).
2. 순환 노선(기점 = 종점) → 탄 구간만 잘려야 하고, 노선 한 바퀴가 그려지면 안 됨 (Task 1 `loop route clips only the ridden part`).
3. 노선 모양 점이 드문 구간(직선 도로에 점 2개, 2km) → 점이 아니라 선분까지 거리로 붙어야 함 (Task 1 `sparse line matches by segment`).
4. 노선 모양이 정류장과 안 맞음(노선 개편, 빈 응답) → `null`, 곧은 선으로 (Task 1 `far stop gives null`, `empty line gives null`).
5. 한도 초과 429·서버 502·네트워크 실패 → 지도는 곧은 선으로 뜸 (Task 2 Step 4 확인).

---

### Task 1: 노선 모양 자르기 `clipToLine`

**Files:**
- Create: `lib/route-line.ts`
- Test: `tests/route-line.test.ts`

**Interfaces:**
- Consumes: `Path`(`lib/direct-route.ts`: `[lng, lat][]`), `distM`(`lib/geo.ts`, 필요하면)
- Produces: `export function clipToLine(line: number[], stops: Path, nearM = 120): Path | null`
  - 실행 중 바꿈(실제 노선 60개·180구간으로 확인): 방향 검사는 다음 정류장이 먼 광역 구간에서 맞는 길까지 버려서 뺐다. 대신 첫 정류장이 가까이 지나는 구간 후보를 차례로 시도하고, 길이 안전장치를 넘으면 다음 후보로 간다(반대 방향에 붙으면 길이가 몇 배라 떨어짐). 회차 정류장이 그린 길에서 86m(G6009)라 80m → 120m. 결과: 180/180 잘림, 길이 중앙값 정류장 곧은 선의 1.11배.
  - `line`: `/api/routes/{id}/line`의 `data` 그대로 (`[x, y, x, y, ...]`, x = 경도).
  - `stops`: 탄 정류장 → 내릴 정류장, 지나는 정류장 모두 순서대로 (지금 `MapRide.path`).
  - 돌려주는 것: `[stops[0], ...노선 모양 점들, stops[last]]` (점이 정류장에서 시작·끝나 지도의 타고 내리는 점과 맞음). 못 자르면 `null`.

**자르는 방법** (signature·테스트만으로는 정해지지 않아서 적어 둠):

```
k = 0                                   // 노선 모양 선분 커서, 앞으로만 감
for 정류장 s (순서대로):
  dir = s → 다음 정류장 (마지막은 앞 정류장 → s)
  k 부터 앞으로 선분을 보며, s 와의 거리 ≤ nearM 이고 선분 방향·dir 내적 > 0 인 첫 선분을 찾음
  거리가 줄어드는 동안(같은 조건) 다음 선분으로 → 그 선분이 s 의 자리 m_s, k = m_s
  못 찾으면 return null
결과 = [stops[0], 선분 m_first+1 .. m_last 의 시작점들, stops[last]]
안전장치: 결과 길이 > 정류장 곧은 선 길이 × 3 + 500m 이면 null (엉뚱한 고리를 탄 것)
```

거리는 짧은 거리라 위도 기준 평면 근사(`lib/geo.ts` `distM`와 같은 방식)로 점–선분 거리. 방향 조건이 Review Focus 1·2를 막는다.

- [ ] **Step 1: 실패하는 테스트 쓰기** — `tests/route-line.test.ts` (`node:test`, `node:assert/strict`, `tests/direct-route.test.ts`와 같은 머리)
  - `clips board to off along the road`: 꺾인 노선 `[0,0 → 0,0.01 → 0.01,0.01 → 0.01,0.02]`(경도·위도, 1/100도), 정류장 `[[0,0.005],[0.005,0.01],[0.01,0.015]]` → 결과 첫 점 `[0,0.005]`, 끝 점 `[0.01,0.015]`, 꺾이는 점 `[0,0.01]`과 `[0.01,0.01]`을 포함.
  - `ignores the other direction`: 왕복 노선 — 가는 길 `(0,0)→(0,0.02)`, 오는 길 `(0.0002,0.02)→(0.0002,0)`(약 20m 옆). 정류장 `[[0.0002,0.015],[0.0002,0.005]]`(오는 방향) → 결과의 모든 점 경도 ≥ `0.0001` (가는 길 점이 섞이지 않음).
  - `loop route clips only the ridden part`: 네모 순환 `(0,0)→(0,0.01)→(0.01,0.01)→(0.01,0)→(0,0)`, 정류장 `[[0,0.005],[0.005,0.01]]` → 결과에 `[0.01,0]`이 없음, 끝 점 `[0.005,0.01]`.
  - `sparse line matches by segment`: 노선 `[0,0, 0,0.02]`(점 2개), 정류장 `[[0,0.005],[0,0.015]]` → `[[0,0.005],[0,0.015]]`.
  - `far stop gives null`: 정류장 하나가 노선에서 약 300m(`0.003`도) 떨어짐 → `null`.
  - `empty line gives null`: `clipToLine([], stops)` → `null`; 정류장 1개 → `null`.

- [ ] **Step 2: 실패 확인**
  Run: `node --test tests/route-line.test.ts`
  Expected: FAIL (`Cannot find module '../lib/route-line.ts'`)

- [ ] **Step 3: `lib/route-line.ts`에 `clipToLine` 구현** (위 방법대로, 파일 머리 한 줄 주석: 무엇을 왜 — 11-27 사용자, 노선 모양은 CDN 하루)

- [ ] **Step 4: 통과 확인**
  Run: `node --test tests/route-line.test.ts` → PASS 6개
  Run: `npm test` → 전부 통과 (지금 695개 + 6)

- [ ] **Step 5: 커밋**
  ```bash
  git add lib/route-line.ts tests/route-line.test.ts
  git commit -m "길찾기 지도: 노선 모양을 탄 구간만 자르기 (clipToLine)"
  ```

### Task 2: 지도에 실제 길로 그리기

**Files:**
- Modify: `components/RouteMap.tsx` (머리 shortcut 첫 줄 지움, `MapRide`, `loadKakao` 부분)
- Modify: `components/RoutePlanner.tsx:150` (`Ride` 타입)
- Modify: `docs/changes-2026-11-27.md` (1절 지도 항목·남은 일), `docs/PROJECT_SUMMARY.md` (3-50 길찾기 항목에 한 줄)

**Interfaces:**
- Consumes: `clipToLine(line: number[], stops: Path): Path | null` (Task 1)
- Produces: `MapRide = { path: Path; color?: string; routes?: { routeId: string }[] }`

- [ ] **Step 1: 타입**
  - `MapRide`에 `routes?: { routeId: string }[]` 추가. `RoutePlanner.tsx`의 `Ride`에도 `routes?: { routeId: string; routeName: string }[]` 추가 — 카드는 이미 `DirectOption`·`TripLeg` 전체를 넘기므로 값은 이미 들어 있음, 타입만.

- [ ] **Step 2: 노선 모양 받기·그리기** (`RouteMap.tsx` effect 안)
  - 버스 구간(`!r.color && r.routes?.[0]`)마다 `fetch(\`/api/routes/${r.routes[0].routeId}/line\`)` → `r.ok ? (await r.json()).data : null`, 실패는 `null`. `loadKakao`와 `Promise.all`로 같이 기다림 (BusRouteMap과 같은 모양, 스피너는 이미 있음).
  - 그릴 때 `line(r.path, ...)` 대신 `line(clipped ?? r.path, ...)`. 타고 내리는 점·걷기 선·`setBounds`는 `r.path`(정류장) 그대로 — 점 위치가 바뀌지 않게.
  - `routes[0]`만 씀: 같은 두 정류장 사이 노선들이라 길이 거의 같음, 노선마다 받으면 호출만 늘어남.
  - 같은 노선이 두 카드에 나와도 브라우저 캐시·CDN이 받아 줌 (따로 메모 안 만듦).

- [ ] **Step 3: 검사**
  Run: `npx tsc --noEmit` → 오류 없음
  Run: `npm test` → 전부 통과
  Run: `npm run check:i18n -- --strict` → 통과 (문구 안 바꿈)

- [ ] **Step 4: dev 서버로 확인** (`preview_start`, `/ko/route`)
  - 서울 노선(예: 내 위치 근처 → 강남역)과 경기 노선(수원역 → 강남역 3000번) 카드를 펼쳐 버스 선이 도로를 따라가는지 스크린샷.
  - 네트워크: 카드 하나에 버스 구간마다 `/line` 요청 1번, 응답 헤더 `Cache-Control`이 하루(`DAY`).
  - 실패 경로: 브라우저에서 `/line` 요청을 막거나(`read_network_requests`로 확인) 없는 routeId로 바꿔 곧은 선으로 그려지는지.
  - 갈아타기 카드(버스 2번)도 두 구간 다 도로로.

- [ ] **Step 5: 문서·커밋**
  - `docs/changes-2026-11-27.md` 1절 지도 shortcut 줄을 "버스는 노선 모양을 탄 구간만 잘라 실제 길로(못 자르면 곧은 선), 지하철·걷기는 곧은 선"으로, 남은 일에서 "정류장 사이 실제 도로로 그리기" 지움. `PROJECT_SUMMARY.md` 길찾기 항목에 같은 한 줄.
  ```bash
  git add components/RouteMap.tsx components/RoutePlanner.tsx docs/changes-2026-11-27.md docs/PROJECT_SUMMARY.md
  git commit -m "길찾기 지도: 버스 구간을 실제 길로 (노선 모양 /line 재사용)"
  ```
  - push(=운영 배포)는 사용자 승인 뒤에만.
