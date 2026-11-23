# 퇴근 루틴을 출근 반대로 채우기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

상태: **구현 완료, 배포 전** (11-23). 배포 전에 DB 037 운영 적용 필요.

**Goal:** 루틴 만들기 퇴근 ①("어디서 타세요?") 맨 위에 **"출근 반대로 채우기"** 카드를 두고, 누르면 출근 구간을 뒤집은 퇴근 구간(타는 곳·노선/방면·갈아타기·목적지)이 채워진다. 이를 위해 갈아타지 않는 구간에도 **목적지("어디까지 가요?")**를 받는다.

**Architecture:** 구간의 끝을 저장한다. 갈아타면 `transfer.dest`(이미 있음), 바로 가면 새 `routines.dest` jsonb `{name, seq}`(DB 037). 뒤집기는 순수 함수(`lib/routine-reverse.ts`)가 한다. 지하철은 같은 역·같은 노선에서 방향만 바꾸고, 버스는 같은 노선의 정류장 목록(좌표 있음)에서 "출근 끝 근처에서 타서 출근 시작 근처에서 내리는" 순번이 맞는 쌍을 찾는다. 빌더는 출근 초안에서 탄 차들을 뽑아, 필요한 노선 정류장만 불러 뒤집은 초안을 만들고 카드로 보여준다.

**Tech Stack:** Next.js(app router) + React 클라이언트, postgres.js, `node --test`, tsc.

**Spec:** 사용자 요청(11-23, 퇴근 ① 스크린샷): "퇴근은 출근의 반대니까 등록한 루틴 반대로 찾아주는 게 빠르지 않을까?". 합의한 안(같은 날 제안): ① 바로 가는 구간도 "어디까지 가요?"(건너뛰기 가능), ② 퇴근 첫 화면 "출근 반대로 채우기" 카드, ③ 지하철은 방향만 반대, 버스는 같은 노선 정류장 목록으로 반대편 찾기, 못 찾으면 카드 숨김, 퇴근 걷는 시간은 기본 5분.

## Global Constraints

- 문구·답장은 한국어, 해요체.
- 커밋 금지: `next-env.d.ts`, `.claude/`, `docs/brand/*.png`, `docs/superpowers/specs/2026-11-23-transfer-routing-design.md`.
- push = 운영 배포, 사용자 허락 뒤에만. **DB 037은 운영 적용도 허락 뒤**(배포 전에 적용해야 함: 새 코드가 `r.dest`를 읽음).
- 도착 API 신선도는 건드리지 않음. 새 외부 API 호출 없음(노선 정류장 `/api/routes/{id}/stops`, 역 검색만).
- 새 의존성 없음. 한글 들어간 파일 수정은 Edit/Write 또는 스크래치패드 python 스크립트로.

## Review Focus

1. **출근에 끝이 없음**(예전 루틴, 목적지 건너뜀): 카드가 안 보이고, 지금처럼 직접 고름 → Task 4 `goRides` null 테스트.
2. **버스가 반대로 안 다니는 노선**(일방통행 구간, 출근 끝 300m 안에 타는 곳이 없음): 카드 숨김, 에러 없음 → Task 4 `reverseBusRide` null 테스트, Task 5 카드 조건.
3. **왕복이 한 순번으로 이어진 노선**(출근이 seq 3→12, 반대편 정류장이 seq 50대): 퇴근은 seq 50대에서 타서 시작 근처의 더 큰 seq에서 내려야 함(타는 곳 seq < 내리는 곳 seq) → Task 4 테스트.
4. **퇴근 구간이 이미 채워짐**(수정 모드, 또는 직접 고른 뒤 ①로 돌아옴): 카드가 덮어쓰지 않음 → Task 5 카드는 `drafts.back.place == null`일 때만.
5. **2호선 순환·섞인 환승**(버스→지하철 등): 각 차를 따로 뒤집음, 내선↔외선 → Task 4 `oppositeUpdn` 테스트, Task 5 브라우저 확인.

---

## 화면

- ④ "갈아타요?"에서 **"아니요, 바로 가요"** → 끝나지 않고 **"어디까지 가요?"**(그 차의 목적지, "정하지 않을래요" 가능) → 그다음 다음 구간/저장. 리드: "정해 두면 탔어요를 누를 때 내릴 곳을 미리 골라 두고, 퇴근길을 반대로 채워 드려요". 진행 표시 "갈아타기 n/5"는 갈아탈 때만.
- 퇴근 ① 맨 위 카드(퇴근 초안이 비어 있고 뒤집기 성공했을 때만):
  `🔁 출근 반대로 채우기` / 요약 한 줄: `가양에서 9호선 신도림 방면 → 당산에서 갈아타기 → 2호선 → 신도림까지` / 버튼 "이대로 채우기".
  누르면 퇴근 초안(타는 곳, 노선, 걷기 5분 유지, 갈아타기, 목적지)을 채우고 ④의 마지막 페이지(갈아타면 '걸어서 몇 분', 바로 가면 '어디까지 가요?')로 바로 감 → "설정 완료". 시간(퇴근 ⓪)은 이미 지나온 상태.
  불러오는 동안은 카드 자리에 스켈레톤 없이 그냥 안 보임(즐겨찾기 목록은 그대로).

## 파일

- `db/037-routine-dest.sql` (신규) — `alter table routines add column if not exists dest jsonb;`
- `lib/routine-transfer.ts` — `parseLegDest`, `rideDests`가 `dest`도 봄
- `lib/routine-set.ts` — `Leg.dest`, `SetLeg.dest`, `parseLeg`
- `lib/routine-save.ts` — insert에 `dest`
- `app/api/routines/sets/route.ts`, `app/api/routines/route.ts` — select에 `r.dest`
- `lib/routine.ts` — `Routine.dest`
- `lib/routine-reverse.ts` (신규) — 뒤집기 순수 함수
- `components/RoutineBuilder.tsx` — 바로 가는 구간 목적지, 반대로 채우기 카드
- `app/globals.css` — `.rb-rev` 카드 몇 줄
- 테스트: `tests/routine-transfer.test.ts`, `tests/routine-set.test.ts`, `tests/routine-reverse.test.ts`(신규)
- `docs/PROJECT_SUMMARY.md` — 3-40에 단락

---

### Task 1: 바로 가는 구간의 목적지 저장 (`routines.dest`)

**Files:** Create `db/037-routine-dest.sql`; Modify `lib/routine-transfer.ts`, `lib/routine-set.ts`, `lib/routine-save.ts`, `app/api/routines/sets/route.ts`, `app/api/routines/route.ts`, `lib/routine.ts`; Test `tests/routine-transfer.test.ts`, `tests/routine-set.test.ts`

**Interfaces:**
- Produces: `export type LegDest = { name: string; seq: number | null }` (lib/routine-transfer.ts; `Transfer['dest']`도 이 타입으로 바꿈)
- `export function parseLegDest(v: any, first: { kind: 'bus'; staOrder: number } | { kind: 'subway'; name: string }): { ok: true; value: LegDest | null } | { ok: false; error: string }` — null/undefined → null. 이름 1~40자, 버스면 `staOrder < seq <= 999` 정수, 지하철이면 seq null이고 타는 역과 다른 이름. 틀리면 `'내릴 곳을 다시 골라 주세요.'`.
- `Leg`에 `dest: LegDest | null` — **transfer가 있으면 항상 null**(끝은 `transfer.dest`). `SetLeg`, `Routine`에 `dest?: LegDest | null`.
- DB: `routines.dest jsonb` null 허용. GET `/api/routines/sets`, `/api/routines`가 `r.dest`를 돌려줌.

- [ ] **Step 1: 실패하는 테스트** — `tests/routine-transfer.test.ts`:
  - `parseLegDest({ name: '목동역', seq: 31 }, { kind: 'bus', staOrder: 3 })` → `{ ok: true, value: { name: '목동역', seq: 31 } }`
  - `parseLegDest(null, …)` → `{ ok: true, value: null }`
  - 거부: 버스 `seq: 3`(타는 곳과 같음), `seq: 2`, `seq: 1000`, `seq: null`, `name: ''`; 지하철 `{ name: '신도림', seq: null }`(타는 역 = 신도림), `{ name: '시청', seq: 5 }`
  `tests/routine-set.test.ts`: `parseRoutineSet`에 go 버스 구간 + `dest: { name: 'x', seq: 40 }`(staOrder 3) → `value.go.dest`가 그 값; 같은 구간에 `transfer`도 있으면 `value.go.dest === null`; 나쁜 dest면 `ok: false`.
- [ ] **Step 2: 실패 확인** — `npm test` → 새 테스트 FAIL
- [ ] **Step 3: 구현** — `parseLegDest`(parseTransfer의 dest 검사와 같은 규칙, 버스만 staOrder 아래 거부 추가), `parseLeg`에서 transfer 다음에 호출, `insertSet` insert 컬럼에 `dest`(`sql.json` 또는 null), 두 GET select에 `r.dest`. 037 파일은 036과 같은 형식 한 줄.
- [ ] **Step 4: 통과 확인** — `npm test` PASS, `npx tsc --noEmit` 에러 없음. **운영 DB에는 아직 적용하지 않음**(배포 때 허락 받고).
- [ ] **Step 5: 커밋** — "루틴: 바로 가는 구간의 목적지(routines.dest, DB 037) 저장·검사"

### Task 2: 탔어요가 바로 가는 루틴의 목적지도 고름

**Files:** Modify `lib/routine-transfer.ts` (`rideDests`); Test `tests/routine-transfer.test.ts`

**Interfaces:** Consumes Task 1 `Routine.dest`. `rideDests`의 routine 타입에 `dest?: LegDest | null` 추가. 순서: 갈아탄 차의 dest → 첫 차의 transfer.off → **첫 차의 r.dest(갈아타지 않을 때)**.

- [ ] **Step 1: 실패하는 테스트** — `rideDests([{ transfer: null, dest: { name: '목동역', seq: 31 }, routeId: '500' }], { kind: 'bus', routeId: '500' })` → `[{ name: '목동역', seq: 31 }]`; routeId '200'이면 `[]`; 지하철 `lineId`+`updn` 같을 때만.
- [ ] **Step 2: 실패 확인** — `npm test` FAIL
- [ ] **Step 3: 구현** — 첫 차가 맞고 transfer 없으면 `r.dest`를 후보에 추가(중복 제거 그대로).
- [ ] **Step 4: 통과 확인** — `npm test` PASS
- [ ] **Step 5: 커밋** — "탔어요: 바로 가는 루틴의 목적지도 미리 고름"

### Task 3: "아니요, 바로 가요" 뒤에 "어디까지 가요?"

**Files:** Modify `lib/routine-transfer.ts` (작은 단계 함수), `components/RoutineBuilder.tsx`; Test `tests/routine-transfer.test.ts`

**Interfaces:**
- 바뀌는 시그니처: `xferNext(s, on)`: `('ask', false)` → `'dest'`, `('dest', false)` → `null`. `xferPrev(s: XferStep, on: boolean)`: `('dest', false)` → `'ask'`. `xferStart(on, fromEnd)`: `(false, true)` → `'dest'`. `canNext` 그대로. `xferNo`는 그대로(빌더가 `on`일 때만 "n/5" 표시).
- 빌더 `Draft`에 `dest: LegDest | null`(`START`는 null), `body(d)`에 `dest: d.xfer.on ? null : d.dest`, `draftOf`가 `l.dest ?? null`.
- `useDests(place: Place | null, what: What | null, on: boolean)`로 일반화 — 갈아탈 때는 `(x.place, x.what, …)`, 바로 갈 때는 `(d.place, d.what, …)`. 버스는 지금처럼 타는 곳 순번 뒤 정류장(첫 차는 `findMySeq(stops, d.place.f.id, d.what.a.staOrder)`), 지하철은 `ride-stops`.

- [ ] **Step 1: 실패하는 테스트** — 기존 작은 단계 테스트를 고쳐서: `xferNext('ask', false) === 'dest'`, `xferNext('dest', false) === null`, `xferNext('dest', true) === 'walk'`, `xferPrev('dest', false) === 'ask'`, `xferPrev('dest', true) === 'what'`, `xferStart(false, true) === 'dest'`.
- [ ] **Step 2: 실패 확인** — `npm test` FAIL
- [ ] **Step 3: 함수 구현** — on이 false면 순서가 `['ask', 'dest']`.
- [ ] **Step 4: 빌더** — "아니요" 버튼: `setX({ on: false }); setSub('dest')`(구간을 바로 끝내지 않음). dest 페이지는 `x.on`에 따라 갈아탄 차(`x.dest`/`pickDest`, 지금 그대로) 또는 첫 차(`d.dest`/새 `pickEnd(o: OffItem | null)`). `pickEnd`는 `set({ dest })` 뒤 출근이면 `leaveLeg()`(퇴근 ⓪으로, "아니요"와 같은 규칙), 퇴근이면 머무름(버튼이 "설정 완료" — 칩을 눌러 저장되지 않게, 지난 판정과 같음). 첫 차 dest 페이지 헤더 `<b>{which({ ...d, xfer: NO_XFER })}</b><small>{d.place.f.name}에서 타고 가는 곳</small>`, 리드 위 "화면" 문구. 저장된 dest가 목록에 없으면 지금처럼 눌린 줄 하나. `leaving`·버튼 글씨는 `xferNext`로 계산되므로 따로 고칠 것 없음. 첫 차를 바꾸면(`pickPlace`, ③ 차 선택) `dest: null`.
- [ ] **Step 5: 확인** — `npx tsc --noEmit`, `npm test` PASS. 브라우저(로컬, 가짜 fetch): 출근 "아니요" → "어디까지 가요?"에 그 노선 다음 정류장 → 고르고 다음 → 퇴근 ⓪. 저장 본문 `go.dest` 있음, 갈아타는 구간은 `dest: null`.
- [ ] **Step 6: 커밋** — "루틴: 바로 가는 구간도 어디까지 가는지 고르기"

### Task 4: 뒤집기 순수 함수 (`lib/routine-reverse.ts`)

**Files:** Create `lib/routine-reverse.ts`, `tests/routine-reverse.test.ts`

**Interfaces:**
- `export const oppositeUpdn = (u: string) => ({ 상행: '하행', 하행: '상행', 내선: '외선', 외선: '내선' } as Record<string, string>)[u] ?? null`
- `export type GoRide = { kind: 'bus'; region: 'gg' | 'seoul'; routeId: string; routeName: string; from: { id: string; seq: number | null }; to: LegDest } | { kind: 'subway'; lineId: string; updn: string; from: string; to: string }` — 출근에서 탄 차 하나(어디서 타서 어디서 내렸나). 버스 `from.seq`가 null이면 Task 5가 정류장 목록에서 찾음.
- `export function goRides(d: { place; what; dest; xfer: { on; off; place; what; dest } }): GoRide[] | null` — 첫 차(끝 = 갈아타면 `xfer.off`, 아니면 `dest`), 갈아타면 둘째 차(시작 = `xfer.place`, 끝 = `xfer.dest`). 끝이 하나라도 없으면 null. 버스 첫 차 `from.seq = what.a.staOrder ?? null`, 둘째 차 `null`. (타입은 빌더의 Place/What을 그대로 쓰지 않도록 필요한 필드만 받는 구조 타입으로.)
- `export function reverseBusRide(stops: RouteStop[], from: number, to: number, maxM = 300): { board: RouteStop; off: RouteStop } | null` — `F = stops[seq=from]`, `T = stops[seq=to]`. 후보 b: T에서 maxM 안, a: F에서 maxM 안, `b.seq < a.seq`. 점수 `distM(b,T) + distM(a,F)` 작은 것, 같으면 `a.seq - b.seq` 작은 것. 없으면 null. 좌표는 `{ lng: s.x, lat: s.y }`로 `distM`.
- `export const reverseSubwayRide = (r: GoRide & { kind: 'subway' }) => { const updn = oppositeUpdn(r.updn); return updn ? { board: r.to, lineId: r.lineId, updn, heading: r.from, off: r.from } : null; }` — heading은 표시용(알림 판정은 lineId+updn, 확인함: Worker는 heading을 메시지에만 씀).

- [ ] **Step 1: 실패하는 테스트** (`tests/routine-reverse.test.ts`)
  - `oppositeUpdn`: 상행↔하행, 내선↔외선, 'x' → null.
  - `reverseBusRide`: 직선 왕복 노선 픽스처(가는 길 seq 1~5 경도 127.00→127.04, 오는 길 seq 6~10 같은 위도에서 반대편으로 30m 떨어져 127.04→127.00). `reverseBusRide(stops, 1, 4)` → `board.seq === 7`(seq 4 맞은편), `off.seq === 10`(seq 1 맞은편).
  - 출근 끝 근처에 더 뒤 순번이 없음(오는 길이 다른 길로 500m 떨어짐) → null.
  - `b.seq < a.seq`를 지킴: 출근 끝 맞은편이 시작 맞은편보다 순번이 크면(가짜 데이터) null.
  - `goRides`: 끝 없는 초안 → null; 바로 가는 버스 → 1개; 버스→지하철 갈아타기 → 2개, 둘째는 `{ kind: 'subway', from: 갈아탄 역, to: dest.name }`.
  - `reverseSubwayRide({ … from: '신도림', to: '당산', updn: '외선' })` → `{ board: '당산', updn: '내선', heading: '신도림', off: '신도림' }`.
- [ ] **Step 2: 실패 확인** — `node --test tests/routine-reverse.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3: 구현** — 위 시그니처. 이중 루프(정류장 수백 개라 충분).
- [ ] **Step 4: 통과 확인** — `npm test` PASS, `npx tsc --noEmit`
- [ ] **Step 5: 커밋** — "루틴: 출근 구간 뒤집기 함수 (지하철 방향 반대, 버스 같은 노선 반대편)"

### Task 5: 퇴근 ① "출근 반대로 채우기" 카드

**Files:** Modify `components/RoutineBuilder.tsx`, `app/globals.css`

**Interfaces:** Consumes Task 3 `Draft.dest`, Task 4 `goRides`, `reverseBusRide`, `reverseSubwayRide`; 기존 `findMySeq`, `Place`, `What`, `Xfer`.
- 새 훅 `useReverse(go: Draft, on: boolean): { text: string; back: Pick<Draft, 'place' | 'what' | 'dest' | 'xfer'> } | null` — `on = leg === 'back' && step === 1 && !drafts.back.place`.
  1. `goRides(go)` null → null.
  2. 버스 차마다 `/api/routes/{routeId}/stops` 한 번(같은 노선 두 번이면 한 번). `from.seq` null이면 `to.seq`보다 작은 순번 중 `from.id`인 정류장의 가장 큰 seq. `reverseBusRide(stops, from, to.seq)`; null이면 훅 결과 null.
  3. 지하철 차는 `reverseSubwayRide`; null이면 null.
  4. 퇴근은 **역순**: 뒤집은 마지막 차가 퇴근 첫 차, 뒤집은 첫 차가 퇴근 둘째 차.
     - 첫 차 place/what: 버스 `{ kind: 'bus', f: { region, id: board.id, name: board.name } as Favorite }`, `{ kind: 'bus', a: { routeId: Number(routeId), routeName, staOrder: board.seq } as Arrival }`; 지하철 `{ kind: 'subway', f: { name: board } as SubwayFav }`, `{ kind: 'subway', lineId, updn, heading, label: \`${LINES[lineId].name} ${heading} 방면\` }`.
     - 차가 둘이면 `xfer = { on: true, off: 첫 차에서 내리는 곳(버스 { name, seq, lng: x, lat: y }; 지하철은 /api/subway/stations/search로 좌표), place/what = 둘째 차의 타는 곳·노선, dest = 둘째 차 내리는 곳(버스 { name, seq }, 지하철 { name, seq: null }), walk: go.xfer.walk }`, `dest: null`.
     - 하나면 `xfer = NO_XFER`, `dest = 내리는 곳`.
  5. `text` = `${첫 차 타는 곳}에서 ${노선/방면}` + (갈아타면 ` → ${off}에서 갈아타기 → ${둘째 노선/방면}`) + ` → ${끝}까지`.
  - 실패(fetch 에러 포함)는 null — 카드가 안 보일 뿐.
- 카드: 퇴근 ①의 즐겨찾기 목록 위. `<div className="rb-card rb-rev">` 아이콘 `Repeat`(lucide), `<b>출근 반대로 채우기</b>`, `<small>{text}</small>`, 버튼 "이대로 채우기" → `set(rev.back)`(걷기 `walk`는 그대로 5분), `setStep(3)`, `setSub(xferStart(rev.back.xfer.on, true))`.
- CSS: `.rb-rev { border-color: var(--accent); background: var(--accent-soft); }`, `.rb-rev small { display: block; margin-top: 4px; line-height: 1.5; }`, 버튼은 기존 `.btn` 작은 크기.

- [ ] **Step 1: 구현** (위 인터페이스대로; 순수 부분은 Task 4가 테스트함)
- [ ] **Step 2: 확인** — `npx tsc --noEmit`, `npm test` PASS. 브라우저(로컬 3000, 가짜 fetch로 로그인·즐겨찾기, 실제 노선·역 API):
  1. 출근 지하철 신도림 2호선 문래 방면 → 당산에서 9호선 선유도 방면 → 가양까지 → 퇴근 ①에 카드 "가양에서 9호선 … 방면 → 당산에서 갈아타기 → 2호선 신도림 방면 → 신도림까지". 누르면 '걸어서 몇 분' 페이지, 설정 완료 본문 `back`: 첫 차 가양 9호선 반대 updn, transfer off 당산, next 2호선 반대 updn, dest 신도림.
  2. 출근 버스 신도림역 503번 바로 가기, 목적지 정함 → 퇴근 카드의 타는 곳이 반대편 정류장(다른 id), 저장 본문 staOrder < dest seq.
  3. 출근 목적지 건너뜀 → 카드 없음.
  4. 카드 누른 뒤 ①로 돌아오면 카드 없음(이미 채워짐).
  5. 휴대폰 폭(375px) 가로 스크롤 없음.
- [ ] **Step 3: 커밋** — "루틴: 퇴근 첫 화면에 출근 반대로 채우기"

### Task 6: 문서

- [ ] `docs/PROJECT_SUMMARY.md` 3-40에 단락: 바로 가는 구간도 목적지(`routines.dest`, DB 037), 퇴근 ① "출근 반대로 채우기"(`lib/routine-reverse.ts`: 지하철 방향 반대, 버스 같은 노선에서 순번 맞는 반대편 300m 안), 못 찾으면 카드 없음. 남은 할 일에 "배포 전 DB 037 운영 적용".
- [ ] 커밋 — "문서: 퇴근 루틴 반대로 채우기"

---

## 하지 않는 것

- 퇴근 ⓪ 시간 자동 제안(출근 시간 + 몇 시간) — 요청 밖.
- 저장된 세트(수정 모드)에서 퇴근을 다시 뒤집기 버튼 — 퇴근 초안이 비어 있을 때만 카드.
- 버스 반대편을 노선이 다른 버스까지 넓혀 찾기 — 같은 노선만.
- 지하철 heading을 실시간 도착 정보로 맞추기 — 반대 방향의 끝 쪽 역 이름("신도림 방면")으로 표시만.
