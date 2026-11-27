# 길찾기 관광지 검색 (서울시 관광 명소) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 길찾기 목적지 검색에서 서울시 관광 명소를 한·영·중·일 어느 언어로 쳐도 찾게 한다. 카카오는 景福宫·南山首尔塔 같은 중국어·일본어 검색에 결과가 없다(2026-11-27 확인).

**Architecture:** 스크립트가 서울 열린데이터 `TbVwAttractions`(약 2,600행 = 장소 578곳 × 최대 5개 언어)를 받는다. 장소마다 카카오로 좌표를 한 번 찾아서 `attractions` 표에 넣는다. `/api/places`는 카카오 키워드 검색과 이 표의 이름 검색을 같이 돌린다. 관광지를 맨 위에 최대 3곳 두고, 이름은 사용자 언어로 보여 준다.

**Tech Stack:** Next.js route handler, Postgres (`getSql`), Kakao Local REST (address·keyword), node:test.

**Spec:** 따로 없음. 2026-11-27 대화가 근거다.
- 사용자 요청: "들어있는 데이터 이거 검색에 나올 수 있게, 좌표로 바꿔서 db에 넣어놓고 가져오면 되는 거 같네"
- API 조사 결과: 525곳 × 5개 언어, 좌표 없음, 같은 장소는 `POST_URL` 끝 코드가 언어 앞 2글자만 다름(`KOP5pejiz`·`ENP5pejiz`·`JPP5pejiz`·`CNP5pejiz`·`TCP5pejiz`)
- 좌표 시험: 578곳 중 주소로 336곳, 한국어 이름으로 171곳, 못 찾음 71곳(그중 53곳은 한국어 행이 없음)

## Global Constraints

- 키는 `.env`의 `SEOUL_OPENAPI_KEY`에 둔다. 스크립트만 쓰고 Vercel에는 넣지 않는다.
- 언어 코드: API `ko`·`en`·`ja`·`zh-CN`·`zh-TW` ↔ 앱 `ko`·`en`·`ja`·`zh`(간체).
- 이름 고르는 순서: 앱 언어 → (zh면 zh-CN 다음 zh-TW) → en → ko → 아무거나.
- 장소 키 `code`: `POST_URL`의 `?` 앞 마지막 경로 조각에서 앞 2글자를 뺀 것(`63SkyPicnic/KOP5pejiz` → `P5pejiz`).
- 좌표가 없는 장소는 표에는 넣되(`lng`·`lat` null) 검색에는 안 나온다.
- 운영 DB에 표를 만들고 가져오는 일은 사용자에게 먼저 묻는다(가져오기 때 카카오 호출 약 600~1,200회).
- 공공누리 유형(상업 이용·출처 표시)은 배포 전에 열린데이터광장 데이터 화면에서 확인하고 사용자에게 알린다.
- 화면 문구는 `lib/i18n` 사전으로 4개 언어를 넣는다(`npm run check:i18n -- --strict` 통과).

## Review Focus

1. 번체로 친 景福宮 → zh-TW 이름에 걸리고, 중국어 사용자에게는 간체 이름(zh-CN)으로 보여야 한다 (Task 1 `pickName` 테스트, Task 3 확인 단계).
2. 검색어에 `%`·`_`가 있어도 전부 맞는 걸로 처리되면 안 된다 (Task 1 `likePattern` 테스트).
3. 카카오가 실패해도 관광지가 걸리면 200으로 보여 준다. 둘 다 없을 때만 502 (Task 1 `mergePlaces` 테스트).
4. 카카오 결과와 관광지가 같은 곳이면 한 번만 나와야 한다 (Task 1 `mergePlaces` 테스트).
5. CDN이 한 언어 결과를 다른 언어 사용자에게 주면 안 된다. 그래서 언어를 URL에 넣는다 (Task 3).

---

### Task 1: 관광지 데이터 다루는 순수 함수

**Files:**
- Create: `lib/attractions.ts`
- Test: `tests/attractions.test.ts`
- Modify: `scripts/check-i18n.mjs` (허용 목록에 `attractions` 추가: 한글 정규식과 '서울' 비교가 들어감)

**Interfaces:**
- Produces:
  - `type RawAttraction = { POST_URL: string; LANG_CODE_ID: string; POST_SJ: string; ADDRESS: string; NEW_ADDRESS: string; CMMN_USE_TIME: string; CMMN_RSTDE: string; SUBWAY_INFO: string; TAG: string }`
  - `type AttractionRow = { code: string; lang: string; name: string; addr: string; useTime: string; closed: string; subwayInfo: string; tags: string; url: string }` (모든 문자열 trim, `url`은 `?` 앞까지)
  - `placeCode(postUrl: string): string`
  - `toRows(raw: RawAttraction[]): Map<string, AttractionRow[]>` (code별로 묶음)
  - `geocodeQueries(rows: AttractionRow[]): { kind: 'address' | 'keyword'; q: string }[]`: 순서는 (1) 어느 언어든 '서울'로 시작하고 한글이 든 `addr`, (2) ko `name` 키워드, (3) en `name` 키워드
  - `pickName<T extends { lang: string }>(rows: T[], lang: Lang): T`
  - `likePattern(q: string): string` (`\`·`%`·`_`를 escape하고 앞뒤에 `%`)
  - `mergePlaces(attr: Place[], kakao: Place[] | null): Place[] | null`: attr를 앞에 두고, 이름이 같고(공백 무시) 300m 안인 카카오 결과는 뺀다. kakao가 null이고 attr도 비면 null
  - `Place`는 지금 `components/RoutePlanner.tsx`의 모양을 `lib/attractions.ts`로 옮겨 export한다: `{ id; name; addr; cat; lng; lat; dist: number | null }`

- [ ] **Step 1: 실패하는 테스트 쓰기** (`tests/attractions.test.ts`)

```ts
test('placeCode: language prefix off, query off', () => {
  assert.equal(placeCode('https://korean.visitseoul.net/attractions/63SkyPicnic/KOP5pejiz?utm_source=x'), 'P5pejiz');
  assert.equal(placeCode('https://english.visitseoul.net/attractions/63SkyPicnic/ENP5pejiz'), 'P5pejiz');
});
test('toRows: one place, five languages, trimmed', () => { /* KO/EN/JP/CN/TC 행 5개 → map.get('P5pejiz').length === 5, name 앞뒤 공백 없음 */ });
test('geocodeQueries: Seoul Korean address first, then ko name, then en name', () => {
  // ko addr '서울 영등포구 여의도동 60', en addr 영어 → [{address,'서울 영등포구 여의도동 60'},{keyword,'63 스카이피크닉'},{keyword,'63 Sky Picnic'}]
  // 한국어 행이 없고 en addr가 '서울 중구 을지로3가 347-3'이면 그 주소가 첫째
});
test('pickName: zh shows zh-CN, falls back to zh-TW, en, ko', () => {
  // [ko, en, zh-TW, zh-CN] + 'zh' → zh-CN;  [ko, en, zh-TW] + 'zh' → zh-TW;  [ko, en] + 'ja' → en;  [ko] + 'en' → ko
});
test('likePattern escapes wildcards', () => {
  assert.equal(likePattern('63%_\\'), '%63\\%\\_\\\\%');
});
test('mergePlaces: attractions first, same place from Kakao once, Kakao failing alone still answers', () => {
  // attr 경복궁(126.977,37.5796) + kakao [경복궁 같은 좌표 50m 옆, 경복궁 주차장] → [attr 경복궁, 경복궁 주차장]
  // mergePlaces([], null) === null;  mergePlaces([a], null) → [a];  mergePlaces([], []) → []
});
```

- [ ] **Step 2: 실패 확인** — `node --test tests/attractions.test.ts` → `does not provide an export named` 로 실패.
- [ ] **Step 3: `lib/attractions.ts` 구현.** 거리는 `lib/geo.ts` `distM`. `RoutePlanner.tsx`는 `Place`를 여기서 import.
- [ ] **Step 4: 통과 확인** — 같은 명령, 전부 통과. `npm run check:i18n -- --strict` 통과.

### Task 2: 표와 가져오기 스크립트

**Files:**
- Create: `db/046-attractions.sql`
- Create: `scripts/import-attractions.ts`, `package.json`에 `"import-attractions": "node --env-file=.env scripts/import-attractions.ts"`
- Modify: `.env.example`에 `SEOUL_OPENAPI_KEY=` 한 줄

**Interfaces:**
- Consumes: Task 1 `toRows`, `geocodeQueries`, `RawAttraction`
- Produces: 표 `attractions(code text, lang text, name text not null, addr text, use_time text, closed text, subway_info text, tags text, url text, lng double precision, lat double precision, primary key (code, lang))`. 인덱스 없음(약 2,600행).

- [ ] **Step 1: `db/046-attractions.sql`** — 위 표를 `create table if not exists`로. 파일 맨 위 주석은 다른 마이그레이션처럼 한 줄 설명.
- [ ] **Step 2: 스크립트 구현.**
  - `http://openapi.seoul.go.kr:8088/${SEOUL_OPENAPI_KEY}/json/TbVwAttractions/{s}/{s+999}/`를 `list_total_count`까지 1000개씩 받는다. `RESULT.CODE`가 `INFO-000`이 아니면 멈춘다.
  - `toRows`로 묶는다.
  - 장소마다 `geocodeQueries` 순서대로 카카오(`/v2/local/search/address.json` 또는 `/keyword.json`, `size=1`)를 부르고, 첫 결과의 `x`·`y`를 쓴다.
  - 키워드 결과는 `address_name`이 '서울'로 시작할 때만 받는다(다른 지역 같은 이름 방지).
  - 모든 행을 한 트랜잭션에서 `delete from attractions` 뒤 다시 넣는다(데이터에서 빠진 장소 정리).
  - 끝에 `장소 N곳, 좌표 찾음 M, 못 찾음 K`와 못 찾은 이름 목록을 출력한다.
- [ ] **Step 3: 로컬 확인** — 운영 DB에 적용하기 전에 사용자에게 묻는다. 허락을 받으면 `node scripts/apply-sql.mjs db/046-attractions.sql` → `npm run import-attractions`.
  Expected: `장소 578곳, 좌표 찾음 약 507` (2026-11-27 시험값과 비슷하게).

### Task 3: 검색에 붙이기

**Files:**
- Modify: `app/api/places/route.ts`
- Modify: `components/RoutePlanner.tsx` (places 요청 URL에 `&lang=${lang}`)
- Modify: `lib/i18n/dict/route.ts` (`'route.attraction'`: '관광명소' / 'Attraction' / '景点' / '観光地')

**Interfaces:**
- Consumes: Task 1 `pickName`, `likePattern`, `mergePlaces`, `Place`; Task 2 표 `attractions`

- [ ] **Step 1: route 수정.**
  - `lang = pickLang(q.get('lang'), req.headers.get('accept-language'))` (`lib/i18n` 것을 씀).
  - 카카오 호출과 DB 검색을 `Promise.all`로 같이 돌린다. 카카오 실패는 null로 받는다.
  - DB 검색:
    ```sql
    select * from attractions
    where lng is not null
      and code in (select code from attractions where name ilike ${likePattern(q)} group by code limit 3)
    ```
  - code별로 `pickName(rows, lang)`을 골라 `Place`를 만든다: `id 'att:'+code`, `cat t(lang,'route.attraction')`, `dist`는 near가 있으면 `distM`.
  - `mergePlaces` 결과가 null이면 지금처럼 502를 보낸다. 캐시 헤더는 그대로 두고, URL에 `lang`이 들어가서 언어별로 따로 캐시된다.
- [ ] **Step 2: 확인** — 개발 서버에서 아래를 부른다.
  - `/api/places?q=景福宫&lang=zh` → 첫 결과 이름이 '景福宫', cat '景点'
  - `/api/places?q=景福宮&lang=zh` → 같은 장소가 간체 이름으로
  - `/api/places?q=경복궁&lang=ko` → 경복궁이 한 번만 나옴
  - `/api/places?q=%25&lang=ko` → 관광지 전부가 나오지 않음
  - 브라우저 길찾기에서 언어를 중국어로 바꾸고 景福宫 검색 → 결과를 고르면 경로가 나옴
- [ ] **Step 3: 전체 테스트·타입·번역** — `npm test`, `npx tsc --noEmit -p .`(`.next/` 줄 제외), `npm run check:i18n -- --strict` 모두 통과.

## 범위 밖 (원하면 다음에)

- 도착지 카드에 운영시간·휴무일·지하철 출구 안내(`use_time`·`closed`·`subway_info`) 보여 주기
- 태그로 검색하기 ("야경"처럼 넓은 말이 너무 많이 걸림)
- "사당"처럼 동네 이름으로 쳤을 때 지하철역을 맨 위에 올리기 (역 이름 검색, 별개 작업)
