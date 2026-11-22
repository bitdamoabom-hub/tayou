# 지하철 노선 보기: 역 사이를 실시간으로 움직이는 열차 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 네이버 지도처럼 노선을 세로로 그리고, 열차가 역에서 출발하면 다음 역을 향해 역 사이를 부드럽게 움직이게 합니다. 지금처럼 "멈춰 있다가 한 칸씩 뛰는" 모습을 없앱니다.

**Architecture:**
- 지금 열차 그림은 역별 도착 API(`realtimeStationArrival`)의 "남은 역 수"로만 그려서, 열차가 역 사이 어디쯤인지 모릅니다. 4호선 코레일 구간처럼 남은 초가 안 오면 멈춰 있다가 뜁니다.
- 대신 노선 전체 **열차 위치 API**(`realtimePosition`, 노선당 1번에 그 노선 모든 열차)를 씁니다. 열차마다 "어느 역에서 진입/도착/출발/전역 출발"인지와 그 시각이 옵니다.
- 출발한 열차는 "출발 시각부터 흐른 시간 ÷ 그 구간 소요시간"만큼 다음 역 쪽으로 옮겨 그립니다. 다음 역에 진입·도착했다는 정보가 오기 전에는 구간의 85%에서 멈춥니다(앞서 나가지 않게).
- 구간 소요시간은 이미 만든 시간표 값(`lib/subway-segments.json`, 1~9호선)을 쓰고, 없으면 2분.
- 이미 만든 지하철 live 코드(`lib/subway-live.ts`의 `parsePositions`, `advance`, `lib/subway-graph.ts`)를 그대로 재사용합니다. 출시 전에는 Vercel 서버가 화면이 열린 노선만 5초 메모리로 부르고(CDN 없음, 버스·지하철 도착과 같은 방식), 출시 때는 `live/` 수집기의 WebSocket으로 데이터 출처만 바꿉니다. 그리는 코드는 그대로.

**Tech Stack:** Next.js 16 route handlers, React client components, node:test.

**Spec:** 별도 설계 문서 없음. 사용자 요청(2026-11-17): "전역 출발이 나오면 그 역을 출발한 모양을 보여줘야 함. 네이버처럼 실시간으로 움직이는 동작." 참고 화면: 네이버 지도 4호선 노선 보기(세로 노선, 왼쪽에 행선지·열차번호 배지, 내 역에 도착 분). 아래 "결정"이 설계를 대신합니다.

## 결정

| 항목 | 결정 | 이유 |
|---|---|---|
| 데이터 | 노선 위치 API `realtimePosition` (노선당 1번) | 역 사이 위치와 출발 시각이 있음. 도착 API는 남은 역 수뿐 |
| 출시 전 서버 | `/api/subway/line?line=1004`: 노선별 서버 메모리 5초, CDN 없음 | 테스트 배포 동안 버스·지하철 도착과 같은 방식 |
| 출시 후 | `live/` 수집기(5초, 이미 만듦)의 WebSocket으로 교체 | 사용자 수와 상관없이 호출량 고정 (launch-todo §2) |
| 열차가 뒤로 가지 않게 | 서버에서 `advance()`로 이전 상태보다 뒤인 행 무시 (노선별 메모리) | 위치 API도 가끔 옛 행을 섞어 보냄 |
| 움직임 계산 | 화면에서 1초마다 다시 계산, CSS `transition: transform 1s linear` | 서버 호출 없이 부드럽게 |
| 출발 시각 | 그 행의 `recptnDt` (API가 상태를 기록한 시각) | 따로 상태를 들고 있지 않아도 됨 |
| 다음 역 정보 오기 전 | 구간의 85%에서 멈춤 | 실제 열차보다 앞서 보이는 것보다 덜 위험 |
| 도착 "N분" 숫자 | 바꾸지 않음 (지금처럼 도착 API) | 도착 시간 표시는 이번 범위 밖 |
| 화면 | 역 카드의 방향 카드에서 "노선 보기" → 세로 노선 시트. 내 역 기준 위로 8역, 아래로 2역 | 네이버 화면과 같은 구성. 다가오는 열차가 보이는 쪽을 길게 |
| 갈림길 (5호선 강동, 경의중앙 등) | 위쪽으로 거슬러 올라가다 갈라지면 역이 더 많은 쪽을 그리고, 다른 쪽에서 오는 열차는 합류역 바로 위에 "○○ 방면에서" 배지로 | 세로 한 줄로 그리기 위한 단순화 |
| 2호선 순환 | 내선/외선 방향 그대로 위로 8역 (순환이라 끝이 없음) | 그래프의 `next`가 순환을 이미 가짐 |

**늦을 수 있는 시간 (공공 API 자체 지연 별도):** 서버 메모리 5초 + 화면 새로고침 5초 = 최대 10초 늦게 상태가 바뀝니다. 역 사이 위치는 시간표 기준 **추정**입니다(실제로 서행하면 85% 지점에서 기다림). 코레일 구간 행은 받을 때 이미 1~3분 지난 경우가 있어, 그만큼 늦게 출발한 것으로 보일 수 있습니다(`recptnDt` 기준이라 받은 뒤엔 바로 따라잡음).

**호출량:** 노선 보기가 열린 노선만, Vercel 서버 한 대당 노선별 5초에 1번(하루 최대 17,280번/노선/서버). 7855… 키는 하루 한도가 없고(활용사례 승인), 실수로 끝없이 부르는 것만 막는 보호 한도 `SUBWAY_POSITION_LIMIT = 90_000`(새 카운터 `seoul_subway_position`)을 둡니다. 사용자가 많아지면 출시 때 `live/`로 바꾸는 이유가 이것입니다.

## Global Constraints

- 운영 배포는 사용자 승인 후. `live/`는 배포하지 않음(출시 때).
- 실시간 데이터에 CDN 캐시 없음(테스트 배포 기간). 노선 지도(역 순서·구간 시간)는 실시간이 아니라 하루 CDN 가능(`STOPS_CACHE`).
- 도착 "N분" 표시와 기존 방향 카드(`trackPos`)는 이번에 바꾸지 않음. 노선 보기는 추가 기능.
- 새 의존성 없음. 서울 지하철 키는 `SEOUL_SUBWAY_ARRIVAL_KEY`(7855…) 사용.

## Review Focus

1. 위치 API가 실패하거나 INFO-200(열차 없음, 심야)일 때: 시트가 "지금 운행 정보가 없어요"를 보이고, 이전 열차를 계속 그리지 않음(5분 넘은 열차는 `advance`가 지움).
2. 열차가 뒤로 가는 행이 섞여도 그림이 뒤로 튀지 않음(같은 서버 인스턴스 안에서 `advance`; 다른 인스턴스로 가면 한 번 뒤로 갈 수 있음 → 화면에서도 이전 위치보다 뒤면 무시).
3. 출발 후 구간 시간을 넘겨도 85%에서 멈추고, 진입/도착 행이 오면 그 역으로 1초 동안 이동.
4. 급행(`express`) 열차: 서지 않는 역은 지나가며, 구간 시간은 서는 역 사이 합.
5. 화면이 백그라운드로 가면 1초 타이머와 5초 새로고침을 멈춤(`document.visibilityState`).

---

### Task 1: 노선 순서와 열차 위치 계산 (순수 함수)

**Files:**
- Create: `lib/subway-motion.ts`
- Test: `tests/subway-motion.test.ts`

**Interfaces:**
- Consumes: `Graph`, `prevOf`, `stationIds` (`lib/subway-graph.ts`), `Times` (`lib/subway-segments.ts`), `LiveTrain` (`lib/subway-live.ts`).
- Produces:
  - `lineView(g: Graph, stationId: string, updn: string, up = 8, down = 2): { ids: string[]; branches: { at: string; from: string }[] }`: 위(열차가 오는 쪽)에서 아래 순서의 역 id. 갈림길 규칙은 "결정" 표대로.
  - `trainPoint(tr: LiveTrain, ids: string[], times: Times, now: number): number | null`: `ids` 기준 소수 위치(0 = 맨 위 역). 규칙:
    - `1` 도착 at st → `idx(st)`
    - `0` 진입 at st → `idx(st) - 0.15`
    - `2` 출발 at st → `idx(st) + min(0.85, (now - t) / run(st → 다음 역))`
    - `3` st로 가는 중(이전 역 출발) → `idx(이전 역) + min(0.85, (now - t) / run(이전 역 → st))`
    - `run`은 `times.run["a>b"]` 초, 없으면 120. 급행은 서는 역 사이 합.
    - st가 `ids` 밖이면 null(그리지 않음).
- [ ] **Step 1: 실패하는 테스트** (`lib/subway-graph.json`, `lib/subway-segments.json` 실제 파일로)
  - `4호선 인덕원 상행 위로 8역`: 이름으로 바꾸면 끝이 `['…', '수리산', '산본', '금정', '범계', '평촌', '인덕원', '정부과천청사', '과천']`이고 길이 11.
  - `just departed → at the station`: 산본 `2` 출발, now = t → `idx(산본)`.
  - `half the run → halfway`: now = t + run/2 → `idx(산본) + 0.5` (±0.01).
  - `past the run → waits at 85%`: now = t + run×3 → `idx(산본) + 0.85`.
  - `진입 → just before`, `도착 → on the station`.
  - `no timetable run → 120 s`: 가짜 Times `{run:{}, dwell:{}}`로 now = t + 60 → +0.5.
  - `station outside the view → null`.
  - `갈림길`: 5호선 하행에서 강동 아래 역 기준 → 한쪽 가지와 `branches` 1개.
- [ ] **Step 2: 실패 확인** — `node --test tests/subway-motion.test.ts` → 모듈 없음.
- [ ] **Step 3: 구현** — `lineView`는 `prevOf`로 위로 걷기(갈림길은 각 가지를 끝까지 세어 긴 쪽), 아래는 `g.next`. `trainPoint`는 위 규칙.
- [ ] **Step 4: 통과 확인** — 같은 명령 PASS, `npm test` 전체 PASS.
- [ ] **Step 5: 커밋** — `subway: line view order and train position between stations`

### Task 2: 노선 위치 API (서버 메모리 5초, 뒤로 가지 않게)

**Files:**
- Create: `app/api/subway/line/route.ts`, `lib/subway-line-state.ts`
- Modify: `lib/db.ts` (`SUBWAY_POSITION_LIMIT = 90_000`)
- Test: `tests/subway-line-state.test.ts`

**Interfaces:**
- Consumes: `memo` (`lib/memo.ts`), `parsePositions`, `advance`, `positionUrl`, `POSITION_LINES` (`lib/subway-live.ts`), `countCall`.
- Produces:
  - `makeLineState(fetchJson: (line: string) => Promise<unknown>, g: Graph, now: () => number): (line: string) => Promise<LiveTrain[] | null>`: 노선별 이전 상태를 메모리에 두고 새 행을 `advance`로 합침. 실패면 null(이전 상태는 유지).
  - `GET /api/subway/line?line=1004` → `{ at, trains: LiveTrain[] }`, 헤더 없음(CDN 안 씀). 메모리 5초(`memo`). 잘못된 line → 400, 한도 → 429, 실패 → 502.
  - `GET /api/subway/line?line=1004&map=1&station=<statnId>&updn=상행` → `{ ids, names, branches, run: Record<"a>b", number> }`, `STOPS_CACHE`(실시간 아님).
- [ ] **Step 1: 실패하는 테스트** — `makeLineState`에 가짜 fetch: `a train never steps back` (두 번째 응답이 이전 역이면 이전 상태 유지), `failure keeps nothing new and returns null`, `INFO-200 → []`.
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현** — route: `POSITION_LINES[line]`이 없으면 400; `countCall(sql, 'seoul_subway_position')`이 한도를 넘으면 429; `memo(5_000, line => state(line))`.
- [ ] **Step 4: 통과 확인** — `npm test`, `npx tsc --noEmit -p .`
- [ ] **Step 5: 커밋** — `subway: line positions API (server memory 5 s, trains never step back)`

### Task 3: 노선 보기 시트 (세로 노선, 움직이는 열차)

**Files:**
- Create: `components/LineSheet.tsx`
- Modify: `components/Subway.tsx` (방향 카드에 "노선 보기" 버튼 → 시트 열기), `app/globals.css`

**Interfaces:**
- Consumes: Task 1 `trainPoint`, Task 2 API 두 개.
- 화면 (네이버 참고 화면과 같은 구성):
  - 위쪽 탭: 두 방향(예: "진접 방면 | 오이도 방면").
  - 세로 선(노선 색) + 역 줄. 내 역 줄은 배경 강조, 그 줄에 지금 도착 API의 "N분 ○○행" 두 개(이미 받은 데이터 재사용).
  - 열차: 선 위 원형 아이콘 + 왼쪽 배지(행선지, 열차번호, 급행·막차 표시). `top = 위치 × 줄 높이`, `transition: transform 1s linear`.
  - 아래: "오후 5:24 기준" + 새로고침 버튼. 역 사이 위치는 추정이라는 작은 안내 한 줄.
- [ ] **Step 1: 구현** — 지도 데이터는 열 때 1번, 열차는 5초마다(`visibilityState`가 hidden이면 멈춤), 위치는 1초마다 다시 계산. 화면에서 이전 위치보다 뒤로 가는 값은 무시(Review Focus 2).
- [ ] **Step 2: 확인** — `npx next build`, 로컬 `tayou-prod`에서 인덕원 → 4호선 상행 노선 보기: 열차가 출발 후 다음 역 쪽으로 1초마다 움직이고, 85%에서 멈췄다가 진입 정보가 오면 역으로 이동하는지 1~2분 지켜봄(스크린샷 2장: 출발 직후, 30초 뒤). 2호선(순환), 5호선(갈림길)도 열어서 오류 없는지.
- [ ] **Step 3: 커밋** — `subway: line sheet with trains moving between stations`

### Task 4: 문서

**Files:**
- Modify: `docs/PROJECT_SUMMARY.md` 8장(출시 때 할 일) (§2 지하철 live: 출시 때 노선 보기 데이터 출처를 `/api/subway/line`에서 `live/` WebSocket으로 바꾸기, 수집기가 `Times` 학습값도 보내기)

- [ ] **Step 1: 문서 수정 후 커밋** — `docs: line sheet moves to live/ at launch`
- [ ] **Step 2: 배포는 사용자 승인 후** main 푸시만.

## 나중에 (이번 범위 밖)

- 기존 방향 카드의 5역 트랙도 같은 위치 데이터로 움직이게(지금은 도착 API의 남은 역 수).
- 도착 "N분"을 위치 + 구간 시간으로 계산(지하철 live의 `eta`, 학습값). 비교 측정 결과를 보고 결정.
