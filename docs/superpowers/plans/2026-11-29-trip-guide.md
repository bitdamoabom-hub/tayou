# 길찾기 단계별 안내 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 길찾기 카드에서 「안내 시작」을 누르면 지금 할 일 하나만 크게 보여 주고 GPS로 다음 단계로 넘어가는 안내 화면(모두), 그리고 탔어요로 켠 하차 알림에 다음 탈 차를 붙이기(구독자만).

**Architecture:** 단계 목록·도착 판정·문 번호 고르기·갈아탈 차 만들기는 순수 함수(`lib/trip-guide.ts`)로 두고 테스트한다. 화면은 새 컴포넌트 `components/TripGuide.tsx`가 TripSheet의 단계 화면 자리에 들어간다. 구독자 하차 알림은 출퇴근 루틴이 쓰는 `rides.transfer` 칸과 Worker(`worker/src/transfer.ts`)를 그대로 쓰고, 서버의 탔어요 API가 구독자일 때만 화면이 보낸 transfer를 저장한다.

**Tech Stack:** Next.js 16 (App Router, `node_modules/next/dist/docs/` 먼저), React, TypeScript, `node --test`, postgres(`getSql`), Cloudflare Worker(바꾸지 않음).

**Spec:** `docs/superpowers/specs/2026-11-29-trip-guide-design.md`

## Global Constraints
- 새 외부 API 없음. 안내 화면이 새로 부르는 것은 지하철→지하철 갈아타기 역마다 `/api/subway/fast?name=` 한 번뿐 (DB 정적 자료, CDN 하루 캐시. 아래 Ruling).
- GPS(`watchPosition`)는 안내 화면이 열려 있는 동안만. 닫으면 `clearWatch`. GPS 위치를 `useTrip`의 `from`에 넣지 않는다 (넣으면 경로를 다시 찾는다).
- 자동 넘기기 반경: 버스 정류장·도착지 50 m, 지하철역 150 m. `accuracy`가 반경보다 크면 자동으로 넘기지 않는다.
- GPS가 없거나 거부돼도 「다음 단계」「이전」 버튼만으로 끝까지 간다.
- 갈아탈 차(transfer)는 실제 구독(`planOf(...).plan === 'paid'`)일 때만 저장. 출시 스위치 `limitPlan`은 쓰지 않는다.
- 경로를 벗어나도 다시 찾지 않는다. 걷는 길 회전 안내 없음.
- 문구 4개 언어(ko·en·zh·ja), 영어는 `_one` 단수형 규칙을 따른다 (`lib/i18n/dict/*.ts`의 기존 예).
- push(main) = 배포. 계획 실행 중 push 금지.

**Ruling (계획 작성 시):** 스펙은 "새 호출 없음"과 "빠른 환승 문 번호(`/api/subway/fast`)"를 함께 요구한다. 문 번호는 그 API로만 알 수 있으므로, 외부 API를 부르지 않는 CDN 캐시 호출 한 번(지하철→지하철 갈아타기 역마다)은 허용한다. 틀리면: 안내 화면이 역마다 요청 1번을 더 쓴다.

## Review Focus
1. 같은 정류장에서 바로 갈아타기(`walkAfter` 0): 걷기 단계가 0분으로 끼지 않고 건너뛴다. → Task 1 테스트.
2. GPS 정확도가 나쁜 위치(예: accuracy 300 m)가 정류장 근처로 찍힐 때 단계를 건너뛰지 않는다. → Task 1 테스트.
3. 빠른 환승 자료에 방향이 두 개라 문이 둘 이상일 때 틀린 문을 보여 주지 않는다 (아무것도 안 보여 줌). → Task 1 테스트.
4. 무료 사용자가 화면을 고쳐 transfer를 보내도 저장되지 않는다. 내릴 곳이 다른 transfer도 저장되지 않는다. → Task 2 테스트.
5. 바로 가는 길(1번 타기) 카드로 안내를 시작해도 끝까지 간다 (transfer 없음). → Task 1 테스트, Task 3 화면 확인.

---

### Task 1: 안내 단계 계산 (`lib/trip-guide.ts`)

**Files:**
- Create: `lib/trip-guide.ts`
- Test: `tests/trip-guide.test.ts`

**Interfaces:**
- Consumes: `TripOption` (`lib/trip-options.ts`), `Place` (`lib/attractions.ts`), `TripLeg`·`Trip` (`lib/transit-trips.ts`), `DirectOption` (`lib/direct-route.ts`), `distM` (`lib/geo.ts`), `FastTransfer` (`lib/fast-info.ts`; `/api/subway/fast`의 transfers 행 = `Omit<FastTransfer, 'stn'>`, 아래에서 `TransferRow`라 부름).
- Produces:
  ```ts
  export type GuidePoint = { name: string; lng: number; lat: number; station: boolean }; // station: 지하철역 → 반경 150 m
  export type GuideStep =
    | { kind: 'walk'; to: GuidePoint; sec: number; next: number | null }   // next: 다음 타기 단계의 ride 번호, 마지막 걷기는 null
    | { kind: 'board'; ride: number }                                       // ride: o.rides 의 번호
    | { kind: 'ride'; ride: number; off: GuidePoint }
    | { kind: 'end'; to: GuidePoint };
  export function guideSteps(o: TripOption, to: Place): GuideStep[];
  export const radiusOf: (p: GuidePoint) => number;                          // 50 | 150
  export function arrivedAt(step: GuideStep, pos: { lng: number; lat: number; accuracy: number }): boolean;
  export function transferDoor(rows: TransferRow[], fromLine: string, toLine: string, toNext: string): { car: number; door: number } | null;
  ```
- `guideSteps` 순서: 처음 걷기(목표 = 첫 타는 곳) → 타기마다 `board`, `ride`, 그 뒤 걷기(목표 = 다음 타는 곳, 마지막이면 도착지) → `end`. `sec`가 0인 걷기는 넣지 않는다. 타는 곳 위치: 버스 `board`에는 좌표가 없으므로 이전 다리의 `off`(같은 정류장 근처) 또는 처음이면 `path[0]`을 쓴다 (`TripLeg.path`·`DirectOption.path`의 첫 점 = 타는 곳).
- `arrivedAt`: `walk`·`ride`만 판정(`walk` = `to`, `ride` = `off`), 나머지는 false. `accuracy > radiusOf(p)`면 false, `distM(pos, p) <= radiusOf(p)`면 true.
- `transferDoor`: `line === fromLine && toLine === toLine && toNext === toNext`인 행들의 (car, door)가 한 가지일 때만 그것, 아니면 null.

- [ ] **Step 1: 실패하는 테스트 쓰기** (`tests/trip-guide.test.ts`, 픽스처는 `tests/trip-options.test.ts`의 `opt`·`trip` 모양을 따라 만든다)

```ts
test('guideSteps: walk, board, ride, walk, end for a straight ride', () => {
  const steps = guideSteps(directOpt, place);
  assert.deepEqual(steps.map(s => s.kind), ['walk', 'board', 'ride', 'walk', 'end']);
  assert.equal((steps.at(-2) as any).to.name, place.name);
});
test('guideSteps: a change at the same stop has no 0-minute walk', () => {
  const steps = guideSteps(tripOpt2Legs({ walkAfter0: 0 }), place); // first leg walkAfter 0
  assert.deepEqual(steps.map(s => s.kind), ['walk', 'board', 'ride', 'board', 'ride', 'walk', 'end']);
});
test('guideSteps: the walk before a ride says which ride is next; the last walk says none', () => {
  const steps = guideSteps(tripOpt2Legs({ walkAfter0: 120 }), place);
  assert.deepEqual(steps.filter(s => s.kind === 'walk').map(s => (s as any).next), [0, 1, null]);
});
test('arrivedAt: within 50 m of a stop, 150 m of a station; never on a bad fix', () => {
  const stop = { kind: 'walk', to: { name: 's', lng: 127, lat: 37.5, station: false }, sec: 60, next: 0 } as GuideStep;
  const stn = { kind: 'walk', to: { name: 'S', lng: 127, lat: 37.5, station: true }, sec: 60, next: 0 } as GuideStep;
  const at = (m: number, accuracy = 10) => ({ lng: 127, lat: 37.5 + m / 111_000, accuracy });
  assert.equal(arrivedAt(stop, at(40)), true);
  assert.equal(arrivedAt(stop, at(80)), false);
  assert.equal(arrivedAt(stn, at(140)), true);
  assert.equal(arrivedAt(stop, at(10, 300)), false); // accuracy worse than the radius
  assert.equal(arrivedAt({ kind: 'board', ride: 0 }, at(0)), false);
});
test('transferDoor: one door only; two directions with different doors → none', () => {
  const r = (end: string, car: number, door: number) => ({ line: '2호선', end, toLine: '6호선', toNext: '대흥', car, door });
  assert.deepEqual(transferDoor([r('성수', 3, 2)], '2호선', '6호선', '대흥'), { car: 3, door: 2 });
  assert.equal(transferDoor([r('성수', 3, 2), r('시청', 8, 1)], '2호선', '6호선', '대흥'), null);
  assert.equal(transferDoor([r('성수', 3, 2)], '2호선', '6호선', '광흥창'), null);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/trip-guide.test.ts` → FAIL (`lib/trip-guide.ts` 없음)
- [ ] **Step 3: 구현** — 위 Interfaces 대로 `lib/trip-guide.ts`.
- [ ] **Step 4: 통과 확인** — Run: `node --test tests/trip-guide.test.ts` → PASS
- [ ] **Step 5: 커밋** — `git add lib/trip-guide.ts tests/trip-guide.test.ts && git commit -m "길찾기 안내: 단계 목록·도착 판정·환승 문 번호"`

---

### Task 2: 구독자만 하차 알림에 갈아탈 차 (서버)

**Files:**
- Modify: `lib/trip-guide.ts` (`tripTransfer`)
- Modify: `lib/routine-transfer.ts` (`pickTripTransfer`)
- Modify: `app/api/bus/rides/route.ts`, `app/api/subway/rides/route.ts`
- Test: `tests/trip-guide.test.ts`, `tests/routine-transfer.test.ts` (있는 파일에 추가, 없으면 생성)

**Interfaces:**
- Consumes: `parseTransfer` (`lib/routine-transfer.ts`), `planOf` (`lib/subscription.ts`), `Plan` (`lib/plan.ts`).
- Produces:
  ```ts
  // lib/trip-guide.ts — 화면이 탔어요 요청에 실어 보낼 transfer. 버스면 off.seq는 null로 두고 BusRideSheet가 고른 destSeq로 채운다.
  export function tripTransfer(legs: TripLeg[], i: number): { off: { name: string; seq: number | null; lng: number; lat: number }; walk: number; next: TransferNext } | null;
  // lib/routine-transfer.ts — 서버: 구독자이고, 형식이 맞고, 이번에 내릴 곳과 같을 때만 Transfer
  export function pickTripTransfer(raw: unknown, plan: Plan, first: { kind: 'bus'; staOrder: number; destSeq: number } | { kind: 'subway'; name: string; destName: string }, lang?: Lang): Transfer | null;
  ```
- `tripTransfer`: 마지막 다리(i === legs.length - 1)면 null. `walk` = `Math.min(30, Math.max(1, Math.ceil(legs[i].walkAfter / 60)))`, `next` = `legs[i + 1].board`, `off` = `legs[i].off` + `seq: null`.
- `pickTripTransfer`: `plan !== 'paid'` → null. `parseTransfer(raw, first.kind === 'bus' ? { kind: 'bus', staOrder: first.staOrder } : { kind: 'subway', name: first.name }, lang)`가 실패하거나 null → null. 버스는 `off.seq === destSeq`, 지하철은 `off.name === destName`이 아니면 null.
- API: 요청 본문의 `transfer`를 `pickTripTransfer`로 거른 것을 먼저, 없으면 지금처럼 루틴의 transfer. 버스: `t = trip ?? rideTransfer(...)`. 지하철: trip이 있으면 그걸 `update subway_rides set transfer = ...`, 없으면 지금의 루틴 쿼리. 둘 다 `planOf(sql, uid)`는 transfer가 왔을 때만 부른다 (DB 한 번 아끼기). 응답의 `transferOff`는 지금처럼.

- [ ] **Step 1: 실패하는 테스트**

```ts
// tests/trip-guide.test.ts
test('tripTransfer: the next leg, the walk in whole minutes (1–30), none after the last leg', () => {
  const legs = tripOpt2Legs({ walkAfter0: 130 }).trip.legs;
  const t = tripTransfer(legs, 0)!;
  assert.equal(t.walk, 3);
  assert.deepEqual(t.next, legs[1].board);
  assert.equal(t.off.seq, null);
  assert.equal(tripTransfer(legs, 1), null);
});
// tests/routine-transfer.test.ts
test('pickTripTransfer: subscribers only, and only for where this ride gets off', () => {
  const raw = { off: { name: '합정', seq: null, lng: 126.91, lat: 37.55 }, walk: 2, next: { kind: 'subway', name: '합정', lineId: '1006', updn: '하행', heading: '상수' } };
  const first = { kind: 'subway' as const, name: '홍대입구', destName: '합정' };
  assert.equal(pickTripTransfer(raw, 'free', first), null);
  assert.equal(pickTripTransfer(raw, 'paid', first)!.next.kind, 'subway');
  assert.equal(pickTripTransfer(raw, 'paid', { ...first, destName: '당산' }), null);
  assert.equal(pickTripTransfer({ ...raw, walk: 99 }, 'paid', first), null);
  const bus = { off: { name: '정류장', seq: 12, lng: 126.9, lat: 37.5 }, walk: 1, next: raw.next };
  assert.ok(pickTripTransfer(bus, 'paid', { kind: 'bus', staOrder: 5, destSeq: 12 }));
  assert.equal(pickTripTransfer(bus, 'paid', { kind: 'bus', staOrder: 5, destSeq: 13 }), null);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/trip-guide.test.ts tests/routine-transfer.test.ts` → FAIL
- [ ] **Step 3: 구현** — 두 함수, 두 API.
- [ ] **Step 4: 통과 확인** — Run: `npm test` → 모두 PASS, `npx tsc --noEmit -p .` → `.next/` 밖 새 오류 없음
- [ ] **Step 5: 커밋** — `git commit -m "탔어요: 길찾기 경로의 갈아탈 차를 구독자일 때만 하차 알림에 붙임"`

---

### Task 3: 안내 화면 (`components/TripGuide.tsx`)

**Files:**
- Create: `components/TripGuide.tsx`
- Modify: `lib/use-trip.ts` (`TripState.secsAt`)
- Modify: `components/TripSheet.tsx` (`Steps`에 「안내 시작」, 안내 중에는 `TripGuide`)
- Modify: `app/globals.css` (`.tg-*`), `lib/i18n/dict/route.ts`, `docs/i18n/i18n-review.csv`

**Interfaces:**
- Consumes: Task 1의 `guideSteps`·`arrivedAt`·`radiusOf`·`transferDoor`·`GuideStep`.
- Produces:
  ```ts
  // lib/use-trip.ts: 그 타는 곳의 실시간 도착 초(지금 카드에 쓰는 값과 같은 계산), 모르면 null
  export type TripState = { …지금…; secsAt: (b: TransferNext) => number[] | null };
  // components/TripGuide.tsx
  type Props = { o: TripOption; to: Place; view: MapView | null; secsAt: TripState['secsAt']; onRide: (i: number) => void; onClose: () => void };
  ```
- 화면 (스펙의 그림): 위 지도는 TripSheet가 그리던 경로 그대로, 단계가 바뀔 때마다 `view.frame([지금 위치(있으면), 이번 목표 지점])`. 아래 카드:
  - 머리: `{지금}/{전체}` + 단계 종류.
  - `walk`: `route.guideWalkTo`(목표 이름) + `route.guideLeft`(남은 직선거리 `formatDist`, 분 `walkSec`) — 위치가 없으면 단계의 `sec`로 분만. `next`가 있으면 `route.guideNext` + 그 차 칩 + 실시간 도착(`secsAt(o.rides[next].board)`의 첫 값, `firstText`와 같은 문구).
  - `board`: `route.getOn`(타는 곳) + 칩 + 방면(지하철: `t('alerts.toward', { name: stationName(heading, lang) })` — `transferWhat`과 같은 문구; 버스: 방면 없음) + 실시간 도착 + 「탔어요」(`route.rideAlert`, `onRide(ride)`) — 앞 다리가 지하철이고 이번도 지하철이면 `/api/subway/fast?name=`를 한 번 받아 `transferDoor`가 있으면 `route.guideDoor`.
  - `ride`: `route.getOff`(내릴 곳) + `route.stopsMin`.
  - `end`: `route.guideArrived` + 「안내 끝」(`onClose`).
  - 버튼: 「이전」(첫 단계에서는 없음), 「다음 단계」. GPS가 거부·없음이면 `route.guideNoGps` 한 줄.
- 자동 넘기기: `watchPosition` 콜백마다 `arrivedAt(steps[i], pos)`이면 `i + 1` (마지막 넘어서지 않음). 한 위치로 두 단계를 연달아 넘지 않도록 넘긴 뒤 다음 콜백까지 기다린다.
- TripSheet: `Steps` 아래 버튼 줄(`ts-acts`)에 「안내 시작」(`route.guideStart`). 누르면 `guide` 상태 → `<TripGuide …/>`가 `Steps` 자리. 다른 길을 고르거나 목적지가 바뀌면 안내를 끈다.
- 문구 (새 키):

  | 키 | ko | en | zh | ja |
  |---|---|---|---|---|
  | `route.guideStart` | 안내 시작 | Start guidance | 开始导航 | 案内開始 |
  | `route.guideWalkTo` | {name}까지 걷기 | Walk to {name} | 步行至{name} | {name}まで歩く |
  | `route.guideLeft` | {dist} · 약 {n}분 | {dist} · about {n} min | {dist} · 约{n}分钟 | {dist} · 約{n}分 |
  | `route.guideNext` | 다음: | Next: | 下一步： | 次： |
  | `route.guideDoor` | {car}-{door}번 문 쪽이 갈아타기 가까워요 | Car {car}, door {door} is closest for the change | {car}-{door}号门附近换乘最近 | {car}-{door}番ドア付近が乗り換えに便利 |
  | `route.guidePrev` | 이전 | Back | 上一步 | 戻る |
  | `route.guideNextBtn` | 다음 단계 | Next step | 下一步 | 次へ |
  | `route.guideArrived` | {name} 도착 | Arrived at {name} | 已到达{name} | {name}に到着 |
  | `route.guideEnd` | 안내 끝 | End guidance | 结束导航 | 案内終了 |
  | `route.guideNoGps` | 위치를 받지 못해 자동으로 넘기지 않아요. 버튼으로 넘겨 주세요. | Can't get your location, so steps won't move on by themselves. Use the buttons. | 无法获取位置，不会自动进入下一步，请点按钮。 | 位置が取得できないため自動では進みません。ボタンで進めてください。 |

  (영어 `guideLeft`에 `_one`은 필요 없음: n은 분, "about 1 min"이 자연스러움.)

- [ ] **Step 1: `secsAt` 테스트** — `useTrip`은 훅이라 직접 테스트하지 않는다. 대신 `rankOptions`에 넘기는 콜백을 `secsAt`과 같은 함수로 바꿔 한 곳에서 계산한다 (동작이 같으므로 기존 `tests/trip-options.test.ts`가 지킴). Run: `npm test` → PASS (변경 전 확인)
- [ ] **Step 2: 구현** — `secsAt`, `TripGuide`, TripSheet 연결, CSS, 문구, `docs/i18n/i18n-review.csv`에 새 키 줄.
- [ ] **Step 3: 확인** — Run: `npm test` → PASS, `npx tsc --noEmit -p .` → `.next/` 밖 새 오류 없음
- [ ] **Step 4: 화면 확인** — `preview_start {name: "tayou-dev"}`. 홈에서 `navigator.geolocation.getCurrentPosition`·`watchPosition`을 사당(37.4766, 126.9816)으로 바꾼 뒤 지도 링크를 눌러 클라이언트 이동(새로고침하면 바뀐 값이 사라짐), 「남산케이블카」 → 길찾기 → 카드 → 「안내 시작」:
  - 1/N 걷기 카드, 다음 차와 실시간 도착이 보인다.
  - `watchPosition`을 타는 곳 좌표로 바꿔 콜백을 부르면 「타기」로 넘어간다. accuracy 300으로 부르면 넘어가지 않는다.
  - 「다음 단계」로 끝까지 가서 「안내 끝」을 누르면 단계 화면으로 돌아간다.
  - 바로 가는 길 카드로도 끝까지 간다.
  - 일본어 화면에서 문구 확인. 스크린샷.
- [ ] **Step 5: 커밋** — `git commit -m "길찾기 단계별 안내 화면: 지금 할 일 하나, GPS로 다음 단계"`

---

### Task 4: 안내 화면의 탔어요 → 하차 알림 (+ 구독자 갈아탈 차)

**Files:**
- Modify: `components/BusMap.tsx` (`rideOn(o, i)`), `components/TripSheet.tsx` (`onRide` 시그니처)
- Modify: `components/BusRideSheet.tsx` (`BusRideFor.transfer`), `components/RideSheet.tsx` (+ 그걸 여는 `components/Subway.tsx`)
- Modify: `lib/i18n/dict/route.ts`, `docs/i18n/i18n-review.csv`

**Interfaces:**
- Consumes: Task 2의 `tripTransfer`, 서버의 `transfer` 본문 필드. `Me.plan` (`loadMe`).
- Produces:
  ```ts
  // TripSheet / BusMap
  onRide: (o: TripOption, i: number) => void;            // i = 탈 다리 번호 (Steps의 첫 탔어요는 0)
  // components/BusRideSheet.tsx
  export type BusRideFor = { …지금…; transfer?: ReturnType<typeof tripTransfer> }; // POST 본문 transfer = { ...transfer, off: { ...transfer.off, seq: destSeq } }
  // 지하철: sessionStorage 'tayou:tripTransfer' = JSON { lineId, updn, board, transfer } — RideSheet가 같은 lineId·updn·board일 때만 POST에 싣고 지운다
  ```
- `rideOn(o, i)`: 지금 로직을 `o.rides[i]`로. 버스: `setRideFor({ …, destName: r.off.name, transfer: o.kind === 'trip' ? tripTransfer(o.trip.legs, i) ?? undefined : undefined })`. 지하철: transfer가 있으면 sessionStorage에 쓰고 `router.push(boardHref(b))`.
- 무료 사용자: 안내 화면 `board` 단계, 다음 다리가 있을 때 탔어요 아래에 `route.guidePaid` 한 줄 (`loadMe()`의 `plan !== 'paid'`; 로그인 안 했으면 안 보임). 서버가 걸러 내므로 무료에게도 transfer를 보내도 저장되지 않지만, 보내지 않아도 된다 — 단순하게 항상 보낸다.
- 문구:

  | 키 | ko | en | zh | ja |
  |---|---|---|---|---|
  | `route.guidePaid` | 구독하면 내릴 때 갈아탈 차까지 알려 줘요 | Subscribers also hear which ride to catch next when getting off | 订阅后，下车时还会提醒换乘的车 | サブスクなら降りるときに乗り換えの便もお知らせします |

- [ ] **Step 1: 실패하는 테스트** — sessionStorage 읽기를 순수 함수로: `lib/trip-guide.ts`에 `takeStashed(raw: string | null, ride: { lineId: string; updn: string; board: string }): object | null` (JSON이 깨졌거나 다른 열차면 null).

```ts
test('takeStashed: only for the same line, direction and station', () => {
  const s = JSON.stringify({ lineId: '1002', updn: '내선', board: '홍대입구', transfer: { walk: 2 } });
  assert.deepEqual(takeStashed(s, { lineId: '1002', updn: '내선', board: '홍대입구' }), { walk: 2 });
  assert.equal(takeStashed(s, { lineId: '1002', updn: '외선', board: '홍대입구' }), null);
  assert.equal(takeStashed('{bad', { lineId: '1002', updn: '내선', board: '홍대입구' }), null);
  assert.equal(takeStashed(null, { lineId: '1002', updn: '내선', board: '홍대입구' }), null);
});
```
- [ ] **Step 2: 실패 확인** — Run: `node --test tests/trip-guide.test.ts` → FAIL
- [ ] **Step 3: 구현** — `takeStashed`, `rideOn(o, i)`, Steps·TripGuide의 탔어요, BusRideSheet·RideSheet 본문, 무료 안내 한 줄, 문구.
- [ ] **Step 4: 확인** — Run: `npm test` → PASS, `npx tsc --noEmit -p .` → 새 오류 없음. 화면: 안내 화면 버스 타기 단계에서 탔어요 → 하차 알림 시트가 내릴 곳이 골라진 채 열린다 (로그인 필요; 로그인 없이 확인할 수 없으면 요청 본문을 Network에서 확인하고 그 사실을 기록). 운영자 계정이 아니면 `route.guidePaid`가 보인다.
- [ ] **Step 5: 커밋** — `git commit -m "안내 화면 탔어요: 어느 다리든 하차 알림, 구독자는 갈아탈 차까지"`
