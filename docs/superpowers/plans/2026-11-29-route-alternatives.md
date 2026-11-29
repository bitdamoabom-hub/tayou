# 길찾기 여러 길 (빠른 길 · 적게 걷기) Implementation Plan

> **2026-11-29 바뀜:** Task 1의 LESS_WALK(걷기 벌점 두 번째 계산)는 사용자 결정으로 `addBus`(빠른 길 끝에 버스 하나)로 바뀌었다. 설계 문서의 "바뀐 방향"이 기준이다. 커밋 6ccd510.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 갈아타기 계산을 두 가지 기준(빠른 길, 적게 걷기)으로 돌려 겹치지 않는 길을 최대 5장 보여 주고, 「빠른 길 / 적게 걷기」 꼬리표를 붙인다. (사용자 11-29: 환승 적게는 뺌)

**Architecture:** `raptor`에 선택 인자 `cost`(걷기 비용 함수, 갈아타기 벌점, 최대 탈것 수)를 더한다. 계산 비교에는 벌점이 들어간 값을 쓰고, 결과 `Journey`에는 실제 시간(`arrive`)과 실제 걷는 시간(`walk`)을 담는다. 새 `pickWays`가 두 결과를 모아 겹침·열세·너무 느린 길을 거른다. 꼬리표는 실시간으로 다시 계산한 뒤 클라이언트 `rankOptions`에서 붙인다.

**Tech Stack:** TypeScript, `node --test`, Next.js route handler, React.

**Spec:** `docs/superpowers/specs/2026-11-29-route-alternatives-design.md`

## Global Constraints

- 지금 기본 동작(`raptor(net, from, to, minute)`를 `cost` 없이 부를 때)은 그대로다. 기존 `tests/transit-route.test.ts`의 raptor 테스트가 그대로 통과해야 한다. 바뀌는 것은 `pickJourneys` 테스트뿐이다.
- 두 기준 값: 빠른 길 = 걷기 ×1, 갈아타기 0, 최대 3번. 적게 걷기 = 한 구간 400 m(`walkSec(400)`초)까지 ×1, 넘는 부분 ×3, 갈아타기 0, 최대 4번. 「환승 적게」는 만들지 않는다 (사용자 11-29).
- 고르기: 2번 이상 타는 길만, 노선·승차 정류장 순서가 같으면 하나, (arrive, walk, rides) 셋 다 같거나 나쁘고 하나라도 나쁘면 뺌. 비교 대상에는 걷기만·1번 타는 길도 들어감. 가장 빠른 길보다 `max(900, 0.3 × 가장 빠른 시간)`초 넘게 느리면 뺌. arrive 순으로 5장.
- 화면 시간은 벌점 없이 계산한다 (`tripTiming` 그대로).
- `/api/route/transfer` 한 요청 계산 시간 ≤ 300 ms (지금 한 번 계산이 약 40 ms).
- 새 문구 4개 언어 (ko/en/zh/ja).
- 배포(push)는 사용자 승인 후에만.

## Review Focus

- **걷기만 하는 길이 가장 빠를 때 (가까운 목적지):** 너무 느린 길을 거르는 기준이 걷기만 하는 길의 시간으로 정해지므로, 갈아타기 길이 다 빠질 수 있다. 그게 맞다 (Task 2 테스트 `slow trips dropped against walking`).
- **두 계산이 같은 길을 낼 때:** 카드가 한 장이어야 한다 → Task 2 `same way from two costs is one`.
- **밤(막차 뒤)·노선 없음:** 두 계산 모두 빈 결과 → 빈 배열, 오류 없음 → Task 2 `empty in, empty out`.
- **실시간이 없어 시간이 추정일 때 꼬리표:** `total`이 추정값이어도 같은 규칙으로 붙는다 → Task 3 테스트에서 추정 카드 포함.
- **카드 1장:** 꼬리표 없음 → Task 3 `one card, no tags`.

---

### Task 1: `raptor`에 기준(cost) 넣기, 실제 시간·걷는 시간 돌려주기

**Files:**
- Modify: `lib/transit-route.ts`
- Test: `tests/transit-route.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Cost = { walk: (sec: number) => number; xfer: number; maxRides: number };
  export const FAST: Cost, LESS_WALK: Cost; // 값은 Global Constraints. xfer는 둘 다 0이지만 필드는 둔다 (raptor 코드가 한 곳에서 읽음)
  export type Journey = { rides: number; walkIn: number; legs: RawLeg[]; arrive: number; walk: number };
  export function raptor(net: Net, from: LatLng, to: LatLng, minuteOfDay: number, cost?: Cost): Journey[]; // 기본 FAST
  ```
  - `arrive`: 실제 초. `walkIn + Σ_i ((i>0 ? XFER_SLACK_SEC : 0) + headway/2 + ride + walkAfter)`. 걷기만 하는 길이면 걷는 초.
  - `walk`: 실제 걷는 초. `walkIn + Σ walkAfter` (역 안 이동 `STATION_SEC`은 지금처럼 포함).
  - `MAX_RIDES` 상수 대신 `cost.maxRides`. `XFER_RADIUS_M`, `XFER_SLACK_SEC` 그대로.
- 구현 규칙: 계산 배열(`tau`, `best`, `target`)에는 벌점 값을 쓴다. 출발 걷기 = `cost.walk(sec)`, 갈아타기 걷기 = `cost.walk(sec)`, 도착 걷기 = `cost.walk(sec)`, 2번째 이후 승차마다 `+ cost.xfer`. 라벨의 `sec`, `walkIn` 맵, 도착 걷기 맵, `rebuild`가 만드는 `walkAfter`는 **실제 초**로 둔다. 걷기만 하는 길은 `cost.walk(walk)`로 비교하고 `arrive`는 실제 초.

- [ ] **Step 1: 실패하는 테스트** — 기존 `STOPS`에 정류장 둘을 더한 네트워크(헬퍼 `netWith(extraStops, routes)` 추가):

```ts
// '12': ~480 m east of '5' (= destination; inside the 500 m stop radius). '13': 30 m from '5'. Bus A 0→5, bus B 13→12 every 12 min:
// FAST: walking ~460 s beats 30 m + 60 slack + 360 wait + 60 ride; LESS_WALK: 80 m past 400 m ×3 makes the walk ~610 → bus.
test('LESS_WALK takes a bus for a long last walk that FAST walks', () => {
  const n = netWith([['12', Math.round((LNG(5) + 0.0054) * 1e5), 3750000, 2], ['13', Math.round(LNG(5) * 1e5), 3750027, 2]],
    [{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: [13, 12], perStop: 60, term: 12 }]);
  const dest = { lng: LNG(5) + 0.0054, lat: 37.5 };
  const fast = raptor(n, at(0), dest, NOON);
  assert.deepEqual(fast.map(j => j.rides), [1]);                  // walks ~480 m at the end
  const less = raptor(n, at(0), dest, NOON, LESS_WALK);
  const two = less.find(j => j.rides === 2)!;
  assert.equal(n.routes[two.legs[1].route].id, 'B');
  assert.ok(two.walk < fast[0].walk);
  assert.equal(two.arrive, two.walkIn + 300 + 500 + two.legs[0].walkAfter + XFER_SLACK_SEC + 360 + 60 + two.legs[1].walkAfter);
});

test('arrive and walk are real seconds, not the penalised ones', () => {
  const n = net([{ id: 'A', stops: range(0, 5), perStop: 100, term: 10 }, { id: 'B', stops: range(5, 9), perStop: 120, term: 8 }]);
  const a = raptor(n, at(0), at(9), NOON).find(j => j.rides === 2)!;
  const b = raptor(n, at(0), at(9), NOON, LESS_WALK).find(j => j.rides === 2)!;
  assert.equal(b.arrive, a.arrive);
  assert.equal(a.walk, a.walkIn + a.legs.reduce((s, l) => s + l.walkAfter, 0));
});
```

  (거리·초가 반올림 때문에 1초쯤 어긋나면 `walkSec`/`distM`으로 기대값을 계산해 맞춘다. 시나리오와 비교 방향은 바꾸지 않는다.)
- [ ] **Step 2: 실패 확인** — Run: `node --test tests/transit-route.test.ts` → FAIL (`LESS_WALK` 없음)
- [ ] **Step 3: 구현** — 위 규칙대로 `lib/transit-route.ts` 수정.
- [ ] **Step 4: 통과 확인** — Run: `node --test tests/transit-route.test.ts` → 새 테스트와 기존 raptor 테스트 PASS (`pickJourneys` 테스트는 Task 2에서 바꾼다. 여기서 깨지면 그대로 두고 Task 2에서 고친다는 ruling 기록)
- [ ] **Step 5: 커밋** — `git commit -m "길찾기 계산에 기준(빠른 길·적게 걷기), 실제 시간·걷는 시간"`

---

### Task 2: 두 결과 고르기 `pickWays`, API 연결

**Files:**
- Modify: `lib/transit-route.ts` (`pickJourneys`, `WORTH_SEC`, `MAX_TRIPS` 삭제 → `pickWays`)
- Modify: `app/api/route/transfer/route.ts`
- Test: `tests/transit-route.test.ts` (기존 `pickJourneys` 테스트들을 `pickWays`로 옮김)

**Interfaces:**
- Consumes: `raptor`, `FAST`, `LESS_WALK`, `Journey`(Task 1)
- Produces:
  ```ts
  export const MAX_WAYS = 5, SLOWER_SEC = 900, SLOWER_PCT = 0.3;
  /** Both runs' journeys in; ways with 2+ rides out, deduped, none worse on every count, none far slower, by arrive, MAX_WAYS. */
  export function pickWays(runs: Journey[][]): Journey[];
  ```
  - 같은 길 키: `legs.map(l => \`${l.route}@${l.board}\`).join('>')`.
  - 열세: 다른 후보(걷기만·1번 타는 길 포함)가 arrive ≤, walk ≤, rides ≤ 이고 하나라도 < 이면 뺀다.
  - 너무 느림: `arrive > best + max(SLOWER_SEC, SLOWER_PCT * best)` (best = 모든 후보 중 가장 작은 arrive).
- API: `const js = pickWays([FAST, LESS_WALK].map(c => raptor(net, from, to, minute, c)));` 나머지(이름 읽기, `toTrips`, 캐시)는 그대로. 파일 머리 주석의 "beat going straight by 5 min"을 새 규칙으로 고친다.

- [ ] **Step 1: 실패하는 테스트**

```ts
const J = (rides: number, arrive: number, walk: number, key = `${rides}-${arrive}-${walk}`): Journey =>
  ({ rides, arrive, walk, walkIn: 0, legs: Array.from({ length: rides }, (_, i) => ({ route: i, board: Number(key.length + i), off: 0, boardPos: 0, offPos: 1, walkAfter: 0 })) });

test('pickWays: same way from two costs is one', () => {
  const a = J(2, 1800, 300, 'x');
  assert.equal(pickWays([[a], [{ ...a }]]).length, 1);
});
test('pickWays: worse on every count is dropped; better on one count stays', () => {
  const fast = J(2, 1800, 600, 'a'), lessWalk = J(3, 2100, 200, 'bb'), worse = J(3, 2200, 700, 'ccc');
  assert.deepEqual(pickWays([[fast, worse], [lessWalk]]).map(j => j.arrive), [1800, 2100]);
});
test('pickWays: one-ride and walking ways compete but are not returned', () => {
  const walkOnly = J(0, 1500, 1500, ''), one = J(1, 1600, 400, 'o'), two = J(2, 1700, 500, 'tt');
  assert.deepEqual(pickWays([[walkOnly, one, two]]), []); // two is worse than one on every count
});
test('pickWays: slow trips dropped against walking', () => {
  assert.deepEqual(pickWays([[J(0, 1200, 1200, ''), J(2, 2200, 100, 'zz')]]), []); // 1000 s slower > max(900, 360)
});
test('pickWays: empty in, empty out; at most five, by arrive', () => {
  assert.deepEqual(pickWays([[], [], []]), []);
  const many = Array.from({ length: 8 }, (_, i) => J(2 + (i % 2), 1800 + i * 60, 900 - i * 100, 'k'.repeat(i + 1)));
  const out = pickWays([many]);
  assert.equal(out.length, 5);
  assert.deepEqual(out.map(j => j.arrive), [...out.map(j => j.arrive)].sort((a, b) => a - b));
});
```

  기존 `pickJourneys` 테스트 중 "direct beats a transfer that is not 5 min faster"는 규칙이 바뀌므로 `pickWays([js])`가 2번 타는 길을 **돌려준다**(더 빠르므로)로 고친다. 나머지는 `pickJourneys(x)` → `pickWays([x])`.
- [ ] **Step 2: 실패 확인** — Run: `node --test tests/transit-route.test.ts` → FAIL (`pickWays` 없음)
- [ ] **Step 3: 구현** — `pickWays`, API 연결.
- [ ] **Step 4: 통과 확인** — Run: `npm test` → 모두 PASS. `grep -rn "pickJourneys\|WORTH_SEC\|MAX_TRIPS" lib app tests` → 결과 없음.
- [ ] **Step 5: 실제 노선 확인** — 실제 `lib/transit-graph.json`으로 `/api/route/transfer`와 같은 계산을 돌리는 스크립트(스크래치패드)로 남산케이블카(126.9858, 37.5559)를 사당(126.9816, 37.4766)·신림(126.9296, 37.4842)에서 KST 14:00에 계산:
  - Expected: 결과 중 하나 이상에 01B 또는 TOUR02가 들어 있다. 4호선 → 명동 → 걷기 길도 남아 있다(신림). 두 번 계산 합계 ≤ 300 ms.
  - 01B가 안 나오면 원인을 기록하고 LESS_WALK 값(400 m, ×3)을 바꾸기 전에 멈추고 보고한다 (값은 설계에 적힌 판단이다).
- [ ] **Step 6: 커밋** — `git commit -m "길찾기: 빠른 길·적게 걷기 결과를 모아 겹치지 않는 길 최대 5장"`

---

### Task 3: 꼬리표 (빠른 길 · 적게 걷기)

**Files:**
- Modify: `lib/trip-options.ts`
- Modify: `components/TripSheet.tsx` (카드 `ts-mid` 맨 위에 칩)
- Modify: `app/globals.css` (`.ts-mid` 근처 `.ts-tags` 몇 줄)
- Modify: `lib/i18n/dict/route.ts` (4개 언어)
- Test: `tests/trip-options.test.ts` (없으면 생성)

**Interfaces:**
- Produces:
  ```ts
  export type WayTag = 'fast' | 'walk';
  // TripOption에 추가: walk: number (실제 걷는 초), tags: WayTag[]
  export function tagOptions(opts: TripOption[]): TripOption[]; // rankOptions 끝에서 부름
  ```
  - `walk`: direct = `o.walkIn + o.walkOut`, trip = `trip.walkIn + Σ legs.walkAfter`.
  - 기준 시간: `total ?? secsOf 기준 sortKey` (지금 정렬에 쓰는 값과 같은 것). 빠른 길 = 그 값 최소, 적게 걷기 = `walk` 최소. 같으면 정렬상 앞(더 빠른) 카드. 카드가 1장이면 모두 빈 배열.
- 문구 키:

  | 키 | ko | en | zh | ja |
  |---|---|---|---|---|
  | `route.tagFast` | 빠른 길 | Fastest | 最快 | 最速 |
  | `route.tagWalk` | 적게 걷기 | Least walking | 步行最少 | 徒歩が最短 |

- [ ] **Step 1: 실패하는 테스트**

```ts
test('tagOptions: fastest and least walking; ties go to the faster card', () => {
  const o = (key: string, total: number, walk: number, rides: number) => ({ key, total, walk, rides: Array(rides).fill({}), first: null, estimated: total > 3000, tags: [] }) as unknown as TripOption;
  const out = tagOptions([o('a', 1800, 600, 2), o('b', 2000, 200, 3), o('c', 2100, 700, 1)]);
  assert.deepEqual(out.map(x => [x.key, x.tags]), [['a', ['fast']], ['b', ['walk']], ['c', []]]);
  const tie = tagOptions([o('a', 1800, 300, 2), o('b', 1900, 300, 2)]);
  assert.deepEqual(tie.map(x => x.tags), [['fast', 'walk'], []]);
});
test('tagOptions: one card, no tags', () => {
  assert.deepEqual(tagOptions([{ key: 'a', total: 1, walk: 1, rides: [{}], tags: [] } as unknown as TripOption])[0].tags, []);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/trip-options.test.ts` → FAIL
- [ ] **Step 3: 구현** — `tagOptions`, `rankOptions`에서 `walk` 채우고 끝에 `tagOptions`. TripSheet 카드에 `{o.tags.length > 0 && <span className="ts-tags">{o.tags.map(g => <i key={g}>{t(TAG_KEY[g])}</i>)}</span>}`. 문구 4개 언어.
- [ ] **Step 4: 통과 확인** — Run: `npm test` → PASS, `npx tsc --noEmit -p .` → `.next/` 밖 새 오류 없음.
- [ ] **Step 5: 화면 확인** — `preview_start {name: "tayou-dev"}`, `/map`, 위치를 사당 근처로(브라우저 위치 권한이 없으면 개발 도구 위치 지정, 안 되면 TripSheet에 넘기는 `from`을 확인할 수 있는 다른 방법을 기록), 「남산케이블카」 검색 → 장소 패널 → 길찾기:
  - 카드가 2장 이상, 꼬리표가 보이고, 01B(또는 TOUR02)를 타는 카드가 있다.
  - 카드를 열면 단계에 01B 승차·하차가 나온다.
  - 일본어 화면에서 꼬리표가 「最速」 등으로 나온다. 스크린샷.
- [ ] **Step 6: 커밋** — `git commit -m "길찾기 카드에 빠른 길·적게 걷기 꼬리표"`

---

### Task 4: 문서

- [ ] 설계·이 계획 커밋: `git add docs/superpowers && git commit -m "길찾기 여러 길 설계·계획 문서"`
