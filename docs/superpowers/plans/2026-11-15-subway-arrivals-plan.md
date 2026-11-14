# 지하철 도착 정보 + 로그인 즐겨찾기 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 홈을 버스/지하철 고르기 화면으로 바꾸고, 로그인 없이 내 주변 정류장·역의 도착 정보를 바로 보게 하며, 즐겨찾기는 버스·지하철 모두 로그인 전용 계정 저장으로 바꾼다.

**Architecture:** 세 단계로 나눠 단계마다 배포할 수 있게 한다. 1단계: 버스 즐겨찾기를 서버(`bus_favorites`)로 옮긴다 (홈 화면 모양은 그대로). 2단계: 지하철 데이터(역 테이블, 도착 파서, API)를 화면 없이 붙인다. 3단계: 화면(`/` 고르기, `/buses`, `/subway`)과 온보딩을 바꾼다. 지하철 도착은 역마다 서울 실시간 API를 부르고 30초 메모리 캐시 + 하루 호출 수 제한을 둔다 (지금 버스 도착 route와 같은 구조).

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, postgres.js (Supabase), `node --test`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-15-subway-arrivals-design.md`

## Global Constraints

- 새 npm 의존성을 더하지 않는다 (`next`, `react`, `firebase`, `jose`, `postgres`만).
- 이 Next.js는 학습 데이터와 다르다. 페이지·route handler를 새로 쓰기 전에 `node_modules/next/dist/docs/`의 해당 안내를 읽고, 기존 파일(`app/api/stations/[region]/[id]/arrivals/route.ts` 등)과 같은 모양(`params: Promise<…>`)을 따른다.
- 테스트는 `tests/*.test.ts`, `node:test` + `node:assert/strict`, 실행 `npm test`.
- 작업은 브랜치 `subway-arrivals`에서 한다. **`git push`(= 운영 배포), Vercel 환경 변수 추가, 운영 DB 마이그레이션은 사용자 확인 후에만.** 로컬 `.env`의 `DATABASE_URL`은 운영 DB다.
- 화면 문구는 한국어, 지금 테마(어두운 배경, 강조색 `#3ddcff`, `app/globals.css`의 변수)를 쓴다.
- 즐겨찾기: 로그인 전용, 버스·지하철 각각 최대 **8개**, 별명 **12자** 이하, 걸음 시간 **1~30분** 정수.
- 지하철 도착: 역별 캐시 **30초**, 하루 화면 호출 한도 `SUBWAY_SCREEN_LIMIT = 900` (api_usage 이름 `seoul_subway_arrival`), 응답 늦을 때 이중 요청(`fetchHedged`) **쓰지 않음**.
- 정거장 수로 시간 추정: 지하철 **120초/정거장**. 정보 생성 후 **10분**이 넘은 열차는 "정보 지연".
- 걸음 시간 자동 추정: `ceil(직선거리m × 1.3 ÷ 75)` + 지하철이면 **2분**, 1~30분으로 자름.
- 가까운 역: 반경 **2km**, 실시간 지원 역만, 최대 **5개**. 가까운 정류장: `/api/stations?near=…&r=1000`, 최대 5개.
- 키: `SEOUL_SUBWAY_ARRIVAL_KEY` (도착 + 역사마스터). 위치 키는 이번에 안 씀.

## Review Focus

1. **역 이름에 특수문자** (`4·19민주묘지`, `천호(풍납토성)`, `응암순환(상선)`): 도착 API 주소에 넣을 때 깨지지 않아야 한다 → Task 5의 `subwayArrivalUrl` 테스트.
2. **서울 API가 오류 코드로 답할 때** (`INFO-200` 데이터 없음 = 열차 없음, `ERROR-337` 한도 초과 등): 열차 없음은 빈 목록, 나머지는 실패로 구분해야 한다 → Task 5의 `parseSubwayResponse` 테스트.
3. **기기 즐겨찾기 옮기기 중 실패 / 계정에 이미 8개**: 로컬 즐겨찾기를 잃으면 안 되고, 계정에 이미 있는 정류장은 계정 값이 이긴다 → Task 2의 `fitFavorites` 테스트, Task 4의 옮기기 순서(성공 후에만 로컬 삭제).
4. **위치 거부·시간 초과·permissions API 없는 iPhone**: 무한 로딩 없이 "역 찾기" 또는 [위치 허용] 버튼으로 가야 한다 → Task 8의 `previewSource` 테스트.
5. **로그인 후 돌아갈 주소(`next`)를 악용한 외부 이동**: `//evil.com`, `https://…`는 막아야 한다 → Task 4의 `safeNext` 테스트.

---

## 1단계: 버스 즐겨찾기를 계정에 저장

### Task 1: DB 마이그레이션 (세 테이블)

**Files:**
- Create: `db/009-favorites-subway.sql`

**Interfaces:**
- Produces: 테이블 `bus_favorites`, `subway_stations`, `subway_favorites` (스펙 6-1, 6-4, 6-5의 SQL 그대로).

- [ ] **Step 1: 파일 작성.** 스펙 6-1의 `subway_stations`, 6-4의 `subway_favorites`, 6-5의 `bus_favorites`를 이 순서로 (`subway_favorites`가 `subway_stations`를 참조). 셋 다 `enable row level security`. 맨 위 주석: "Run once (Supabase SQL editor). Safe to re-run." 모든 `create`는 `if not exists`.
- [ ] **Step 2: 문법 확인.** 운영 DB에 적용하지 말고, 사용자 확인을 받은 뒤 아래로 적용한다:
  ```bash
  node --env-file=.env -e "import('postgres').then(async ({default:p})=>{const s=p(process.env.DATABASE_URL);await s.file('db/009-favorites-subway.sql');console.log('ok');await s.end()})"
  ```
  Expected: `ok`. 두 번 돌려도 `ok`.
- [ ] **Step 3: Commit** `db: favorites and subway tables (009)`

### Task 2: 즐겨찾기 입력 검사 (순수 함수)

**Files:**
- Create: `lib/favorites-input.ts`
- Test: `tests/favorites-input.test.ts`

**Interfaces:**
- Produces:
  - `MAX_FAVORITES = 8`
  - `type FavFields = { alias?: string | null; walkMin?: number | null; pinnedRoute?: number | null }`
  - `parseFavPatch(body: unknown): { ok: true; value: FavFields } | { ok: false; error: string }`
  - `type BusFavIn = { region: 'gg' | 'seoul'; id: string } & FavFields`
  - `parseBusFavPost(body: unknown): { ok: true; value: BusFavIn[] } | { ok: false; error: string }` (body `{ stops: BusFavIn[] }`)
  - `parseSubwayFavPost(body: unknown): { ok: true; value: { name: string } } | { ok: false; error: string }`
  - `fitFavorites<T>(existingKeys: string[], incoming: T[], keyOf: (t: T) => string): { add: T[]; skipped: T[] }`

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  test('parseFavPatch: trims alias, empty clears, >12 rejected', () => {
    assert.deepEqual(parseFavPatch({ alias: '  집 앞 ' }), { ok: true, value: { alias: '집 앞' } });
    assert.deepEqual(parseFavPatch({ alias: '' }), { ok: true, value: { alias: null } });
    assert.equal(parseFavPatch({ alias: 'ㄱ'.repeat(13) }).ok, false);
  });
  test('parseFavPatch: walkMin integer 1..30 or null; pinnedRoute positive integer or null', () => {
    assert.deepEqual(parseFavPatch({ walkMin: 7, pinnedRoute: 200000085 }), { ok: true, value: { walkMin: 7, pinnedRoute: 200000085 } });
    assert.deepEqual(parseFavPatch({ walkMin: null }), { ok: true, value: { walkMin: null } });
    for (const bad of [0, 31, 2.5, '7']) assert.equal(parseFavPatch({ walkMin: bad }).ok, false, String(bad));
    assert.equal(parseFavPatch({ pinnedRoute: -1 }).ok, false);
    assert.equal(parseFavPatch(null).ok, false);
  });
  test('parseBusFavPost: 1..8 stops, region gg|seoul, id 6-12 digits, optional fields checked', () => {
    assert.equal(parseBusFavPost({ stops: [{ region: 'gg', id: '206000123', alias: '회사', walkMin: 5 }] }).ok, true);
    for (const bad of [{ stops: [] }, { stops: Array(9).fill({ region: 'gg', id: '206000123' }) }, { stops: [{ region: 'busan', id: '206000123' }] }, { stops: [{ region: 'gg', id: '12ab' }] }, { stops: [{ region: 'gg', id: '206000123', walkMin: 99 }] }])
      assert.equal(parseBusFavPost(bad).ok, false);
  });
  test('parseSubwayFavPost: non-empty name up to 30 chars', () => {
    assert.deepEqual(parseSubwayFavPost({ name: ' 역삼 ' }), { ok: true, value: { name: '역삼' } });
    for (const bad of [{}, { name: '' }, { name: 'ㄱ'.repeat(31) }]) assert.equal(parseSubwayFavPost(bad).ok, false);
  });
  test('fitFavorites: keeps account values for existing keys, caps at 8, reports the rest', () => {
    const k = (s: string) => s;
    assert.deepEqual(fitFavorites(['a', 'b'], ['b', 'c'], k), { add: ['c'], skipped: [] });
    assert.deepEqual(fitFavorites(['1','2','3','4','5','6','7'], ['x', 'y'], k), { add: ['x'], skipped: ['y'] });
    assert.deepEqual(fitFavorites(['1','2','3','4','5','6','7','8'], ['x'], k), { add: [], skipped: ['x'] });
  });
  ```
- [ ] **Step 2: 실행해서 실패 확인** `npm test` → `Cannot find module '../lib/favorites-input.ts'`
- [ ] **Step 3: 구현.** 오류 문구: 별명 "별명은 12자까지예요.", 걸음 "걸음 시간은 1~30분이에요.", 그 외 "잘못된 요청이에요." `fitFavorites`에서 이미 있는 키는 `add`에도 `skipped`에도 넣지 않는다.
- [ ] **Step 4: 실행해서 통과 확인** `npm test` → 전부 PASS
- [ ] **Step 5: Commit** `favorites: input checks`

### Task 3: 버스 즐겨찾기 API

**Files:**
- Create: `app/api/favorites/bus/route.ts` (GET, POST)
- Create: `app/api/favorites/bus/[region]/[id]/route.ts` (PATCH, DELETE)

**Interfaces:**
- Consumes: Task 2 전부, `getUserId()` (`lib/session.ts`), `getSql()`.
- Produces:
  - `GET` → `{ favorites: Favorite[] }`, `Favorite` = 지금 `lib/favorites.ts`의 모양: `{ region, id, name, mobile_no, lng, lat, alias?, walkMin?, pinned? }` (`id`는 `station_id::text`, `pinned` ← `pinned_route`를 **number**로 — postgres.js는 bigint를 문자열로 주므로 `Number()`; null인 필드는 빼서 보냄). 정렬 `created_at, station_id`.
  - `POST {stops}` → `{ added: number, skipped: {region,id}[] }`. 전부 못 넣으면 409 `{ error: '즐겨찾기는 8개까지예요.' }`. `stations`에 없는 정류장은 400.
  - `PATCH` body는 `parseFavPatch` → 200 `{ ok: true }`, 없는 즐겨찾기는 404.
  - `DELETE` → 200 `{ ok: true }`.
  - 로그인 안 했으면 모두 401 `{ error: 'login' }` (지금 `app/api/alerts/route.ts`와 같음).

- [ ] **Step 1: 구현.** POST는 한 트랜잭션(`sql.begin`)에서 기존 키 조회 → `fitFavorites` → `insert … on conflict do nothing`. PATCH는 body에 있는 필드만 바꾼다 (`walkMin` → `walk_min`, `pinnedRoute` → `pinned_route`).
- [ ] **Step 2: 확인.** `npm run build` → 타입 오류 없음. (route handler 단위 테스트는 이 저장소에 없다; 동작은 Task 4 끝의 화면 확인에서 본다.)
- [ ] **Step 3: Commit** `api: bus favorites`

### Task 4: 클라이언트 즐겨찾기를 서버로 + 로그인 안내 + 기기 즐겨찾기 옮기기

**Files:**
- Create: `lib/fav-store.ts`
- Create: `lib/next-path.ts`
- Create: `components/LoginNudge.tsx`
- Modify: `lib/favorites.ts` (전체 교체, 내보내는 이름 유지)
- Modify: `components/StationSheet.tsx:22,54`, `components/WalkSheet.tsx` (props 변경), `components/MyBuses.tsx` (WalkSheet 호출부), `app/layout.tsx` (LoginNudge 마운트), `app/login/page.tsx:26`
- Test: `tests/next-path.test.ts`

**Interfaces:**
- Consumes: Task 3 API.
- Produces:
  - `createFavStore<T>(opts: { url: string; keyOf: (t: T) => string; itemUrl: (t: T) => string }): { use(): T[] | null; reload(): Promise<'ok' | 'login' | 'error'>; add(items: T[]): Promise<boolean>; patch(t: T, fields: Record<string, unknown>): Promise<boolean>; remove(t: T): Promise<boolean> }` — `useSyncExternalStore` 기반, 첫 `use()` 때 한 번 불러옴, 바꾸면 화면에 먼저 반영하고 실패하면 되돌림. 로그인 안 했으면 `[]`.
  - `lib/favorites.ts`: 지금 이름 그대로 `Favorite`, `MAX_FAVORITES`, `sameStop`, `favLabel`, `useFavorites`, `toggleFavorite`, `renameFavorite`, `setWalkMin`, `togglePin`, `addFavorites`. 추가: `useLocalFavoriteCount(): number` (아직 안 옮긴 기기 즐겨찾기 수).
  - `requestLogin(reason: string): void` — `window`에 `tayou:login` 이벤트를 보낸다. `LoginNudge`가 받아서 시트를 띄운다.
  - `safeNext(v: string | null): string` — `/`로 시작하고 `//`나 `/\`로 시작하지 않으면 그대로, 아니면 `'/me?welcome=1'`.
  - `WalkSheet` props: `{ label: string; initial: number | null; onSave: (min: number | null) => void; onClose: () => void }`

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  test('safeNext: same-site paths only', () => {
    assert.equal(safeNext('/subway'), '/subway');
    assert.equal(safeNext('/buses?x=1'), '/buses?x=1');
    for (const bad of [null, '', 'subway', '//evil.com', '/\\evil.com', 'https://evil.com']) assert.equal(safeNext(bad), '/me?welcome=1', String(bad));
  });
  ```
- [ ] **Step 2: 실행해서 실패 확인** `npm test`
- [ ] **Step 3: `lib/next-path.ts`, `lib/fav-store.ts` 구현.** fav-store는 401이면 목록을 `[]`로 두고 `'login'`을 돌려준다.
- [ ] **Step 4: `lib/favorites.ts` 교체.** `createFavStore<Favorite>({ url: '/api/favorites/bus', keyOf: f => \`${f.region}:${f.id}\`, itemUrl: f => \`/api/favorites/bus/${f.region}/${f.id}\` })` 위에 지금 함수들을 다시 얹는다. `toggleFavorite`는 로그인 안 했으면(`reload()`가 `'login'`) `requestLogin('자주 타는 정류장을 즐겨찾기할 수 있어요')`. `setWalkMin`·`renameFavorite`·`togglePin`은 `patch`로 (`togglePin`은 같은 노선이면 `pinnedRoute: null`).
  **기기 즐겨찾기 옮기기**: 첫 `reload()`가 `'ok'`이고 localStorage `tayou.favorites`에 항목이 있으면 `POST /api/favorites/bus { stops }`(alias, walkMin, pinned→pinnedRoute 포함) → 200일 때만 localStorage 키 삭제 → `reload()`. 실패하면 로컬은 그대로 두고 다음 접속 때 다시 시도.
- [ ] **Step 5: `LoginNudge` 구현.** 이벤트를 받으면 `Sheet`로 "로그인하면 {reason}" + `<a className="btn block google" href={\`/login?go=1&next=${encodeURIComponent(location.pathname)}\`}>Google로 시작하기</a>`. `app/layout.tsx`의 `<Onboarding />` 옆에 마운트.
- [ ] **Step 6: 로그인 후 돌아가기.** `app/login/page.tsx`: `?go=1`로 구글에 갈 때 `next`를 `sessionStorage`(`tayou.next`)에 넣고, 끝나면 `location.replace(safeNext(sessionStorage 값))`. (`history.replaceState`가 쿼리를 지우므로 저장해 둬야 한다.)
- [ ] **Step 7: 호출부 정리.** `WalkSheet` 새 props로 바꾸고 `MyBuses`에서 `onSave={m => setWalkMin(sel, m)}`, `label={favLabel(sel)}`. WalkSheet 설명 문구에서 "이 기기에만 저장돼요" 삭제. `StationSheet`의 ☆는 그대로 `toggleFavorite`(로그인 안내는 그 안에서).
- [ ] **Step 8: 실행** `npm test` → PASS, `npm run build` → 성공.
- [ ] **Step 9: 화면 확인** (`preview_start {name: "tayou-dev"}`): 로그아웃 상태에서 지도 정류장 ☆ → 로그인 시트. 로그인 상태에서 ☆ 추가/삭제, 별명, 걸음 시간, ★ 고정이 새로고침 후에도 남는지. localStorage에 `tayou.favorites`를 넣고 로그인 상태로 새로고침 → 계정으로 옮겨지고 키가 사라지는지. **주의: 운영 DB에 쓰이므로 확인 후 테스트로 넣은 즐겨찾기는 지운다.**
- [ ] **Step 10: Commit** `favorites: account storage, login nudge, move device favorites`

> **1단계 배포 지점.** 사용자 확인 후 Task 1 마이그레이션 적용 → push. 화면 모양은 그대로이고 즐겨찾기만 계정으로 간다.

---

## 2단계: 지하철 데이터 (화면 없음)

### Task 5: 지하철 도착 파서

**Files:**
- Create: `lib/subway.ts`
- Test: `tests/subway.test.ts`

**Interfaces:**
- Produces:
  - `SUBWAY_PER_STOP_SEC = 120`, `STALE_SEC = 600`
  - `LINES: Record<string, { name: string; color: string }>` — `1001` 1호선 `#0052A4`, `1002` 2호선 `#00A84D`, `1003` 3호선 `#EF7C1C`, `1004` 4호선 `#00A5DE`, `1005` 5호선 `#996CAC`, `1006` 6호선 `#CD7C2F`, `1007` 7호선 `#747F00`, `1008` 8호선 `#E6186C`, `1009` 9호선 `#BDB092`, `1032` GTX-A `#9A6292`, `1063` 경의중앙 `#77C4A3`, `1065` 공항철도 `#0090D2`, `1067` 경춘 `#0C8E72`, `1075` 수인분당 `#FABE00`, `1077` 신분당 `#D4003B`, `1081` 경강 `#003DA5`, `1092` 우이신설 `#B0CE18`, `1093` 서해 `#81A914`, `1094` 신림 `#6789CA`
  - `type SubwayTrain = { no: string; dest: string; kind: string; last: boolean; rawSec: number | null; stops: number | null; arriving: boolean; status: string; at: number }` (`at` = recptnDt의 epoch ms, KST로 해석)
  - `type SubwayDirection = { updn: string; heading: string; trains: SubwayTrain[] }`
  - `type SubwayLine = { id: string; name: string; color: string; directions: SubwayDirection[] }`
  - `parseSubwayResponse(json: unknown): SubwayLine[] | null` — `INFO-000` → 묶은 결과, `INFO-200` → `[]`, 그 외/모양 이상 → `null`
  - `secondsLeft(t: SubwayTrain, now: number): { sec: number | null; estimated: boolean; stale: boolean }`
  - `subwayArrivalUrl(apiName: string, key: string): string` → `http://swopenapi.seoul.go.kr/api/subway/${key}/json/realtimeStationArrival/0/40/${encodeURIComponent(apiName)}`
  - `fetchSubwayArrivals(apiName: string, key: string, f?: typeof fetch): Promise<SubwayLine[] | null>`

- [ ] **Step 1: 실패하는 테스트 작성** (테스트 안에 `row(over)` 도우미: 실제 응답의 한 줄 모양 — `subwayId, updnLine, trainLineNm, statnNm, btrainSttus, barvlDt, btrainNo, bstatnNm, recptnDt, arvlMsg2, arvlMsg3, arvlCd, lstcarAt, ordkey` — 에 기본값을 두고 덮어쓴다)
  ```ts
  const ok = (rows) => ({ errorMessage: { code: 'INFO-000' }, realtimeArrivalList: rows });
  test('parseSubwayResponse: groups by line then updnLine, heading from trainLineNm, 2 trains by ordkey', () => {
    const lines = parseSubwayResponse(ok([
      row({ subwayId: '1002', updnLine: '내선', trainLineNm: '성수행 - 역삼방면', ordkey: '01002성수0', btrainNo: 'A' }),
      row({ subwayId: '1002', updnLine: '내선', trainLineNm: '성수행 - 역삼방면', ordkey: '01001성수0', btrainNo: 'B' }),
      row({ subwayId: '1002', updnLine: '내선', trainLineNm: '성수행 - 역삼방면', ordkey: '01003성수0', btrainNo: 'C' }),
      row({ subwayId: '1077', updnLine: '하행', trainLineNm: '광교행 - 양재방면' }),
    ]))!;
    assert.deepEqual(lines.map(l => l.id), ['1002', '1077']);
    assert.equal(lines[0].name, '2호선');
    assert.equal(lines[0].directions[0].heading, '역삼');
    assert.deepEqual(lines[0].directions[0].trains.map(t => t.no), ['B', 'A']);
  });
  test('parseSubwayResponse: INFO-200 is no trains, other codes and junk are failures', () => {
    assert.deepEqual(parseSubwayResponse({ errorMessage: { code: 'INFO-200' } }), []);
    assert.equal(parseSubwayResponse({ status: 500, code: 'ERROR-337', message: '한도 초과' }), null);
    assert.equal(parseSubwayResponse('oops'), null);
  });
  test('row fields: express, last train, stops from [N], arriving codes, departed dropped', () => {
    const t = (o) => parseSubwayResponse(ok([row(o)]))![0]?.directions[0].trains[0];
    assert.equal(t({ btrainSttus: '급행' }).kind, '급행');
    assert.equal(t({ lstcarAt: '1' }).last, true);
    assert.equal(t({ arvlCd: '99', arvlMsg2: '[5]번째 전역 (선릉)' }).stops, 5);
    assert.equal(t({ arvlCd: '3' }).stops, 1);
    assert.equal(t({ arvlCd: '0' }).arriving, true);
    assert.equal(parseSubwayResponse(ok([row({ arvlCd: '2' })]))!.length, 0);
  });
  test('secondsLeft: barvlDt minus time since recptnDt (KST); stops x120 estimated; stale after 10 min', () => {
    const at = Date.parse('2026-11-15T08:00:00+09:00');
    const tr = (o) => ({ no: '1', dest: '', kind: '일반', last: false, rawSec: null, stops: null, arriving: false, status: '', at, ...o });
    assert.deepEqual(secondsLeft(tr({ rawSec: 300 }), at + 60_000), { sec: 240, estimated: false, stale: false });
    assert.deepEqual(secondsLeft(tr({ rawSec: 30 }), at + 60_000), { sec: 0, estimated: false, stale: false });
    assert.deepEqual(secondsLeft(tr({ stops: 3 }), at), { sec: 360, estimated: true, stale: false });
    assert.deepEqual(secondsLeft(tr({ arriving: true }), at), { sec: 0, estimated: false, stale: false });
    assert.equal(secondsLeft(tr({ rawSec: 300 }), at + 601_000).stale, true);
  });
  test('parse: recptnDt "2026-11-15 08:00:00" is read as KST', () => {
    assert.equal(parseSubwayResponse(ok([row({ recptnDt: '2026-11-15 08:00:00' })]))![0].directions[0].trains[0].at, Date.parse('2026-11-15T08:00:00+09:00'));
  });
  test('subwayArrivalUrl: station names with dots, middle dots, parentheses survive', () => {
    for (const n of ['4·19민주묘지', '천호(풍납토성)', '응암순환(상선)'])
      assert.ok(subwayArrivalUrl(n, 'K').endsWith('/0/40/' + encodeURIComponent(n)));
  });
  ```
- [ ] **Step 2: 실행해서 실패 확인** `npm test`
- [ ] **Step 3: 구현.** `barvlDt`가 `'0'`이면 `rawSec: null`. `status`: 진입/도착 → "진입 중"/"도착", 3·4·5 → "전역 출발/진입/도착", 99 → `arvlMsg2` 그대로 ("[5]번째 전역 (선릉)"). `LINES`에 없는 `subwayId`는 `name: subwayId`, `color: '#5f6570'`. 노선 순서는 `subwayId` 숫자 순. `fetchSubwayArrivals`는 실패·JSON 아님이면 `null`.
- [ ] **Step 4: 실행해서 통과 확인** `npm test` → PASS
- [ ] **Step 5: Commit** `subway: arrival parser`

### Task 6: 지하철역 가져오기

**Files:**
- Create: `lib/subway-stations.ts` (순수 함수)
- Create: `scripts/import-subway-stations.ts`
- Modify: `package.json` (`"import-subway-stations": "node --env-file=.env scripts/import-subway-stations.ts"`)
- Test: `tests/subway-stations.test.ts`

**Interfaces:**
- Consumes: Task 1의 `subway_stations`.
- Produces:
  - `NO_REALTIME = ['인천1호선', '인천2호선', '에버라인선', '의정부선', '김포골드라인', '진접선']`
  - `matchKey(name: string): string` — 끝의 `(…)` 제거, 공백·`.`·`·` 제거, `서울역` → `서울`
  - `type MasterRow = { BLDN_NM: string; ROUTE: string; LAT: string; LOT: string }`
  - `type SubwayStationRow = { name: string; apiName: string; lines: string[]; realtime: boolean; lat: number; lng: number }`
  - `buildStations(master: MasterRow[], realtimeNames: string[], aliases: Record<string, string>): { rows: SubwayStationRow[]; unmatched: string[] }` — 이름으로 묶고 좌표 평균, `apiName`은 `matchKey`가 같은 실시간 `statnNm`, 없으면 `aliases`(실시간 이름 → 역사마스터 이름)를 거꾸로 찾고, 그래도 없으면 역사마스터 이름. `unmatched` = 어떤 역에도 붙지 못한 실시간 이름.

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  test('matchKey: trailing parentheses, dots, spaces, 서울역', () => {
    assert.equal(matchKey('천호(풍납토성)'), '천호');
    assert.equal(matchKey('4.19 민주묘지'), matchKey('4·19민주묘지'));
    assert.equal(matchKey('서울역'), '서울');
  });
  test('buildStations: groups transfer stations, averages coords, lines collected', () => {
    const { rows } = buildStations([
      { BLDN_NM: '강남', ROUTE: '2호선', LAT: '37.4980', LOT: '127.0270' },
      { BLDN_NM: '강남', ROUTE: '신분당선', LAT: '37.4960', LOT: '127.0290' },
    ], ['강남'], {});
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].lines, ['2호선', '신분당선']);
    assert.ok(Math.abs(rows[0].lat - 37.497) < 1e-9 && Math.abs(rows[0].lng - 127.028) < 1e-9);
  });
  test('buildStations: apiName from realtime names, aliases, unmatched reported', () => {
    const m = (n: string, r = '3호선') => ({ BLDN_NM: n, ROUTE: r, LAT: '37.5', LOT: '127' });
    const { rows, unmatched } = buildStations([m('서울역', '1호선'), m('응암', '6호선'), m('천호(풍납토성)', '5호선')],
      ['서울', '응암순환(상선)', '천호', '시우'], { '응암순환(상선)': '응암' });
    const api = Object.fromEntries(rows.map(r => [r.name, r.apiName]));
    assert.deepEqual(api, { '서울역': '서울', '응암': '응암순환(상선)', '천호(풍납토성)': '천호' });
    assert.deepEqual(unmatched, ['시우']);
  });
  test('buildStations: realtime false only when every line is a no-realtime line', () => {
    const { rows } = buildStations([
      { BLDN_NM: '부평', ROUTE: '경인선', LAT: '37.49', LOT: '126.72' }, { BLDN_NM: '부평', ROUTE: '인천1호선', LAT: '37.49', LOT: '126.72' },
      { BLDN_NM: '예술회관', ROUTE: '인천1호선', LAT: '37.45', LOT: '126.70' },
    ], [], {});
    assert.deepEqual(Object.fromEntries(rows.map(r => [r.name, r.realtime])), { 부평: true, 예술회관: false });
  });
  ```
- [ ] **Step 2: 실행해서 실패 확인** `npm test`
- [ ] **Step 3: `lib/subway-stations.ts` 구현.**
- [ ] **Step 4: 스크립트 구현.** 역사마스터 1번(`openapi.seoul.go.kr:8088/{KEY}/json/subwayStationMaster/1/1000/`) + 실시간 일괄 2번(`realtimeStationArrival/0/1000/ALL`, `…/1000/1999/ALL`)에서 `statnNm` 모음 → `buildStations` → 상수 `EXTRA` 3곳(시우, 운정중앙, 한국항공대)을 더한다. EXTRA 좌표·노선은 한 번 찾아서 상수로 적는다 (카카오 키워드 검색 `https://dapi.kakao.com/v2/local/search/keyword.json?query=운정중앙역&category_group_code=SW8`, 헤더 `Authorization: KakaoAK $KAKAO_REST_API_KEY`; 노선은 일괄 응답의 `subwayId` → `LINES` 이름). `insert … on conflict (name) do update` (geom은 기존 스크립트처럼 `st_makepoint(lng, lat)::geography`). 끝에 `unmatched`(EXTRA로 채운 3곳 제외)를 출력. 별칭 상수: `{ '응암순환(상선)': '응암' }` (`신도림지선`은 스펙 11절의 미결 사항이라 붙이지 않고 출력에만 남긴다).
- [ ] **Step 5: 실행해서 통과 확인** `npm test` → PASS
- [ ] **Step 6: 가져오기 실행 (사용자 확인 후, 운영 DB).** `npm run import-subway-stations` → 약 650개 역 저장, `unmatched`에 `신도림지선` 정도만 남는지 확인. 실시간 일괄 2번 + 역사마스터 1번 = 하루 한도에서 3회 사용.
- [ ] **Step 7: Commit** `subway: station import`

### Task 7: 지하철 API (역 찾기, 도착, 즐겨찾기)

**Files:**
- Create: `app/api/subway/stations/route.ts` (가까운 역)
- Create: `app/api/subway/stations/search/route.ts`
- Create: `app/api/subway/arrivals/route.ts`
- Create: `app/api/favorites/subway/route.ts` (GET, POST)
- Create: `app/api/favorites/subway/[name]/route.ts` (PATCH, DELETE)
- Modify: `lib/db.ts` (`export const SUBWAY_SCREEN_LIMIT = 900;` 한 줄, 주석: 활용사례 승인 후 올림)

**Interfaces:**
- Consumes: Task 5 `fetchSubwayArrivals`, `SubwayLine`; Task 2 `parseFavPatch`, `parseSubwayFavPost`, `fitFavorites`, `MAX_FAVORITES`; `parseLngLat` (`lib/geo.ts`); `countCall`.
- Produces:
  - `type SubwayStation = { name: string; lines: string[]; realtime: boolean; lng: number; lat: number; dist?: number }`
  - `GET /api/subway/stations?near=lng,lat` → `{ stations: SubwayStation[] }` (2km, `realtime`만, 가까운 순 5개, `dist`는 미터 정수)
  - `GET /api/subway/stations/search?q=` → `{ stations: SubwayStation[] }` (q에서 끝 "역" 떼고 `name like q || '%'`, 20개, `realtime` 포함). q가 비면 400.
  - `GET /api/subway/arrivals?name=` → `{ lines: SubwayLine[] }`. 없는 역 404, 실시간 미지원 역 200 `{ lines: [], realtime: false }`(호출 안 함), 한도 초과 429 `{ error: 'quota', message: '오늘 지하철 조회 한도에 다 왔어요.' }`, 서울 API 실패 502 `{ error: 'upstream', message: '도착정보를 불러오지 못했어요.' }`.
  - 지하철 즐겨찾기 API: Task 3과 같은 규칙 (401/404/409), `GET` → `{ favorites: { name, lines, realtime, lng, lat, alias?, walkMin? }[] }`. `POST {name}`은 `subway_stations`에 없으면 400.

- [ ] **Step 1: 도착 route 구현.** 지금 `app/api/stations/[region]/[id]/arrivals/route.ts`를 본떠: 역별 30초 `Map` 캐시(같은 `shortcut:` 주석), DB에서 `api_name, realtime` 조회, `countCall(sql, 'seoul_subway_arrival') > SUBWAY_SCREEN_LIMIT` → 429, `fetchSubwayArrivals(api_name, process.env.SEOUL_SUBWAY_ARRIVAL_KEY!)`.
- [ ] **Step 2: 역 찾기 두 route, 지하철 즐겨찾기 두 route 구현.** 가까운 역 쿼리는 `app/api/stations/route.ts`의 `st_dwithin … order by geom <-> …` 모양.
- [ ] **Step 3: 확인.** `npm run build` 성공. 개발 서버에서 `curl "http://localhost:3000/api/subway/arrivals?name=역삼"` → `lines`가 오고, 30초 안에 다시 부르면 `api_usage`의 `seoul_subway_arrival`이 늘지 않음. `curl "http://localhost:3000/api/subway/stations?near=127.0365,37.5006"` → 역삼·강남·선릉 등.
- [ ] **Step 4: Commit** `api: subway stations, arrivals, favorites`

> **2단계 배포 지점 (선택).** 화면이 없어 사용자에게 보이는 변화는 없다. 배포하려면 사용자 확인 후 Vercel에 `SEOUL_SUBWAY_ARRIVAL_KEY`를 먼저 추가.

---

## 3단계: 화면

### Task 8: 위치와 미리보기 고르기 (순수 함수 + 훅)

**Files:**
- Create: `lib/nearby.ts`
- Create: `lib/use-geo.ts`
- Create: `lib/subway-favorites.ts`
- Test: `tests/nearby.test.ts`

**Interfaces:**
- Consumes: Task 4 `createFavStore`, `requestLogin`.
- Produces:
  - `type SubwayFav = { name: string; lines: string[]; realtime: boolean; lng: number; lat: number; alias?: string; walkMin?: number }`
  - `useSubwayFavorites(): SubwayFav[] | null`, `toggleSubwayFavorite(s: { name: string }): void`, `renameSubwayFavorite(s: { name: string }, alias: string): void`, `setSubwayWalkMin(s: { name: string }, min: number | null): void` — `createFavStore({ url: '/api/favorites/subway', keyOf: f => f.name, itemUrl: f => \`/api/favorites/subway/${encodeURIComponent(f.name)}\` })` 위에. 로그인 안 했을 때 `toggleSubwayFavorite` → `requestLogin('자주 가는 역을 즐겨찾기할 수 있어요')`.
  - `walkMinFromDist(m: number, subway: boolean): number`
  - `type GeoState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported'`
  - `previewSource(o: { loggedIn: boolean; favCount: number; geo: GeoState }): 'favorite' | 'nearby' | 'ask' | 'search' | 'wait'`
  - `useGeo(): { state: GeoState; pos: LatLng | null; ask: () => void }` — 시작할 때 `navigator.permissions?.query({ name: 'geolocation' })`, `granted`면 바로 위치를 받음. permissions가 없으면 `'prompt'`(iPhone). `ask()`는 `getCurrentPosition({ enableHighAccuracy: true, timeout: 8000 })` → 성공 `granted`, 거부 `denied`, 시간 초과 `denied`처럼 다룸(역 찾기로 감). geolocation 자체가 없으면 `'unsupported'`.

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  test('walkMinFromDist: x1.3 path, 75m/min, +2 for subway platform, clamped 1..30', () => {
    assert.equal(walkMinFromDist(520, true), 12);   // ceil(520*1.3/75)=10, +2
    assert.equal(walkMinFromDist(520, false), 10);
    assert.equal(walkMinFromDist(0, false), 1);
    assert.equal(walkMinFromDist(5000, true), 30);
  });
  test('previewSource: login favorites first, then location state', () => {
    assert.equal(previewSource({ loggedIn: true, favCount: 2, geo: 'denied' }), 'favorite');
    assert.equal(previewSource({ loggedIn: false, favCount: 2, geo: 'granted' }), 'nearby');
    assert.equal(previewSource({ loggedIn: true, favCount: 0, geo: 'granted' }), 'nearby');
    assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'prompt' }), 'ask');
    assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'unsupported' }), 'search');
    assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'denied' }), 'search');
    assert.equal(previewSource({ loggedIn: false, favCount: 0, geo: 'unknown' }), 'wait');
  });
  ```
- [ ] **Step 2: 실행해서 실패 확인** `npm test`
- [ ] **Step 3: 구현** (`lib/subway-favorites.ts` 포함; 저장소 동작은 Task 4에서 이미 확인된 `createFavStore`라 따로 테스트하지 않는다).
- [ ] **Step 4: 실행해서 통과 확인** `npm test` → PASS
- [ ] **Step 5: Commit** `nearby: walk estimate, preview source, geolocation hook, subway favorites store`

### Task 9: 버스 화면 `/buses` (가까운 정류장 + 로그인 즐겨찾기)

**Files:**
- Create: `app/buses/page.tsx` (`<MyBuses />`만)
- Create: `components/MyAlerts.tsx` (MyBuses의 "내 알림" 부분을 그대로 옮김)
- Modify: `components/MyBuses.tsx`, `app/bus/page.tsx:12` (`href="/buses"`)

**Interfaces:**
- Consumes: Task 4 `useFavorites`, `useLocalFavoriteCount`, `requestLogin`; Task 8 `useGeo`, `walkMinFromDist`; `/api/stations?near`, `sideOf`, `formatDist`, `distM` (`lib/geo.ts`).
- Produces: `MyAlerts({ me, alerts }: { me: Me | undefined; alerts: AlertItem[] })` (Task 10이 홈에서 씀).

- [ ] **Step 1: 맨 위에** `‹ 홈`(`/`) 링크와 `지하철로 전환`(`/subway`) 버튼.
- [ ] **Step 2: 칩 줄.** 맨 앞 "📍 가까운 정류장"(거리 배지), 그 뒤 즐겨찾기, 마지막 "🔍 정류장 찾기"(`/map`). 지금의 빈 즐겨찾기 카드("자주 타는 정류장을 추가하면…")는 없앤다. 선택 규칙: 사용자가 고른 칩 > (로그인 + 즐겨찾기) `pickStartStop` > 가까운 정류장.
- [ ] **Step 3: 가까운 정류장.** `useGeo`가 `granted`면 `/api/stations?near=lng,lat&r=1000`에서 앞 5개. 첫 번째를 열고, 정류장 이름 아래에 나머지 칩 줄(이름 + `sideOf` 또는 정류장 번호 + 거리). `prompt`면 [📍 위치 허용하고 가까운 정류장 보기](`ask`), `denied`/`unsupported`/결과 0개면 "위치를 쓸 수 없어요 · 지도에서 정류장 찾기". 선택된 가까운 정류장은 `{ ...station, walkMin: walkMinFromDist(dist, false) }`로 `MyBusHero`에 넘긴다.
- [ ] **Step 4: 로그인 전용 동작.** 가까운 정류장 화면에는 ★ 고정·별명·걸음 시간 버튼 대신 ☆ 즐겨찾기 버튼(`toggleFavorite`, 로그인 안 했으면 로그인 시트). `useLocalFavoriteCount() > 0`이고 로그인 안 했으면 위에 띠: "로그인하면 저장해 둔 정류장 {n}곳을 계속 쓸 수 있어요" + Google로 시작하기(`/login?go=1&next=/buses`).
- [ ] **Step 5: "내 알림"을 `MyAlerts`로 옮기고** MyBuses에서도 그대로 쓴다.
- [ ] **Step 6: 확인.** `npm run build` 성공. 브라우저(`tayou-dev`, `resize_window` mobile)에서 로그아웃 상태: 위치 허용 → 가까운 정류장 도착 정보, 다른 가까운 정류장 칩 전환, ☆ → 로그인 시트. 위치 거부(`resize_window`로는 안 되니 브라우저 권한 차단) → 지도 안내. 로그인 상태: 즐겨찾기 칩이 먼저 열림.
- [ ] **Step 7: Commit** `buses: nearby stop, login-only favorites`

### Task 10: 홈 고르기 화면, 탭, 온보딩

**Files:**
- Create: `components/HomePicker.tsx`
- Modify: `app/page.tsx` (`<HomePicker />`), `components/TabBar.tsx`, `components/Onboarding.tsx`

**Interfaces:**
- Consumes: Task 4 `useFavorites`; Task 5 `secondsLeft`; Task 7 `/api/subway/stations`, `/api/subway/arrivals`; Task 8 `useGeo`, `previewSource`, `useSubwayFavorites`; Task 9 `MyAlerts`; `pollVisible`, `loadMe`, `loadAlerts`, `pickStartStop`.

- [ ] **Step 1: HomePicker.** 스펙 4-1의 그림대로: wordmark, "무엇을 타세요?", 버스 카드(`/buses`), 지하철 카드(`/subway`), 그 아래 `MyAlerts`. 카드 부제: 버스 "즐겨찾기 N곳 · 알림 N개"(로그아웃이면 "내 주변 정류장"), 지하철 "가까운 역 · {이름} {거리}" 또는 "즐겨찾기 N곳".
- [ ] **Step 2: 미리보기 한 줄.** 각 카드마다 `previewSource`: `favorite` → 첫 즐겨찾기(버스는 `pickStartStop`), `nearby` → 가까운 1곳, `ask` → 카드 안 [📍 위치 허용하고 가까운 역(정류장) 보기] 버튼(`ask`; 카드 링크와 겹치지 않게 `stopPropagation`), `search` → "위치가 꺼져 있어요 · 찾기", `wait` → 스켈레톤. 버스 한 줄: "{정류장} · {노선} {분}"(가장 빠른 `predictTimeSec1`), 지하철 한 줄: "{역} {노선} · {방면} 방면 {분}"(전체에서 `secondsLeft`가 가장 작은 열차, `stale` 제외). `pollVisible`로 30초마다, 홈이 보일 때만.
- [ ] **Step 3: TabBar.** 홈 탭은 `path === '/' || path.startsWith('/buses') || path.startsWith('/subway')`일 때 `aria-current`.
- [ ] **Step 4: 온보딩.** `stepsForDevice()`에서 `'favorites'` 제거 (`Favorites` 컴포넌트와 `addFavorites` import 삭제). `Location` 단계: 제목 "내 주변 정류장과 역을<br/><em>바로</em> 찾아드릴게요", "나중에 할게요" 삭제, 상단 "건너뛰기"는 `step !== 'intro' && step !== 'location'`일 때만. 거부되면 "언제든 설정에서 켤 수 있어요"를 1.5초 보여 주고 다음 단계. 끝 화면: "준비 끝! 홈에서 버스나 지하철을 고르면 내 주변 도착 정보가 바로 보여요" + [홈으로](`/`) 하나 (`hasFavs` 분기 삭제).
- [ ] **Step 5: 확인.** `npm test`, `npm run build`. 브라우저(mobile): 첫 방문(localStorage 비움) → 온보딩 위치 단계에 나중에·건너뛰기가 없음 → 홈 카드 두 개 + 미리보기. 위치 권한 `prompt` 상태에서 홈을 열어도 팝업이 뜨지 않고 버튼만 보임. 탭 바 홈이 `/buses`, `/subway`에서도 켜짐.
- [ ] **Step 6: Commit** `home: bus/subway picker, onboarding location required`

### Task 11: 지하철 화면 `/subway`

**Files:**
- Create: `app/subway/page.tsx`
- Create: `components/Subway.tsx` (화면), `components/SubwaySearch.tsx` (역 찾기 시트)
- Modify: `app/globals.css` (지하철 카드·노선 탭 스타일, 기존 `.card`, `.favs`, `.fav` 재사용)

**Interfaces:**
- Consumes: Task 4 `WalkSheet`(새 props); Task 5 `SubwayLine`, `secondsLeft`, `LINES`; Task 7 API 전부; Task 8 `useGeo`, `walkMinFromDist`, `useSubwayFavorites`, `toggleSubwayFavorite`, `renameSubwayFavorite`, `setSubwayWalkMin`; `etaBand`, `verdict` (`lib/eta.ts`); `pollVisible`; `Sheet`.

- [ ] **Step 1: 화면 뼈대.** 스펙 4-3의 그림대로: `‹ 지하철` + [버스로 전환](`/buses`), 칩 줄(📍 가까운 역 + 즐겨찾기 + 🔍 역 찾기), 처음 열리는 칩 규칙(로그인 + 즐겨찾기 → 첫 즐겨찾기, 아니면 가까운 역), 가까운 역의 "다른 가까운 역" 칩 줄, 위치 상태별 처리(Task 9 Step 3과 같은 문구, "역"으로).
- [ ] **Step 2: 역 머리.** "{별명 또는 이름}역 · 걸어서 {N}분" (가까운 역은 `walkMinFromDist(dist, true)`에 "약", 즐겨찾기는 `walkMin`이 있으면 그 값, 없으면 거리 추정), ☆/★ 즐겨찾기, 즐겨찾기면 ✎ 별명과 걸음 시간(WalkSheet, `onSave={m => setSubwayWalkMin(st, m)}`).
- [ ] **Step 3: 도착 목록.** `/api/subway/arrivals?name=`을 `pollVisible`로 30초마다. 노선이 2개 이상이면 노선 탭(`LINES` 색). 방면 카드: 제목 "{heading} 방면", 열차 2줄 "{분 | 곧} {dest}행 · {status}" + 급행/막차 배지. 분 표시: `secondsLeft` → `sec < 60`이면 "곧", 아니면 `Math.round(sec/60)`분, `estimated`면 앞에 "약", `stale`이면 "정보 지연"(맨 뒤). 걸음 시간이 있고 `sec`가 있으면 카드 아래 판정: `verdict(etaBand(sec, null)!, walkMin*60, stops)` 문구는 `MyBusHero`의 `VERDICT` 문구를 그대로 가져다 쓴다 (내보내기 필요하면 `MyBusHero`에서 export).
- [ ] **Step 4: 빈 상태·오류.** 열차 없음 "지금 이 역에 오는 열차 정보가 없어요", `realtime: false` "이 역의 노선은 실시간 정보를 주지 않아요", 429/502는 서버 `message`. "{시각} 기준 · ↻ 새로고침".
- [ ] **Step 5: 역 찾기 시트(`SubwaySearch`).** 입력할 때마다(250ms 지연) `/api/subway/stations/search?q=`, 결과에 노선 색 점, `realtime: false`는 회색 + "실시간 정보 없음". 고르면 그 역을 연다 (즐겨찾기에 넣지는 않음).
- [ ] **Step 6: 확인.** `npm test`, `npm run build`. 브라우저(mobile): 로그아웃 상태로 `/subway` → 가까운 역 도착 정보, 환승역(강남 등) 노선 탭, 다른 가까운 역 전환, 역 찾기("서울" 검색 → 서울역), ☆ → 로그인 시트(로그인 후 `/subway`로 돌아옴). 로그인 상태: 즐겨찾기 추가 → 다시 열면 그 역이 먼저, 별명·걸음 시간 저장. 1분 동안 열어 두고 `api_usage`의 `seoul_subway_arrival` 증가가 2~3회 이내인지. 스크린샷을 남긴다.
- [ ] **Step 7: Commit** `subway: arrivals screen`

### Task 12: 마무리 확인

- [ ] **Step 1:** `npm test` → 전부 PASS (기존 84개 + 새 테스트).
- [ ] **Step 2:** `npm run build` → 성공.
- [ ] **Step 3: 낮 시간 데이터 확인** (스펙 11절): 광명, 대화, 경춘선(예: 가평), 경강선(예: 경기광주), 우이신설선(예: 북한산우이), 신림선(예: 신림) 도착 응답. 비면 `NO_REALTIME`에 그 노선을 더하고 가져오기를 다시 돌린다.
- [ ] **Step 4:** 스펙 8절 배포 순서를 사용자에게 보여 주고, 확인을 받은 항목만 실행한다 (마이그레이션 → 역 가져오기 → Vercel 환경 변수 → push).
