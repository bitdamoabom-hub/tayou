# 지도 탭 통합 검색 + 상세 패널 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 지도 탭 검색창 하나로 지하철역·장소·버스 정류장을 함께 찾고, 무엇을 누르든 상세 패널이 먼저 뜨며, 길찾기와 도착 정보는 버튼으로 고르게 한다.

**Architecture:** 검색 결과 조립은 순수 함수 `mergeHits`(`lib/map-search.ts`)로 뽑아 테스트한다. 장소·지하철역 패널은 새 `components/PlaceSheet.tsx`가 맡는다(기존 `Sheet` 사용). 버스 정류장은 기존 `StationSheet`에 「길찾기」 버튼만 더한다. `BusMap`은 세 검색을 늘 함께 부르고, `onPick`에서 종류별 패널을 연다. 지도 인스턴스와 `goTo`/`TripSheet`는 그대로 둔다.

**Tech Stack:** Next.js (이 저장소 버전, AGENTS.md: 코드 쓰기 전에 `node_modules/next/dist/docs/` 확인), React client components, `node --test` (Node 24 type stripping), Kakao Local API.

**Spec:** `docs/superpowers/specs/2026-11-29-map-search-detail-design.md`

## Global Constraints

- 카카오 지도는 한 방문에 한 번만 만든다 (`lib/kakao.ts` keptMap). 새 지도·새 `createMapView` 호출 금지.
- 지금 지도 탭 기능을 깨지 않는다: 반경 칩, 버스/지하철 핀 보기, 가장 가까운 역 카드, 정류장 시트(도착·즐겨찾기·알림), OSM/목록 대체 화면, `?find=1`, `/map?go`, `/map?to=`.
- 같은 줄이 언어에 따라 다른 일을 하면 안 된다.
- 버스 정류장 도착 정보까지 탭 수가 지금보다 늘면 안 된다 (정류장 줄 → 바로 `StationSheet`).
- 결과 순서: 지하철역 최대 3 → 장소 최대 3 → 버스 정류장 나머지.
- 화면에 나오는 정류장 이름은 `stopTitle`/`stopLabel`, 역 이름은 `stationLabel`/`stationName`, 노선은 `lineName`을 거친다.
- 새 문구는 ko/en/zh/ja 4개 언어 모두 (`tests/i18n.test.ts`가 키 누락을 잡는다).
- 배포(push)는 사용자 승인 후에만. 커밋은 main에 해도 된다.

## Review Focus

- **늦게 온 검색 응답:** "사당"을 치고 바로 "사당역"으로 고치면 앞 요청의 결과가 뒤 결과를 덮으면 안 된다 → 각 effect가 cleanup에서 AbortController/타이머를 끊는다 (Task 5 수동 확인 항목).
- **1글자 검색:** 지하철은 1글자부터, 장소·버스는 2글자부터. "강"이면 역 줄만 나와야 하고 오류가 나면 안 된다 → `mergeHits`가 null 섞인 입력을 받는 테스트 (Task 2).
- **장소 API 실패(502):** 카카오가 실패해도 역·정류장 줄은 그대로 나와야 한다 → `mergeHits(subway, null, bus)` 테스트 (Task 2).
- **위치 권한 없음:** 내 위치가 없으면 패널 거리 표시를 빼고(지도 중심 거리를 "내 거리"로 보이지 않기), 「길찾기」는 지금 TripSheet의 "위치 켜기" 안내로 간다 (Task 4 Step 확인).
- **목록 엔진(지도 없음)/`?find=1`:** 패널이 지도 없이도 열리고, `find`면 지도를 연 뒤 패널을 띄운다 (Task 5 수동 확인).

---

### Task 1: 장소 API — 카카오 지하철역 빼기, 명소 한국어 이름 남기기

**Files:**
- Modify: `lib/attractions.ts` (`Place` 타입 line 8, `mergePlaces` line 66-70, 새 `fromKakao`)
- Modify: `app/api/places/route.ts:25-36` (`kakaoPlaces`가 `fromKakao` 사용)
- Test: `tests/attractions.test.ts`

**Interfaces:**
- Produces: `export type Place = { id: string; name: string; ko?: string; addr: string; cat: string; lng: number; lat: number; dist: number | null }`
- Produces: `export function fromKakao(docs: Record<string, string>[]): Place[]` — `category_group_code === 'SW8'` 문서를 빼고 지금 `kakaoPlaces`의 매핑을 그대로 한다.
- Produces: `mergePlaces`가 명소의 `ko`를 지우지 않고 남긴다 (패널의 한국어 이름 줄에 씀).

- [ ] **Step 1: 실패하는 테스트**

```ts
test('fromKakao: subway stations (SW8) dropped, others mapped', () => {
  const docs = [
    { id: '1', place_name: '사당역 2호선', category_group_code: 'SW8', category_group_name: '지하철역', x: '126.98', y: '37.47', road_address_name: '', address_name: 'a', distance: '120' },
    { id: '2', place_name: '사당역 스타벅스', category_group_code: 'CE7', category_group_name: '카페', x: '126.98', y: '37.47', road_address_name: 'r', address_name: 'a', distance: '' },
  ];
  assert.deepEqual(fromKakao(docs).map(p => p.id), ['2']);
  assert.equal(fromKakao(docs)[0].dist, null);
  assert.equal(fromKakao(docs)[0].cat, '카페');
});

test('mergePlaces keeps the attraction Korean name', () => {
  const a = { id: 'att:1', name: 'Gyeongbokgung Palace', ko: '경복궁', addr: '', cat: '', lng: 126.977, lat: 37.579, dist: null };
  assert.equal(mergePlaces([a], [])![0].ko, '경복궁');
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/attractions.test.ts` → FAIL (`fromKakao` 없음, `ko` undefined)
- [ ] **Step 3: 구현** — `fromKakao`를 `lib/attractions.ts`에 두고 `kakaoPlaces`는 `return fromKakao(d.documents)`. `mergePlaces`는 `attr`를 그대로 펼친다(`ko` 유지). 기존 `mergePlaces` 테스트가 `ko` 없는 결과를 기대하면 그 기대값을 고친다.
- [ ] **Step 4: 통과 확인** — Run: `node --test tests/attractions.test.ts` → PASS
- [ ] **Step 5: 커밋** — `git add lib/attractions.ts app/api/places/route.ts tests/attractions.test.ts && git commit -m "장소 검색: 카카오 지하철역 빼고 명소 한국어 이름 남기기"`

---

### Task 2: 검색 결과 조립 `mergeHits`

**Files:**
- Create: `lib/map-search.ts`
- Test: `tests/map-search.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Hit<S, P, B> = { kind: 'subway'; v: S } | { kind: 'place'; v: P } | { kind: 'bus'; v: B };
  export const SUBWAY_N = 3, PLACES_N = 3;
  export function mergeHits<S, P, B>(subway: S[] | null, places: P[] | null, bus: B[] | null): Hit<S, P, B>[] | null;
  ```
  셋 다 `null`이면 `null`(아직 검색 안 함). 아니면 subway 앞 3 → places 앞 3 → bus 전부. 제네릭이라 `components/`의 타입을 lib로 끌어오지 않는다.

- [ ] **Step 1: 실패하는 테스트**

```ts
test('mergeHits: subway 3, places 3, then every stop', () => {
  const h = mergeHits(['s1', 's2', 's3', 's4'], ['p1', 'p2', 'p3', 'p4'], ['b1', 'b2'])!;
  assert.deepEqual(h.map(x => `${x.kind}:${x.v}`), ['subway:s1', 'subway:s2', 'subway:s3', 'place:p1', 'place:p2', 'place:p3', 'bus:b1', 'bus:b2']);
});
test('mergeHits: null means not searched; a failed or short source just drops out', () => {
  assert.equal(mergeHits(null, null, null), null);
  assert.deepEqual(mergeHits(['강남'], null, null)!.map(x => x.kind), ['subway']);   // 1 letter: only subway searched
  assert.deepEqual(mergeHits([], null, ['b'])!.map(x => x.kind), ['bus']);          // places API failed
  assert.deepEqual(mergeHits([], [], []), []);                                      // searched, nothing found
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/map-search.test.ts` → FAIL (모듈 없음)
- [ ] **Step 3: 구현** — `lib/map-search.ts`에 위 시그니처.
- [ ] **Step 4: 통과 확인** — Run: `node --test tests/map-search.test.ts` → PASS
- [ ] **Step 5: 커밋** — `git add lib/map-search.ts tests/map-search.test.ts && git commit -m "지도 검색: 역·장소·정류장 결과 순서 조립 함수"`

---

### Task 3: 문구(4개 언어) + 정류장 시트 「길찾기」 버튼

**Files:**
- Modify: `lib/i18n/dict/route.ts` (ko 블록과 en/zh/ja 블록 각각)
- Modify: `lib/i18n/dict/bus.ts` (`bus.map.phSubway` 옆, 4개 언어)
- Modify: `components/StationSheet.tsx:26, 64-73`
- Test: `tests/i18n.test.ts` (기존, 키 누락 검사)

**Interfaces:**
- Produces 문구 키 (값은 그대로 쓴다):

  | 키 | ko | en | zh | ja |
  |---|---|---|---|---|
  | `route.directions` | 길찾기 | Directions | 路线 | 行き方 |
  | `route.arrivals` | 도착 정보 | Arrivals | 到站信息 | 到着情報 |
  | `route.nearby` | 근처 | Nearby | 附近 | 近く |
  | `route.kindSubway` | 지하철역 | Subway station | 地铁站 | 地下鉄駅 |
  | `route.kindStop` | 버스 정류장 | Bus stop | 公交车站 | バス停 |
  | `bus.map.phAll` | 장소, 역, 정류장 검색 | Search places, stations, stops | 搜索地点、车站、公交站 | 場所・駅・バス停を検索 |
  | `bus.map.searchAll` | 장소·역·정류장 검색 | Search places, stations and stops | 搜索地点、车站和公交站 | 場所・駅・バス停の検索 |

  명소 종류 이름은 기존 `route.attraction`을 쓴다.
- Produces: `StationSheet({ station, onClose, onDirections }: { station: Station; onClose: () => void; onDirections?: () => void })` — `onDirections`가 있을 때만 `sheet-head`의 즐겨찾기 버튼 옆에 `route.directions` 버튼을 그린다. 다른 화면(즐겨찾기 등)은 prop을 안 넘기므로 그대로다.

- [ ] **Step 1:** 위 키를 4개 언어 블록에 넣는다.
- [ ] **Step 2:** Run: `node --test tests/i18n.test.ts` → PASS
- [ ] **Step 3:** `StationSheet`에 `onDirections?` 버튼 추가 (아이콘 `Navigation` 또는 기존 TripSheet가 쓰는 lucide 아이콘, 버튼 클래스는 같은 머리의 `.star`와 같은 크기).
- [ ] **Step 4:** Run: `npx tsc --noEmit -p .` → 이번 변경 파일에서 새 오류 없음 (`.next/types`의 기존 오류는 무시)
- [ ] **Step 5: 커밋** — `git commit -m "지도 상세 패널 문구 4개 언어, 정류장 시트에 길찾기 버튼"`

---

### Task 4: 장소·지하철역 상세 패널 `PlaceSheet`

**Files:**
- Create: `components/PlaceSheet.tsx`
- Modify: `app/globals.css` (TripSheet `.ts-*` 근처에 `.ps-*` 몇 줄; 기존 카드·버튼 클래스 `.card`, `.btn`, `.sheet-head`를 먼저 쓴다)

**Interfaces:**
- Consumes: `Place`(Task 1, `ko?` 포함), `SubwayStation`(`lib/subway.ts`), `Station`(`components/StationSheet.tsx`), 문구 키(Task 3), `Sheet`(`components/Sheet.tsx`).
- Produces:
  ```ts
  export type Detail = { kind: 'place'; p: Place } | { kind: 'subway'; s: SubwayStation };
  export type Near = { kind: 'subway'; s: SubwayStation } | { kind: 'bus'; s: Station };
  type Props = { detail: Detail; me: LatLng | null; onDirections: () => void; onPickNear: (n: Near) => void; onClose: () => void };
  export default function PlaceSheet(props: Props): JSX.Element;
  ```
- 내용:
  - 제목: 장소는 `p.name`, 역은 `stationLabel(s.name, lang)`.
  - 둘째 줄: 외국어 화면이면 한국어 이름(장소 `p.ko`, 역 `s.name`) · 종류(장소 `p.cat || t('route.attraction')`, 역은 `s.lines.map(l => lineName(l, lang))` 노선 색 칩) · 거리(`me`가 있을 때만 `formatDist(distM(me, 위치))`).
  - 버튼: `[route.directions]`(주 버튼, `onDirections`), 역이면 `[route.arrivals]` → `router.push('/subway?station=' + encodeURIComponent(s.name))`.
  - 장소일 때만 "근처": `snapNear(p)`로 `/api/subway/stations?near=lng,lat` 와 `/api/stations?near=lng,lat&r=1000` 을 함께 불러(AbortController, `p.id`가 바뀌면 끊음) 역 먼저, 정류장 다음으로 합쳐 앞 3개. 각 줄은 이름(`stationLabel` / `stopTitle`) + 거리(장소에서), 누르면 `onPickNear`. 둘 다 비면 "근처" 칸을 그리지 않는다. 정류장 이름 번역이 늦게 와도 다시 그리도록 `useStopNames()`.
- 키보드: `Sheet`의 Esc/닫기 동작 그대로. 버튼은 일반 `<button>`이라 Tab 이동이 된다.

- [ ] **Step 1:** `PlaceSheet.tsx` 작성.
- [ ] **Step 2:** Run: `npx tsc --noEmit -p .` → 새 오류 없음
- [ ] **Step 3: 커밋** — `git add components/PlaceSheet.tsx app/globals.css && git commit -m "지도 탭: 장소·지하철역 상세 패널"`

(화면 확인은 Task 5에서 연결한 뒤 한다.)

---

### Task 5: `BusMap` 연결 — 통합 검색, 누르면 패널

**Files:**
- Modify: `components/BusMap.tsx` (검색 effect 225-247 · 장소 effect 250-260 · `goTo` 271 · 목록/onPick 311-357 · 시트 렌더 406-413)

**Interfaces:**
- Consumes: `mergeHits`, `PLACES_N`(Task 2; BusMap의 로컬 `PLACES_N` 상수는 지운다), `PlaceSheet`/`Detail`/`Near`(Task 4), `StationSheet onDirections`(Task 3), 문구(Task 3).

- [ ] **Step 1: 검색** — 검색 effect에서 `mode` 분기를 없앤다. 글자가 1자 이상이면 지하철 검색, 2자 이상이면 버스 검색, 장소 effect는 그대로(2자 이상). 세 결과 state(`subResults`, `places`, `results`)는 그대로 두고, 목록은 `mergeHits(subResults, places, results)`로 만든다. effect 의존성에서 `mode`를 뺀다. 각 effect는 cleanup에서 타이머와 요청을 끊어 늦게 온 응답이 새 결과를 덮지 않게 한다(지금 버스·지하철 effect는 타이머만 끊는다 → `AbortController` 추가). `searching`은 세 요청 중 하나라도 진행 중이면 true.
- [ ] **Step 2: 줄 모양** — 줄 제목·메타는 지금 규칙 그대로(역: `stationName` + 한국어·노선·시간표, 정류장: `stopTitle` + `stopKo`·방향·지역·번호·거리). 장소 줄 메타에서 `t('route.goHere')`를 빼고 `[p.ko(외국어 화면일 때), p.cat, 거리]`. 검색창 placeholder/ariaLabel은 `bus.map.phAll`/`bus.map.searchAll` 하나로.
- [ ] **Step 3: 누르면** — `detail` state(`Detail | null`) 추가. `onPick`:
  - 빈 검색창 추천(`sug`) → `track('tour_pick', …)` 유지, `openDetail({ kind: 'place', p: sug[i].place })`.
  - `subway` → `openDetail({ kind: 'subway', s })`, `place` → `openDetail({ kind: 'place', p })`, `bus` → 지금 `pick(s)`(정류장 시트, 탭 수 그대로).
  - `openDetail(d)`: `find`면 `showMap()` 먼저(지금 `goTo`와 같음), 검색어·결과 비우기, `input.blur()`, `view.current?.center(위치)`, `view.current?.setHighlight(위치)`, `setSelected(null)`, `setDetail(d)`.
  - `closeDetail()`: `setDetail(null)`, `setHighlight(null)`.
- [ ] **Step 4: 길찾기로** — 패널의 `onDirections`와 정류장 시트의 `onDirections`는 `goTo(place)`를 부른다. 이름은 화면 언어로:
  - 장소: `p` 그대로.
  - 역: `{ id: \`sub:${s.name}\`, name: stationLabel(s.name, lang), addr: '', cat: t('route.kindSubway'), lng: s.lng, lat: s.lat, dist: null }`
  - 정류장: `{ id: \`stop:${s.region}-${s.id}\`, name: stopTitle(s), addr: '', cat: t('route.kindStop'), lng: s.lng, lat: s.lat, dist: null }`
  - `goTo`에서 `setDetail(null)`도 한다. `onPickNear`: 역 → `openDetail({ kind: 'subway', s })`, 정류장 → `closeDetail()` 후 `pick(s)`.
- [ ] **Step 5: 렌더** — `{detail && !dest && <PlaceSheet …/>}`, `<StationSheet … onDirections={() => goTo(stopPlace(selected))} />`. 패널이 떠 있을 때는 가장 가까운 역 카드(`map-card`)를 숨긴다(`!detail` 조건 추가). 버스/지하철 칩·반경 칩은 지도 핀만 바꾸고 검색과는 무관하다 (`setMode`가 검색을 다시 부르지 않음).
- [ ] **Step 6: 그대로인지** — `/map?to=`는 지금처럼 바로 `goTo`. `/map?go`는 포커스만. 지도 핀 클릭(정류장 → 시트, 역 → 역 화면)은 그대로.
- [ ] **Step 7: 전체 테스트** — Run: `npm test` → 모두 PASS. Run: `npx tsc --noEmit -p .` → 새 오류 없음.
- [ ] **Step 8: 화면 확인** — `preview_start {name: "tayou-dev"}`, `/map` (한국어), `/ja/map`(또는 앱의 일본어 경로):
  - `사당` → 맨 위 역 "사당"(ja: サダン) → 패널 → [길찾기]로 TripSheet, 목적지 칸 `サダン`. [도착 정보] → `/subway?station=사당`.
  - 한국어 `사당`: 카카오 "사당역 2호선" 줄이 없다.
  - `경복궁` → 장소 줄 → 패널 → 근처에 경복궁역·정류장 → 정류장 누르면 정류장 시트 + 「길찾기」.
  - 정류장 줄 → 바로 정류장 시트(도착 정보), 「길찾기」 버튼 보임.
  - `강`(1자) → 역 줄만, 오류 없음. `사당` 치고 곧바로 `사당역` → 마지막 검색 결과만.
  - 빈 검색창 추천 → 패널. `/map?to=…` → 바로 길찾기. `/map?find=1` → 결과 누르면 지도 열리고 패널.
  - 위치 권한 끈 상태: 패널에 거리 없음, [길찾기] → "위치 켜기" 안내.
  - 들어와서 나갈 때까지 카카오 지도 생성 1번: 네트워크에서 `dapi.kakao.com/v2/maps/sdk` 로드 1번, 콘솔 오류 없음.
  - 스크린샷으로 남긴다.
- [ ] **Step 9: 커밋** — `git add components/BusMap.tsx && git commit -m "지도 탭: 검색 하나로 역·장소·정류장, 누르면 상세 패널에서 길찾기·도착 정보"`

---

### Task 6: 문서 정리

**Files:**
- Modify: `docs/superpowers/plans/2026-11-29-search-vs-route.md` 맨 위에 "→ 시안 B로 대체: specs/2026-11-29-map-search-detail-design.md" 한 줄
- Modify: `components/BusMap.tsx` 맨 위 주석(2-4줄)에 "2026-11-29 시안 B: 통합 검색 + 상세 패널" 한 줄

- [ ] **Step 1:** 두 줄 추가.
- [ ] **Step 2: 커밋** — 설계 문서·이 계획·이전 계획 메모를 함께: `git add docs/superpowers && git commit -m "지도 탭 통합 검색 설계·계획 문서"`
