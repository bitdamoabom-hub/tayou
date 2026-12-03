# 외출 홈 (목적지 검색 + 정류장에 오는 버스) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 외출 홈에서 목적지를 고르면 타는 곳부터 내리는 곳까지 나오고, 고르지 않아도 가까운 정류장에 오는 버스가 바로 보이게 한다.

**Architecture:** 새 DB 전용 API가 400m 안 정류장과 버스 번호를 주고, 거리·순서·이쪽/길 건너는 화면에서 실제 위치로 계산한다. 정류장 상세는 `StationSheet`, 길 계산은 `useTrip`, 검색은 지도 탭 검색을 훅으로 꺼내 같이 쓴다. 방면 목록과 방면 상세는 없앤다.

**Tech Stack:** Next.js 16 (App Router), React, TypeScript, postgres(Supabase, PostGIS), node:test

**Spec:** `docs/superpowers/specs/2026-12-04-outing-home-design.md`

## Global Constraints

- Next 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 안내를 읽는다 (AGENTS.md).
- 새 문구는 한국어만 쓴다. en·zh·ja는 쓰거나 고치지 않는다. 한국어 키를 지울 때만 같은 키를 함께 지운다(테스트가 모르는 키를 막는다).
- 도착 조회: 정류장은 `arrivalPollMs`(30초, 모두 5분 넘으면 60초), 화면에 보일 때만(`pollVisible`). 목적지를 고르기 전에는 홈 전체에서 정류장 1곳만 조회한다.
- 정류장 반경 400m, 역 반경 300m(새 API만, `directions`는 200m 그대로), 처음 보이는 카드 3개, 열린 카드의 버스 3대, 'OO 쪽' 역 최대 3개, 이쪽·길 건너는 거리 차이 15m 이상일 때만, 최근 목적지 3개, 결과의 길 2개.
- `main`에 푸시하면 운영에 배포된다. 푸시는 사용자가 그 배포를 허락한 뒤에만 한다.
- 새 의존성을 추가하지 않는다.

## Review Focus

1. **위치가 두 정류장 한가운데일 때:** 이쪽·길 건너를 찍지 않고 도보 시간만 보여준다. (Task 1 테스트)
2. **순환 노선:** 맞은편에서 더 빨리 가는 역이 이쪽 카드에 나오지 않는다. (Task 1 테스트)
3. **즐겨찾기의 지역이 다를 때:** 같은 정류장이 즐겨찾기에는 `gg`, 카드에는 `seoul`로 있어도 같은 곳으로 본다. (Task 1 테스트)
4. **도착 정보를 못 불러올 때(한도 초과·오프라인):** 로딩 표시로 멈추지 않고 실패했다고 말하며, 버스 번호는 계속 보인다. (Task 2 Step 6)
5. **환승 결과가 직통 결과보다 늦을 때:** '길이 없어요'나 가까운 역 안내가 먼저 깜빡이지 않는다. (Task 4 테스트)

## File Structure

| 파일 | 할 일 |
|---|---|
| `lib/near-stops.ts` (새) | 정류장 카드의 순수 계산: 역 고르기, 거리·순서·이쪽/길 건너 |
| `lib/near-reach.ts` (새, 서버) | 400m 정류장에서 버스가 가는 역 조회 SQL. `directions` API에서 옮겨 둘이 같이 쓴다 |
| `app/api/places/stops/route.ts` (새) | `GET /api/places/stops?near=` |
| `components/HomeOut.tsx` | `HomeDirections.tsx`를 `git mv`. 검색창, 최근 목적지, 위치 안내, 목적지/정류장 전환 |
| `components/HomeStops.tsx` (새) | 정류장 카드 목록 |
| `components/HomeTrip.tsx` (새) | 목적지 결과 |
| `components/HomeSearchSheet.tsx` (새) | 검색 시트 |
| `lib/use-search-all.ts` (새) | 역·장소·정류장을 함께 찾는 훅. `BusMap.tsx`에서 꺼낸다 |
| `components/search-rows.tsx` (새) | 검색 결과 한 줄과 목적지 변환. `BusMap.tsx`에서 꺼낸다 |
| 삭제 (Task 6) | `components/WayView.tsx`. `app/[lang]/way/page.tsx`는 홈으로 보내는 한 줄만 남긴다 |

---

### Task 1: 정류장 카드 데이터

**Files:**
- Create: `lib/near-stops.ts`, `lib/near-reach.ts`, `app/api/places/stops/route.ts`
- Modify: `app/api/places/directions/route.ts` (SQL과 행 변환을 `near-reach`로 옮김, 응답은 그대로)
- Test: `tests/near-stops.test.ts`

**Interfaces:**
- Consumes: `Reach`, `MIN_HUB_M` (`lib/directions.ts`), `distM`, `LatLng` (`lib/geo.ts`)
- Produces:
  - `type NearStop = LatLng & { id: string; name: string; region: 'seoul' | 'gg'; mobile_no: string | null; toward: string | null; routes: { id: string; no: string }[]; hubs: string[] }`
  - `type StopCard = NearStop & { d: number; across: boolean | null; fav: boolean }`
  - `stopHubs(me: LatLng, reach: Reach[]): Map<string, string[]>` (키는 정류장 id)
  - `stopCards(me: LatLng, stops: NearStop[], favIds: Set<string>): StopCard[]`
  - `nearReach(sql, me: LatLng, hubM: number): Promise<Reach[]>` (`lib/near-reach.ts`)
  - `GET /api/places/stops?near=lng,lat` → `{ stops: NearStop[] }`

- [ ] **Step 1: 실패하는 테스트 쓰기**

`tests/near-stops.test.ts`. 위도 0.0001도는 약 11m다.

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopCards, stopHubs, type NearStop } from '../lib/near-stops.ts';
import type { DirStop, Reach } from '../lib/directions.ts';

const me = { lat: 37.415, lng: 126.984 };
const st = (id: string, name: string, dLat: number, region: 'seoul' | 'gg' = 'seoul'): NearStop =>
  ({ id, name, region, mobile_no: null, toward: null, lat: me.lat + dLat, lng: me.lng, routes: [{ id: '1', no: '1' }], hubs: [] });
const a = st('a', '찬우물', 0.0001), b = st('b', '찬우물', -0.0004), c = st('c', '공공4', 0.003);
const dir = (s: NearStop): DirStop => ({ id: s.id, name: s.name, region: s.region, d: 0, lat: s.lat, lng: s.lng });
const reach = (routeId: string, s: NearStop, hub: string, dLat: number, hops: number, hubLines = 1): Reach =>
  ({ routeId, routeNo: routeId, stop: dir(s), hub, hubAt: { lat: me.lat + dLat, lng: me.lng }, hops, hubLines });

test('stopCards: 가까운 순서, 같은 이름은 이쪽과 길 건너', () => {
  assert.deepEqual(stopCards(me, [c, b, a], new Set()).map(x => [x.id, x.across]), [['a', false], ['b', true], ['c', null]]);
});

test('stopCards: 두 정류장까지 거리 차이가 15m보다 작으면 이쪽·길 건너를 쓰지 않는다', () => {
  assert.deepEqual(stopCards(me, [a, st('b2', '찬우물', -0.0002)], new Set()).map(x => x.across), [null, null]);
});

test('stopCards: 즐겨찾기가 먼저, 지역이 달라도 id가 같으면 같은 정류장', () => {
  const cards = stopCards(me, [a, b, st('c', '공공4', 0.003, 'gg')], new Set(['c']));
  assert.deepEqual(cards.map(x => [x.id, x.fav]), [['c', true], ['a', false], ['b', false]]);
});

test('stopCards: 버스가 없는 정류장은 뺀다', () => {
  assert.deepEqual(stopCards(me, [{ ...a, routes: [] }, c], new Set()).map(x => x.id), ['c']);
});

test('stopHubs: 버스가 많이 가는 역 3개를 가까운 순서로, 바로 옆 역은 뺀다', () => {
  const hubs = stopHubs(me, [
    reach('1', a, '사당', 0.06, 13), reach('2', a, '사당', 0.06, 13), reach('1', a, '선바위', 0.03, 9), reach('2', a, '선바위', 0.03, 9),
    reach('1', a, '이수', 0.07, 15), reach('2', a, '이수', 0.07, 15), reach('1', a, '석수', 0.05, 39), reach('1', a, '바로옆', 0.005, 2),
    reach('1', a, '서울역', 0.14, 29, 6), // 노선이 많아도 버스가 한 대뿐이면 밀린다
  ]);
  assert.deepEqual(hubs.get('a'), ['선바위', '사당', '이수']);
});

test('stopHubs: 맞은편에서 더 빨리 가는 역은 뺀다 (돌아오는 노선)', () => {
  const hubs = stopHubs(me, [reach('1', a, '사당', 0.06, 13), reach('1', a, '인덕원', -0.03, 27), reach('1', b, '인덕원', -0.03, 3)]);
  assert.deepEqual(hubs.get('a'), ['사당']);
  assert.deepEqual(hubs.get('b'), ['인덕원']);
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test tests/near-stops.test.ts`
Expected: FAIL, `Cannot find module '../lib/near-stops.ts'`

- [ ] **Step 3: `lib/near-stops.ts` 만들기**

상수 `MAX_HUBS = 3`, `PAIR_M = 150`, `SIDE_MIN_M = 15`. 같은 정류장 쌍은 이름이 같고 서로 150m 안인 것이다.
`stopHubs`의 순위 점수는 버스 수 × min(노선 수, 2)이고 같으면 정거장 수가 적은 쪽이다. `directions()`처럼 노선 수를 다 곱하면 찬우물이 '강남·서울역·선바위 쪽'이 된다. 점수로 고른 3개는 정거장 수가 적은 순서로 놓는다. 1.5km(`MIN_HUB_M`)보다 가까운 역은 뺀다.

- [ ] **Step 4: 통과 확인**

Run: `node --test tests/near-stops.test.ts`
Expected: PASS 6

- [ ] **Step 5: `nearReach`와 API 만들기**

`directions/route.ts`의 첫 SQL과 `Reach[]` 변환을 `lib/near-reach.ts`로 옮기고 두 API가 함께 쓴다(`directions`는 `hubM` 200, `stops`는 300). `directions`의 응답과 오류 처리(조회 실패는 502)는 바꾸지 않는다.

`stops/route.ts`는 `inKorea` 확인과 400 응답을 `directions`와 같게 한다. 정류장은 이 SQL로 읽는다.

```sql
with o as (
  select id, min(name) as name, min(toward) as toward, min(mobile_no) as mobile_no,
    min(st_x(geom::geometry)) as lng, min(st_y(geom::geometry)) as lat, array_agg(region) as regions
  from stations where st_dwithin(geom, :pt, 400) and not hidden and name not like '%(미정차)%' and name not like '%(가상)%' group by id)
select o.id::text as id, o.name, o.toward, o.mobile_no, o.lng, o.lat, o.regions, r.route_id::text as route_id, r.route_no
from o join bus_route_stops a on a.station_id = o.id join bus_routes r on r.route_id = a.route_id
group by 1, 2, 3, 4, 5, 6, 7, 8, 9
```

지역은 `regions`에 `seoul`이 있으면 `seoul`, 아니면 `gg`. `routes`는 `no.localeCompare(other, 'ko', { numeric: true })` 순서. 캐시 헤더는 `public, max-age=3600, s-maxage=86400`. 정류장 조회가 실패하면 502, 역 조회만 실패하면 `hubs: []`로 200을 준다.

- [ ] **Step 6: 실제 데이터 확인**

Run: `npm run build`, 이어서 미리보기 서버 `tayou-prod-3001`에서 `/api/places/stops?near=126.984,37.415`
Expected: 정류장 8개. `220000027`(찬우물)은 버스 13개, `hubs`는 과천·사당·양재(서초구청). `220000030`은 버스 13개, `hubs`는 인덕원·수리산·금정.
`/api/places/directions?near=126.984,37.415`는 전과 같이 12개.

- [ ] **Step 7: Commit**

```bash
git add lib/near-stops.ts lib/near-reach.ts app/api/places tests/near-stops.test.ts
git commit -m "가까운 정류장과 오는 버스 번호를 주는 API"
```

---

### Task 2: 홈 정류장 카드

**Files:**
- Create: `components/HomeStops.tsx`
- Rename: `components/HomeDirections.tsx` → `components/HomeOut.tsx` (가져다 쓰는 곳: `BusMap.tsx:45`, `HomeGoHome.tsx:11`, `HomePicker.tsx:42`, `WayView.tsx:25`)
- Modify: `components/HomePicker.tsx`, `lib/i18n/part.ts`, `lib/i18n/dict/home.ts`, `app/globals.css` (`.ho-*` 구역)

**Interfaces:**
- Consumes: Task 1의 `NearStop`, `StopCard`, `stopCards`. 기존 `useLive`, `busUrl`, `whenText`, `walkMin`, `nearKey`(`HomeOut.tsx`), `StationSheet`, `useFavorites`
- Produces: `HomeStops({ me, stops, onDest }: { me: LatLng; stops: NearStop[]; onDest: (p: Place) => void })`, `useNearStops(near: string | null): NearStop[] | null`(로딩 중 null, 실패하면 `[]`)

- [ ] **Step 1: 한국어만 있는 문구를 허용**

`lib/i18n/part.ts`에서 en·zh·ja의 `Record<keyof K, string>`을 `Partial<Record<keyof K, string>>`로 바꾸고 주석도 맞춘다. 없는 문구는 `t`가 이미 한국어로 보여준다.

Run: `npx tsc --noEmit && node --test tests/i18n.test.ts`
Expected: 오류 없음, PASS

- [ ] **Step 2: 문구 추가 (한국어만)**

```ts
'home.out.ask': '어디 가세요? 장소·역·정류장',   // 있던 문구를 바꿈
'home.out.noPos': '위치를 켜면 가까운 정류장에 오는 버스가 바로 나와요',   // 있던 문구를 바꿈
'home.out.denied': '브라우저 설정에서 위치를 허용하면 가까운 정류장이 나와요. 이름으로 찾아도 돼요.',   // 있던 문구를 바꿈
'home.stops.title': '가까운 정류장',
'home.stops.side': '{names} 쪽',
'home.stops.toward': '{name} 방면',
'home.stops.walk': '도보 {n}분',
'home.stops.more': '외 {n}개',
'home.stops.all': '버스 {n}개 모두 보기',
'home.stops.rest': '정류장 더 보기',
'home.stops.noBus': '지금 오는 버스가 없어요',
'home.stops.fail': '도착 시간을 불러오지 못했어요. 잠시 후 다시 확인할게요.',
```

- [ ] **Step 3: `HomeStops` 만들기**

- 첫 카드: 이름, 이쪽/길 건너와 도보 시간, 'OO 쪽', 곧 올 버스 3대(번호 · `routeDestName` 방면 · `whenText`), '버스 N개 모두 보기'.
- 나머지 카드: 같은 머리 부분과 버스 번호 6개, 더 있으면 '외 N개'.
- 즐겨찾기 정류장은 이름 앞에 별 아이콘.
- 카드 전체가 버튼이고 누르면 `StationSheet`가 열린다. `onDirections`는 시트를 닫고 `onDest`에 그 정류장을 `Place`(`id: 'stop:<region>-<id>'`, `cat: t('route.kindStop')`)로 넘긴다.
- `useLive`에는 첫 카드의 `busUrl`만 넘긴다. 시트가 열려 있으면 빈 목록을 넘긴다.
- 정류장이 3개보다 많으면 '정류장 더 보기'로 펼친다.
- 카드는 하나의 흰 판 안에 구분선으로 나눈다. 흰 카드를 여러 개 쌓지 않는다.

- [ ] **Step 4: 실패를 알 수 있게 `useLive` 고치기**

한 번도 받은 적 없는 URL이 실패하면 `{ d: null, at }`를 넣는다. 받은 적이 있으면 지금처럼 마지막 값을 지킨다. 바로 다음 조회가 성공하면 값으로 바뀐다. `busesOf`와 `trainsOf`는 `d`가 null이면 빈 목록을 돌려준다(`WayView`가 Task 6까지 쓴다).
`HomeStops`는 값 없음 = 로딩 표시, `d === null` = `home.stops.fail`, 올 버스 없음 = `home.stops.noBus`.

- [ ] **Step 5: `HomeOut`과 `HomePicker` 연결**

- `HomeOut`: 방면 버튼과 목록을 지우고 `useNearStops(near)` + `HomeStops`를 쓴다. 위치 꺼짐 안내는 그대로다. 정류장이 하나도 없으면 지금처럼 `onEmpty()`. `onDest`는 Task 4까지 `location.href = mapTo(p)`.
- `HomePicker`: `const outOn = scene === 'out' && use?.out !== false && !outEmpty;`를 `busLive` 위에 두고, `outOn`이면 `busLive`의 URL을 null로 한다. `outOn`일 때 '버스' 바로가기의 도착 한 줄(`preview(busSrc…)`)은 그리지 않는다. 아래의 `out` 계산도 `outOn`을 쓴다.

- [ ] **Step 6: 화면 확인**

Run: `npx tsc --noEmit && npm test`
Expected: 오류 없음, 전부 PASS (`css-sections` 포함)

미리보기(`npm run build` 후 `tayou-prod-3001`, 위치를 37.415, 126.984로 바꿔서)에서 확인한다.
- 찬우물 이쪽 카드에 도착 시간 3개, 찬우물 길 건너에는 번호만.
- 네트워크 목록에 `/arrivals` 요청이 정류장 1곳만 있다.
- 다른 카드를 누르면 정류장 화면이 열리고, 그동안 첫 카드 조회가 멈춘다. 뒤로 가기로 닫힌다.
- `/arrivals`를 막으면 실패 문구가 나오고 버스 번호는 남는다.
- 휴대폰 크기(375px)와 다크 모드에서 글자가 잘리지 않는다.

- [ ] **Step 7: Commit**

```bash
git add -A components lib/i18n app/globals.css
git commit -m "외출 홈: 방면 목록 대신 가까운 정류장과 오는 버스"
```

---

### Task 3: 홈에서 바로 검색

**Files:**
- Create: `lib/use-search-all.ts`, `components/search-rows.tsx`, `components/HomeSearchSheet.tsx`
- Modify: `components/BusMap.tsx` (검색 효과 3개와 `row`, `stationPlace`, `stopPlace`를 꺼내 쓴다), `components/HomeOut.tsx`

**Interfaces:**
- Consumes: `mergeHits`(`lib/map-search.ts`), `SearchSuggest`, `readRecent`·`saveRecent`(`lib/recent-places.ts`)
- Produces:
  - `useSearchAll(q: string, o: { at: () => LatLng | null; lang: Lang; places: boolean }): { subway: SubwayStation[] | null; places: Place[] | null; stops: Found[] | null; searching: boolean }`
  - `hitRow(h: SearchHit, stops: Found[], t: Tr, lang: Lang): Suggestion`
  - `stationPlace(s: SubwayStation, t: Tr, lang: Lang): Place`, `stopPlace(s: Station, t: Tr): Place`
  - `HomeSearchSheet({ me, onDest, onStop, onClose }: { me: LatLng | null; onDest: (p: Place) => void; onStop: (s: Station) => void; onClose: () => void })`

- [ ] **Step 1: 훅과 줄 만들기를 `BusMap`에서 꺼내기**

동작은 그대로 둔다: 300ms 기다림, 역은 1글자부터, 장소와 정류장은 2글자부터, 글자가 바뀌면 이전 응답을 버림, 장소는 `PLACES_N`개. `BusMap`의 `setResults(null)`·`setSubResults(null)`·`setPlaces(null)`는 `setQ('')`가 대신하므로 지운다. `Found` 타입은 `search-rows.tsx`로 옮긴다. Task 2의 `HomeStops`도 `stopPlace`를 쓰게 바꾼다.

- [ ] **Step 2: 지도 탭이 그대로인지 확인**

Run: `npx tsc --noEmit && npm test`
Expected: 오류 없음, 전부 PASS

지도 탭에서 '강남역'을 검색하면 첫 줄이 지하철 강남역이다. 장소, 정류장, 출발지 바꾸기, 검색어 지우기가 전과 같다.

- [ ] **Step 3: `HomeSearchSheet` 만들기**

`Sheet`(`full`) 안에 `SearchSuggest`. 열리면 입력칸에 포커스. 글자가 없으면 최근 장소를 보여준다(`Clock` 아이콘, `route.recent`). 장소나 역을 고르면 `saveRecent` 후 `onDest`, 정류장을 고르면 `onStop`.

- [ ] **Step 4: `HomeOut` 연결**

검색창을 링크에서 버튼으로 바꿔 시트를 연다. 검색창 아래에 최근 목적지 3개를 버튼으로 놓고, 없으면 줄을 만들지 않는다. `onStop`은 시트를 닫고 `StationSheet`를 연다. 위치가 꺼져 있어도 검색은 된다. 이때 정류장은 도착 정보가 나오고, 목적지는 `mapTo(p)`로 지도 길찾기에 보낸다(출발지를 거기서 고를 수 있다).

- [ ] **Step 5: 화면 확인**

'찬우물' 검색 → 과천 찬우물 두 곳이 방면으로 구분되고, 고르면 오는 버스가 나온다. '강남역' 검색 → 첫 줄이 지하철역이다. 휴대폰 크기에서 키보드가 올라와도 목록이 보인다.

- [ ] **Step 6: Commit**

```bash
git add lib/use-search-all.ts components
git commit -m "외출 홈: 장소·역·정류장을 홈에서 바로 검색"
```

---

### Task 4: 목적지 결과

**Files:**
- Create: `components/HomeTrip.tsx`
- Modify: `lib/trip-options.ts`, `lib/use-trip.ts`, `components/TripSheet.tsx` (`boardName`·`offName`을 export), `components/HomeOut.tsx`, `lib/i18n/dict/home.ts`, `app/globals.css`
- Test: `tests/trip-options.test.ts`

**Interfaces:**
- Consumes: `useTrip`, `guideSteps`(`lib/trip-guide.ts`), `Chips`·`firstText`·`secsOf`·`boardName`·`offName`(`TripSheet.tsx`), `mapTo`
- Produces:
  - `tripPhase(asked: boolean, direct: readonly unknown[] | null, transferDone: boolean): 'idle' | 'finding' | 'done'` (`lib/trip-options.ts`)
  - `HomeTrip({ from, to, onClose }: { from: LatLng; to: Place; onClose: () => void })`

- [ ] **Step 1: 실패하는 테스트 쓰기**

```ts
test('tripPhase: 직통이 없으면 환승 계산이 끝날 때까지 찾는 중', () => {
  assert.equal(tripPhase(false, null, false), 'idle');
  assert.equal(tripPhase(true, null, true), 'finding');
  assert.equal(tripPhase(true, [], false), 'finding');
  assert.equal(tripPhase(true, [], true), 'done');
  assert.equal(tripPhase(true, [1], false), 'done');
});
```

Run: `node --test tests/trip-options.test.ts`
Expected: FAIL, `tripPhase`가 없음

- [ ] **Step 2: `tripPhase`를 만들고 `useTrip`이 쓰게 하기**

`useTrip`에 환승 요청이 끝났는지(성공·실패 모두) 상태를 두고, 출발지·목적지가 바뀌면 되돌린다. `state`는 `tripPhase(!!fromKey && !!toKey, res?.options ?? null, transferDone)`.

Run: `node --test tests/trip-options.test.ts`
Expected: PASS

- [ ] **Step 3: 문구 추가 (한국어만)**

```ts
'home.trip.noChange': '환승 없음', 'home.trip.change': '환승 {n}번',
'home.trip.board': '{name}에서 타기', 'home.trip.off': '{name}에서 내리기',
'home.trip.via': '{name} 바로 앞까지 가는 길이 없어 {station}까지 안내해요. 역에서 {d} 남아요.',
'home.trip.none': '지금 탈 수 있는 길을 찾지 못했어요',
'home.trip.map': '지도에서 길 보기', 'home.trip.clear': '목적지 지우기',
```

- [ ] **Step 4: `HomeTrip` 만들기**

- 머리: 목적지 이름과 ✕(`home.trip.clear`).
- 첫 번째 길: `route.total`, `route.arrive`, 환승 횟수, 그 아래 `guideSteps` 순서의 세로줄. `walk`는 `route.walkAll`, `board`는 `home.trip.board`와 `Chips`(첫 번째 탈것에는 `firstText`), `ride`는 `home.trip.off`, `end`는 그리지 않는다.
- 두 번째 길: 총 시간, `Chips`, 타는 곳 한 줄.
- `trip.walk`가 있으면 걸어서 가는 시간도 한 줄.
- 길도 `walk`도 없고 `trip.err`도 없을 때만 `/api/subway/stations?near=<목적지>`의 첫 역을 찾아 두 번째 `useTrip(from, 역)`을 쓰고 `home.trip.via`를 붙인다. 역이 없거나 역까지도 길이 없으면 `home.trip.none`.
- 맨 아래 `home.trip.map` 링크는 `mapTo(원래 목적지)`. 역까지 안내 중이면 `mapTo(역)`.

- [ ] **Step 5: `HomeOut` 연결**

`dest: Place | null` 상태. `pos`와 `dest`가 있으면 정류장 목록 대신 `HomeTrip`을 그린다. ✕는 `setDest(null)`. `HomeStops`·`HomeSearchSheet`·최근 목적지의 `onDest`가 모두 `setDest`를 쓴다.

- [ ] **Step 6: 화면 확인**

Run: `npx tsc --noEmit && npm test`
Expected: 오류 없음, 전부 PASS

위치 37.415, 126.984에서 확인한다.
- 강남역: 환승 없는 길 2개(3030, 441·541·917).
- 국립현대미술관 과천: 대공원역까지 안내와 남은 거리. 밤에는 다니는 버스가 없어 `home.trip.none`일 수 있으므로 낮(06~22시)에 본다.
- 코엑스: 결과가 나오기 전에 '길을 찾지 못했어요'가 깜빡이지 않는다.
- '지도에서 길 보기'가 같은 목적지로 열린다. ✕를 누르면 정류장 목록으로 돌아온다.
- 지도 탭 길찾기와 '집으로'가 전과 같다.

- [ ] **Step 7: Commit**

```bash
git add lib components tests app/globals.css
git commit -m "외출 홈: 목적지를 고르면 타는 곳부터 내리는 곳까지"
```

---

### Task 5: 서울대공원 위치

**Files:**
- Modify: `lib/attractions.ts` (`geocodeQueries`)
- Test: `tests/attractions.test.ts`
- 운영 DB: `attractions`의 `P005475` 행

**Interfaces:** `geocodeQueries(rows)`의 형태는 그대로다.

- [ ] **Step 1: 실패하는 테스트 쓰기**

```ts
test('geocodeQueries: 서울 밖 주소도 주소로 먼저 찾는다 (서울대공원은 과천)', () => {
  const rows = toRows([raw('ko', 'KO', '서울대공원', '경기 과천시 막계동 159-1')]).get('P5pejiz')!;
  assert.deepEqual(geocodeQueries(rows)[0], { kind: 'address', q: '경기 과천시 막계동 159-1' });
});
```

Run: `node --test tests/attractions.test.ts`
Expected: FAIL, 첫 항목이 `keyword`

- [ ] **Step 2: 주소 조건을 `/^(서울|경기|인천)/`로 바꾸기**

Run: `node --test tests/attractions.test.ts`
Expected: PASS

- [ ] **Step 3: 운영 DB 한 곳 고치기 (실행 직전에 사용자에게 확인)**

```sql
update attractions set lng = 127.013898, lat = 37.436452 where code = 'P005475';
```

Expected: 그 장소의 언어별 행만 바뀐다(5행 이하). 값은 카카오의 서울대공원(경기 과천시 대공원광장로 102) 위치다.

- [ ] **Step 4: 확인과 Commit**

`/api/places?q=서울대공원&lang=ko`의 첫 결과가 과천 위치다(CDN 캐시 때문에 최대 1시간 걸릴 수 있다).

```bash
git add lib/attractions.ts tests/attractions.test.ts
git commit -m "관광지 위치: 서울 밖 주소도 주소로 찾기 (서울대공원)"
```

---

### Task 6: 방면 화면 정리와 문서

**Files:**
- Delete: `components/WayView.tsx`
- Modify: `app/[lang]/way/page.tsx`, `components/HomeOut.tsx`, `components/BusMap.tsx`, `lib/i18n/dict/home.ts`, `app/globals.css` (`.wy-*`, 안 쓰는 `.ho-*`), `docs/PROJECT_SUMMARY.md`

- [ ] **Step 1: 안 쓰는 것 지우기**

`HomeOut.tsx`에서 `useWays`, `wayHref`, `wayTo`, `wayName`, `trainsOf`, `trainUrl`, `stationWhere`, `lineName`과 거기서만 쓰는 타입. `BusMap.tsx`에서 `?stop=…&at=…`로 여는 부분과 `stopFocus`(방면 화면만 썼다). 문구 `home.way.*`와 안 쓰는 `home.out.*`는 네 언어 모두에서 지운다. 지도 탭이 쓰는 `hubLabel`, `home.dir.title`, `home.dir.way`는 남긴다.

`/way`는 이틀 전에 생긴 화면이다. 휴대폰에 남은 주소로 들어오는 사람을 위해 `way/page.tsx`는 `redirect('/')`(`next/navigation`)만 남긴다.

- [ ] **Step 2: 남은 곳이 없는지 확인**

Run: `git grep -nE "WayView|wayHref|useWays|home\.way\.|wy-|HomeDirections"  -- app components lib tests`
Expected: 결과 없음

Run: `npx tsc --noEmit && npm test && npm run build`
Expected: 모두 성공

- [ ] **Step 3: 문서**

`PROJECT_SUMMARY.md`에 3-61을 추가한다: 외출 홈의 새 구성, `/api/places/stops`, 조회량 규칙(홈에서 정류장 1곳), 없앤 화면. 3-60의 방면 목록 설명에는 '3-61에서 바뀜'을 붙인다.

- [ ] **Step 4: 전체 흐름 확인**

로그인 안 한 상태와 즐겨찾기가 있는 상태, 위치 켬·끔·거부, 명동과 찬우물 두 곳에서 홈을 본다. 출근 모드와 '집으로'가 전과 같은지 본다. 콘솔 오류가 없어야 한다.

- [ ] **Step 5: Commit, 배포는 허락받은 뒤**

```bash
git add -A app components lib docs/PROJECT_SUMMARY.md docs/superpowers/specs/2026-12-04-outing-home-design.md docs/superpowers/plans/2026-12-04-outing-home.md
git commit -m "방면 화면 정리, 외출 홈 문서"
```

화면 사진을 보여주고 배포해도 되는지 묻는다. 허락받기 전에는 푸시하지 않는다.
