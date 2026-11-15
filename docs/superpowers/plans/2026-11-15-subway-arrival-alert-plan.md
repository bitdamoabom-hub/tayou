# 지하철 도착 알림 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 지하철 방향 카드의 ＋ 알림으로 "N정거장 전" 또는 "걸어서 N분" 도착 푸시를 정해 둔 요일·시간대에 받는다.

**Architecture:** 막차 계획(2026-11-15-subway-last-alert-plan.md)이 만든 `subway_alerts`·API·시트·워커 `subwayRound` 위에 arrival 분기만 더한다. 판정은 순수 함수 `decideSubwayArrival`, 워커는 역(api 이름)마다 실시간 API 1회 호출로 그 역의 알림을 모두 판정하고 `subway_polls`로 다음 확인 시각을 미룬다. 기능 플래그가 꺼져 있으면 화면에 안 보이고 워커도 호출하지 않는다.

**Tech Stack:** 막차 계획과 같음.

**Spec:** docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md (§5, §7, §8)

**Depends on:** 막차 계획 Task 1–7 완료(테이블, `SubwayAlertRow`, `isSubwayDue`, `parseSubwayAlertInput`의 arrival 검증, `SubwayAlertSheet`, `subwayRound`).

## Global Constraints
- 화면 플래그 `NEXT_PUBLIC_SUBWAY_ALERTS=1`, 워커 플래그 `SUBWAY_ALERTS=1`. 둘 다 꺼져 있는 게 기본.
- 실시간 API는 화면과 같은 카운터 `seoul_subway_arrival`을 쓰고, 워커는 `SUBWAY_WORKER_LIMIT = 950`까지만 예약한다 (화면은 기존 900).
- threshold 2..8(기본 3) 또는 leadMin 1..30 중 하나.
- 이미 도착 중인 열차(`secondsLeft ≤ 30` 또는 도착 메시지)는 고르지 않는다.
- 커밋 메시지 끝: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. 하루 1000회 키: 알림 하나가 출퇴근 1시간을 매분 확인하면 60회. 다음 확인 간격(`nextIntervalMin`)이 실제로 늘어나는지, 한도 950에서 멈추는지.
2. 같은 역 여러 알림·여러 사용자: 역당 한 번만 호출.
3. 환승역(api 이름 여러 개, `API_NAME_SEP`): 알림의 노선이 들어 있는 이름만 호출.
4. 플래그 꺼짐: 기존 지하철 알림(막차)만 돌고 실시간 호출 0회.
5. 실시간 응답에 그 방향 열차가 없을 때(새벽, 운행 종료): 알림 안 보내고 간격 최대로.

---

### Task 1: 도착 판정 순수 함수

**Files:**
- Modify: `lib/subway-alert-logic.ts`
- Test: `tests/subway-alert-logic.test.ts`

**Interfaces:**
- Consumes: `SubwayAlertRow`(막차 계획 Task 2), `SubwayLine`·`SubwayTrain`·`secondsLeft`(lib/subway.ts), `nextIntervalMin`·`Decision`(lib/alert-logic.ts), `SUBWAY_PER_STOP_SEC`.
- Produces: `decideSubwayArrival(a: SubwayAlertRow, lines: SubwayLine[] | null, nowMs: number): Decision & { nextMin: number }` — 같은 lineId·updn 방향의 열차 중 도착 중이 아닌 첫 열차를 보고:
  - threshold: 남은 정거장 ≤ threshold → `🚇 {노선} {heading}방면 열차가 {n}정거장 전이에요 ({m}분)\n{stationTitle(name)}`.
  - leadMin: `lead*60 − 60 ≤ sec ≤ lead*60 + 120` → `🚇 지금 나가면 딱 맞아요 · {노선} {m}분 뒤 도착\n{stationTitle(name)} · {heading} 방면`.
  - 아니면 `{ notify: false, nextMin: nextIntervalMin(…) }`; 방향 열차 없음 → nextMin 10.

- [ ] **Step 1: 실패하는 테스트**: 픽스처 `lines`(강남 2호선 내선, 열차 3대: 도착 중 20초, 2정거장 240초, 5정거장 600초).
  - threshold 3 → notify, 메시지에 `2정거장 전`, 도착 중 열차는 건너뜀.
  - threshold 1 → notify false, nextMin ≥ 1.
  - leadMin 4(240초) → notify, `4분 뒤 도착`; leadMin 8(480초, 범위 420–600 안에 600초 열차) → notify; leadMin 15 → false.
  - 다른 방향(외선)만 있는 lines → false, nextMin 10. `lines = null`(API 실패) → false, nextMin 2.
- [ ] **Step 2:** `node --test tests/subway-alert-logic.test.ts` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test` PASS.
- [ ] **Step 5: 커밋** `subway: arrival decision`

### Task 2: 워커 도착 분기

**Files:**
- Modify: `worker/src/subway.ts`, `lib/db.ts` (`SUBWAY_WORKER_LIMIT = 950`), `scripts/run-worker-once.ts`

**Interfaces:**
- Consumes: Task 1, `fetchSubwayArrivals`(app/api/subway/arrivals에서 쓰는 lib 함수), `mergeLines`, `countCall`, `subway_polls`.
- Produces: `subwayRound` 안의 arrival 처리. 외부 시그니처 변화 없음.

- [ ] **Step 1:** `env.SUBWAY_ALERTS !== '1'`이면 arrival 알림을 조회조차 하지 않는다.
- [ ] **Step 2:** due arrival 알림 중 `subway_polls.next_check_at ≤ now`(없으면 due)인 역만 → 역별로 알림 노선에 해당하는 api 이름만 고름 → `countCall(sql, 'seoul_subway_arrival', n)`(늘어난 합계를 돌려줌)이 `SUBWAY_WORKER_LIMIT`을 넘으면 그 역 건너뜀(버스 라운드의 `WORKER_LIMIT` 비교와 같은 방식) → 호출·`mergeLines` → 알림마다 `decideSubwayArrival` → 발송·`last_notified_on = 운행일` → 역의 next_check_at = now + min(nextMin). 하위 요청 예산은 버스 라운드와 같은 방식.
- [ ] **Step 3:** `npx tsc --noEmit -p .`, `npm test` PASS. `SUBWAY_ALERTS` 없이 `npm run worker-once -- --subway` → 로그에 `arrival skipped (flag off)`, `api_usage` 변화 없음.
- [ ] **Step 4: 커밋** `worker: subway arrival alerts behind SUBWAY_ALERTS`

### Task 3: ＋ 알림 시트

**Files:**
- Modify: `components/SubwayAlertSheet.tsx` (kind 'arrival' 폼), `components/Subway.tsx` (＋ 알림 버튼), `lib/alerts-client.ts`

**Interfaces:**
- Consumes: `SubwayAlertSheet` props(막차 계획 Task 6), `WhenField`/`When`(components/WhenField.tsx)의 threshold·leadMin 부분, `DAYS`, POST `/api/subway/alerts`.

- [ ] **Step 1:** `process.env.NEXT_PUBLIC_SUBWAY_ALERTS === '1'`일 때만 방향 카드에 `＋ 알림`.
- [ ] **Step 2:** 시트 kind 'arrival': "N정거장 전"(2..8, 기본 3) / "걸어서 N분"(walkMin 있으면 기본값으로) 선택, 요일(기본 월–금), 시간대(기본 07:30–09:00), 공휴일 쉬기(기본 켬). 버스 AlertForm의 When 컴포넌트를 재사용할 수 있으면 그대로, 정거장 범위만 2..8로 넘긴다.
- [ ] **Step 3:** 알림 목록 문구 `subwayWhenText`가 arrival을 보여 주는지 확인(막차 계획에서 이미 구현).
- [ ] **Step 4:** `npm run build` 통과. 로컬 `.env.local`에 플래그 켜고 강남 카드에 ＋ 알림이 보이는지, 끄면 안 보이는지 브라우저 확인.
- [ ] **Step 5: 커밋** `subway: arrival alert form behind NEXT_PUBLIC_SUBWAY_ALERTS`

### Task 4: 켜기 (사용자 확인 후)
- [ ] 워커 `SUBWAY_ALERTS=1`(wrangler.toml vars) 후 deploy, Vercel에 `NEXT_PUBLIC_SUBWAY_ALERTS=1` 후 재배포.
- [ ] 다음 날 `api_usage`의 `seoul_subway_arrival` 하루 합계 확인. 800을 넘으면 키 증량 신청 전까지 알림 수 제한을 낮춘다.

## 사용자 결정 (2026-11-15): 무료 1개, 유료는 나중에
- 테스트 동안 지하철 **도착** 알림은 사용자당 1개 (`MAX_SUBWAY_ARRIVAL_ALERTS`, `lib/subway-alert-input.ts`). 막차 알림은 시간표 캐시라 따로 세지 않고 전체 10개 안.
- 유료 플랜이 생기면 이 개수를 사용자별로 늘린다 (사업 아이템 후보). 그때 필요한 것: users에 플랜 칸, `subwayAlertLimit`에 플랜별 한도.
- 실시간 키 활용사례 승인 전에는 플래그를 켜지 않는다. 승인 뒤 켜고, 1,000회를 넘겨도 오류가 없는지 `api_usage`로 확인.
- 다음 병목: Worker 무료 플랜 한 번 실행에 외부 요청 50개 → 1분에 역 10곳 (`MAX_STATIONS`). 사용자가 많아지면 Workers 유료($5/월, 요청 1,000개)로.
