# 맛집 앱 1단계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 누구나 가게를 올리고, 내 비밀 지도에 담고, 남의 추천을 판정하며, 홈에서 니즈로 오늘 한 끼를 고르는 1단계를 만든다.

**Architecture:** 기존 숨은 맛집 도감(`food_picks`·`food_votes`·`food_bookmarks`)을 넓힌다 (설계 문서 7장 방법 A). 규칙은 순수 함수로 `lib/food-tier.ts`에 모아 테스트하고, DB 집계는 `lib/food-picks-server.ts`, 화면은 기존 `GemDetailSheet`·`BusMap` 맛집 모드를 고치고 홈은 새 컴포넌트로 바꾼다.

**Tech Stack:** Next.js (App Router, 이 저장소 버전 — `node_modules/next/dist/docs/` 먼저 확인), postgres.js (`getSql`), Supabase Postgres, `node --test`, lucide-react, 기존 i18n 사전(`lib/i18n/dict/*.ts`, ko·en·ja·zh 모두 채워야 타입이 통과).

**Spec:** `docs/superpowers/specs/2026-12-02-hidden-gems-pivot-design.md` (1단계 = 8장 1번). 시안: https://claude.ai/artifact/3FYPmnzS6w5pwCPtXMWDXS

## 시작 전 (사용자 확인)
- 작업 트리에 커밋 안 된 숨은 맛집 도감 작업(`db/050-hidden-gems.sql`, `components/GemsHome.tsx` 등)이 있다. 이 계획은 그 위에서 시작하므로, 먼저 그 작업을 커밋할지 사용자에게 묻는다.
- 커밋은 로컬에만 한다. `git push`(= 운영 배포)와 운영 DB 마이그레이션 적용은 사용자 승인 후에만.

## Global Constraints
- 니즈 6개와 순서: `value` 가성비 끝판 · `worth` 돈값 하는 집 · `lunch` 점심특선 꿀 · `local` 여기서만 · `hidden` 많이 안 알려진 곳 · `owner` 사장님 진심.
- 투표형 니즈 = `value, worth, lunch, local, owner`. `hidden`은 자동: 정식이면서 신뢰도 ≤ 30.
- 니즈 배지: 그 가게 추천 중 30% 이상이 고른 투표형 니즈.
- 추천 1건당 니즈 최대 3개. 추천 판정: `again`(또 갈래요) / `once`(한 번이면 충분) / `no`(별로).
- 남의 추천 판정: `agree`(가봤는데 인정) / `nope`(나랑 안 맞음). "안 가봄·찜"은 기존 `food_bookmarks`.
- 신뢰도 = 추천했거나 `agree`한 **서로 다른 사람 수**. 정식 = 등록자 말고 서로 다른 2명 이상 (등록자 없는 기존 29곳은 정식).
- 새 가게 등록은 계정당 KST 하루 5곳. 이미 있는 가게(같은 카카오 장소 ID)에 붙는 건 제한 없음.
- 미검증 가게는 홈 목록·공개 지도·남의 지도에 나오지 않는다. 등록자 본인 지도, 가게 상세, 판정 카드, 올리기 검색에는 나온다.
- 지도 공개 범위 `private`(기본) / `link` / `public`. `private` 사용자의 추천은 신뢰도 숫자에만 들어가고 메모·닉네임은 남에게 안 보인다.
- 판정 카드 하루 3장 (판정 + 찜 합계), 반경 1,500m.
- 도보 시간 = `ceil(직선거리 × 1.3 ÷ 80)`분, 최소 1분.
- 점심 기본값: KST 11:00 ≤ 시각 < 14:00 이면 기본 니즈 `lunch`, 아니면 `value`. 같은 시간대에 "점심시간 N분 남음"(14:00까지).
- 화면 문구는 전부 i18n 사전 키로 (ko·en·ja·zh, 중국어는 간체). 새 키 접두어: `need.`, `gem.`, `judge.`, `add.`, `mymap.`, `today.`.
- 로그인 필요 동작은 기존 패턴: API는 `getUserId()` → 없으면 `login()`(401), `writeBlock()`, `ensureHandle()`. 화면은 401이면 `requestLogin()`.
- 사용자 글(메모·메뉴·가게 이름)은 `blockedText()`로 막는다.

## Review Focus
1. **같은 카카오 장소를 두 사람이 동시에 올림** → 가게는 하나만 생기고 두 번째 사람은 그 가게에 추천으로 붙어야 한다. (Task 4: `on conflict (kakao_place_id)` 후 재조회. 수동 확인 단계 포함)
2. **미검증 가게 누출** → 홈 목록, `/api/maps/public`, 남의 `/api/maps/[token]`에 미검증 가게가 나오면 안 된다. (Task 1 `visibleInLists` 테스트, Task 4·6에서 사용)
3. **KST 자정 경계의 하루 5곳 제한** → 한국 시간 00:00에 초기화돼야 한다 (UTC 아님). (Task 1 `kstDayStartUtc` 테스트)
4. **비공개 사용자의 메모 노출** → `private` 사용자의 메모·닉네임이 가게 상세 메모 목록에 나오면 안 된다. 본인에게는 보인다. (Task 3 `loadPickNotes` 쿼리 조건 + 수동 확인)
5. **추천 0건 가게의 비율 계산** → 0으로 나누지 않고 배지 없음, "또 갈래요" 비율은 표시 안 함. (Task 1 `needBadges`·`againRate` 테스트)

---

### Task 1: 니즈·추천 규칙 (순수 함수)

**Files:**
- Modify: `lib/food-tier.ts` (새 내보내기 추가. 기존 `PICK_KEYWORDS` 등은 Task 10에서 지운다)
- Test: `tests/food-tier.test.ts` (기존 테스트 유지 + 추가)

**Interfaces:**
- Produces (모두 `lib/food-tier.ts`):
  - `type NeedId = 'value' | 'worth' | 'lunch' | 'local' | 'hidden' | 'owner'`
  - `NEEDS: readonly { id: NeedId; color: string }[]` — 순서 고정, 색: value `#C2361C`, worth `#3B3A7A`, lunch `#2F7A3E`, local `#B8641B`, hidden `#5A4A36`, owner `#9A2A6B`
  - `VOTED_NEEDS: readonly NeedId[]` (hidden 제외 5개), `NEED_SET: ReadonlySet<string>`
  - 상수: `MAX_REC_NEEDS = 3`, `NEED_BADGE_RATIO = 0.3`, `HIDDEN_MAX_TRUST = 30`, `VERIFY_MIN_OTHERS = 2`, `DAILY_NEW_SHOPS = 5`, `JUDGE_PER_DAY = 3`, `JUDGE_RADIUS_M = 1500`, `SIMILAR_RADIUS_M = 50`, `MAX_MENU_LEN = 60`
  - `type Verdict = 'again' | 'once' | 'no'`, `type Judgment = 'agree' | 'nope'`
  - `type RecInput = { needs: NeedId[]; verdict: Verdict; menu: string | null; note: string | null }`
  - `parseRecInput(raw: unknown): RecInput | null`
  - `parseJudgment(raw: unknown): Judgment | null` — `{ verdict }` 객체에서
  - `type NewShop = { kakaoId: string | null; name: string; address: string; category: string; lat: number; lng: number }`
  - `parseNewShop(raw: unknown): { ok: true; value: NewShop } | { ok: false; error: string }`
  - `type RecRow = { userId: number; needs: string[]; verdict: string | null; menu: string | null }`
  - `type JudgeRow = { userId: number; verdict: string }`
  - `aggregatePick(recs: RecRow[], judges: JudgeRow[], o: { verified: boolean; uid: number | null }): { trust: number; needs: NeedId[]; againRate: number | null; topMenu: string | null; myRec: RecInput | null; myJudgment: Judgment | null }`
  - `needBadges(counts: Partial<Record<NeedId, number>>, recCount: number, trust: number, verified: boolean): NeedId[]`
  - `againRate(positive: number, total: number): number | null` — 0~100 정수
  - `isVerified(createdBy: number | null, supporters: number[]): boolean`
  - `visibleInLists(p: { verified: boolean }): boolean`
  - `walkMinutes(m: number): number`
  - `defaultNeed(now: Date): NeedId`, `lunchLeftMin(now: Date): number | null`
  - `kstDayStartUtc(now: Date): Date`
  - `similarName(a: string, b: string): boolean`
  - `judgeQueue<T extends { id: number; verified: boolean; dist: number }>(cands: T[], excluded: ReadonlySet<number>, left: number): T[]`

- [ ] **Step 1: 실패하는 테스트 쓰기** (`tests/food-tier.test.ts`에 추가)

```ts
test('parseRecInput keeps voted needs only, max 3, requires verdict', () => {
  assert.deepEqual(parseRecInput({ needs: ['value', 'hidden', 'lunch', 'owner', 'local'], verdict: 'again', menu: ' 제육 ', note: '' }),
    { needs: ['value', 'lunch', 'owner'], verdict: 'again', menu: '제육', note: null });
  assert.equal(parseRecInput({ needs: ['value'] }), null);
  assert.equal(parseRecInput({ needs: [], verdict: 'again', menu: 'x'.repeat(61) }), null);
  assert.equal(parseRecInput({ needs: [], verdict: 'again', note: 'x'.repeat(161) }), null);
});

test('parseNewShop validates name, Korea bounds and kakao id', () => {
  assert.equal(parseNewShop({ name: '', lat: 37.5, lng: 127 }).ok, false);
  assert.equal(parseNewShop({ name: '국밥', lat: 10, lng: 127 }).ok, false);
  assert.equal(parseNewShop({ name: '국밥', lat: 37.5, lng: 127, kakaoId: 'abc' }).ok, false);
  const ok = parseNewShop({ name: ' 국밥 ', lat: 37.5, lng: 127, kakaoId: '12345' });
  assert.ok(ok.ok && ok.value.name === '국밥' && ok.value.kakaoId === '12345' && ok.value.address === '');
});

test('needBadges: 30% rule, hidden only when verified and trust <= 30, none at 0 recs', () => {
  assert.deepEqual(needBadges({ value: 3, lunch: 2, owner: 1 }, 10, 40, true), ['value']);
  assert.deepEqual(needBadges({ value: 3 }, 10, 30, true), ['value', 'hidden']);
  assert.deepEqual(needBadges({ value: 3 }, 10, 30, false), ['value']);
  assert.deepEqual(needBadges({}, 0, 0, true), ['hidden']);
  assert.deepEqual(needBadges({ value: 1 }, 0, 0, false), []);
});

test('againRate rounds and returns null on empty', () => {
  assert.equal(againRate(0, 0), null);
  assert.equal(againRate(2, 3), 67);
});

test('isVerified: legacy picks are verified, creator does not count, needs 2 others', () => {
  assert.equal(isVerified(null, []), true);
  assert.equal(isVerified(7, [7, 8]), false);
  assert.equal(isVerified(7, [7, 8, 8, 9]), true);
});

test('aggregatePick: trust = distinct recommenders ∪ agree judges', () => {
  const r = aggregatePick(
    [{ userId: 1, needs: ['value'], verdict: 'again', menu: '제육' }, { userId: 2, needs: ['value', 'lunch'], verdict: 'no', menu: '제육' }],
    [{ userId: 2, verdict: 'agree' }, { userId: 3, verdict: 'agree' }, { userId: 4, verdict: 'nope' }],
    { verified: true, uid: 3 });
  assert.equal(r.trust, 3);
  assert.deepEqual(r.needs, ['value', 'lunch', 'hidden']);
  assert.equal(r.againRate, 60); // again 1 + agree 2 of 5 rows
  assert.equal(r.topMenu, '제육');
  assert.equal(r.myRec, null);
  assert.equal(r.myJudgment, 'agree');
});

test('walkMinutes, defaultNeed, lunchLeftMin, kstDayStartUtc use KST', () => {
  assert.equal(walkMinutes(0), 1);
  assert.equal(walkMinutes(600), 10); // 600*1.3/80 = 9.75
  assert.equal(defaultNeed(new Date('2026-12-02T02:30:00Z')), 'lunch'); // 11:30 KST
  assert.equal(defaultNeed(new Date('2026-12-02T05:00:00Z')), 'value'); // 14:00 KST
  assert.equal(lunchLeftMin(new Date('2026-12-02T04:04:00Z')), 56); // 13:04 KST
  assert.equal(lunchLeftMin(new Date('2026-12-02T01:59:00Z')), null); // 10:59 KST
  assert.equal(kstDayStartUtc(new Date('2026-12-02T14:59:00Z')).toISOString(), '2026-12-01T15:00:00.000Z'); // 23:59 KST
  assert.equal(kstDayStartUtc(new Date('2026-12-02T15:00:00Z')).toISOString(), '2026-12-02T15:00:00.000Z'); // 00:00 KST
});

test('similarName ignores spaces/case and matches containment or shared bigrams', () => {
  assert.equal(similarName('을지 골목 백반', '을지골목백반집'), true);
  assert.equal(similarName('바지락 칼국수', '2층 바지락칼국수'), true);
  assert.equal(similarName('돈가스', '쌀국수'), false);
});

test('judgeQueue: drops excluded, unverified first then nearest, caps at left', () => {
  const c = [{ id: 1, verified: true, dist: 100 }, { id: 2, verified: false, dist: 900 }, { id: 3, verified: true, dist: 50 }, { id: 4, verified: false, dist: 10 }];
  assert.deepEqual(judgeQueue(c, new Set([4]), 2).map(x => x.id), [2, 3]);
  assert.deepEqual(judgeQueue(c, new Set(), 0), []);
});

test('visibleInLists hides unverified', () => {
  assert.equal(visibleInLists({ verified: false }), false);
  assert.equal(visibleInLists({ verified: true }), true);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/food-tier.test.ts` → Expected: FAIL (`parseRecInput` 등 export 없음)
- [ ] **Step 3: `lib/food-tier.ts`에 위 Interfaces 구현**
  - `againRate` 분자 = `again` 추천 수 + `agree` 판정 수, 분모 = 추천 수 + 판정 수 (`once`·`no`·`nope` 포함).
  - `topMenu` = 공백 정리 후 가장 많이 나온 `menu`, 동률이면 먼저 나온 것.
  - `similarName`: 공백·문장부호 제거 + 소문자 → 한쪽이 다른 쪽을 포함하면 true, 아니면 글자 2개씩 묶음(bigram) 공통 비율 ≥ 0.5 (짧은 쪽 기준).
  - KST 계산은 `Date` + 9시간 오프셋으로 (한국은 서머타임 없음).
- [ ] **Step 4: 통과 확인** — Run: `node --test tests/food-tier.test.ts` → Expected: PASS
- [ ] **Step 5: Commit** — `git add lib/food-tier.ts tests/food-tier.test.ts && git commit -m "맛집 1단계: 니즈·추천·신뢰도 규칙 함수"`

### Task 2: DB 마이그레이션

**Files:**
- Create: `db/051-food-maps.sql`

**Interfaces:**
- Produces: 컬럼 `food_picks.kakao_place_id text unique`, `food_picks.created_by bigint references users(id) on delete set null`, `food_picks.verified boolean not null default false`; `food_votes.needs text[] not null default '{}'`, `food_votes.verdict text check (verdict in ('again','once','no'))`, `food_votes.menu text check (menu is null or char_length(menu) <= 60)`; 테이블 `food_maps(user_id bigint primary key references users(id) on delete cascade, title text not null default '' check (char_length(title) <= 30), visibility text not null default 'private' check (visibility in ('private','link','public')), share_token text not null unique default replace(gen_random_uuid()::text, '-', ''), created_at, updated_at)`, `food_judgments(pick_id bigint references food_picks(id) on delete cascade, user_id bigint references users(id) on delete cascade, verdict text not null check (verdict in ('agree','nope')), created_at timestamptz not null default now(), primary key (pick_id, user_id))`.

- [ ] **Step 1: `db/051-food-maps.sql` 작성** — 050처럼 `if not exists`로 다시 실행해도 안전하게. 포함할 것:
  - 위 컬럼·테이블 추가, 인덱스 `food_judgments (user_id, created_at desc)`, `food_picks (created_by, created_at desc) where created_by is not null`, RLS enable (050과 같은 방식).
  - 기존 데이터 옮기기: `update food_picks set verified = true where created_by is null`; `food_votes.verdict` null → `'again'`(기존 +1 추천); `needs` = 기존 `keywords`의 `value`·`owner` + `value_feel` `great`→`value`, `special`→`worth` (중복 제거).
  - 기존 `keywords`·`situation`·`value_feel` 컬럼과 `food_tips` 테이블은 **지우지 않는다** (교통 기능 정리 단계에서 지움).
- [ ] **Step 2: 로컬/브랜치 DB에 적용해 문법 확인** — Supabase 브랜치나 로컬 DB가 없으면 **운영 적용 전에 사용자에게 묻는다**. 적용 후 Run (SQL): `select count(*) filter (where verified) , count(*) from food_picks;` → Expected: 두 숫자가 같음 (기존 29곳 모두 정식)
- [ ] **Step 3: Commit** — `git add db/051-food-maps.sql && git commit -m "맛집 1단계: 지도·판정 테이블과 가게 검증 컬럼"`

### Task 3: 서버 집계와 신뢰도 동기화

**Files:**
- Modify: `lib/food-picks-server.ts`, `lib/food-tier.ts` (`HiddenGemPick` 타입에 필드 추가)

**Interfaces:**
- Consumes: Task 1 `aggregatePick`, `isVerified`; Task 2 컬럼.
- Produces:
  - `HiddenGemPick`에 추가: `verified: boolean; mine: boolean` (내가 등록) `; trust: number; needs: NeedId[]; againRate: number | null; topMenu: string | null; myRec: RecInput | null; myJudgment: Judgment | null; kakaoId: string | null`. (`votesCount`는 `trust`와 같은 값으로 유지, 기존 `topKeywords` 등은 Task 10까지 유지)
  - `loadHiddenGems(sql, opts: { uid?: number | null; pickId?: number; kakaoId?: string; onlyVerified?: boolean; recBy?: number; includeHidden?: boolean })` — `recBy`: 그 사용자가 추천한 가게만.
  - `syncPickTrust(sql: Sql, pickId: number): Promise<{ trust: number; verified: boolean }>` — `syncPickVotesCount` 대체 (호출하는 곳 모두 교체).
  - `loadPickNotes(sql, pickId, viewer: number | null, limit = 30)`

- [ ] **Step 1: `loadHiddenGems`** — `food_votes`에서 `needs, verdict, menu`, `food_judgments`에서 판정을 같이 읽어 가게별로 `aggregatePick` 호출. `onlyVerified`면 `and verified`, `kakaoId`면 `and kakao_place_id = …`. `status = 'published'` 조건은 그대로.
- [ ] **Step 2: `syncPickTrust`** — 한 SQL로: `votes_count` = (`food_votes` 사용자 ∪ `agree` 판정 사용자)의 distinct 수, `verified` = `verified or created_by is null or (등록자 제외 distinct 수 >= 2)`. 한 번 정식이 되면 되돌리지 않는다 (추천 취소로 깜빡이지 않게, 설계상 내 판단).
- [ ] **Step 3: `loadPickNotes` 비공개 조건** — `left join food_maps m on m.user_id = v.user_id` 후 `and (coalesce(m.visibility, 'private') <> 'private' or v.user_id = ${viewer})`. 가게 상세 API(`app/api/picks/[id]/route.ts`)와 vote 라우트에서 viewer로 `uid`를 넘긴다.
- [ ] **Step 4: 확인** — Run: `npx tsc --noEmit` → Expected: 오류 없음. Run: `npm test` → Expected: PASS
- [ ] **Step 5: Commit** — `git add lib/food-picks-server.ts lib/food-tier.ts app/api/picks && git commit -m "맛집 1단계: 신뢰도 집계와 비공개 메모 숨김"`

### Task 4: 가게 목록·등록·비슷한 가게 API

**Files:**
- Modify: `app/api/picks/route.ts` (GET 바꿈, POST 추가)
- Create: `app/api/picks/similar/route.ts`

**Interfaces:**
- Consumes: Task 1 `parseNewShop`, `parseRecInput`, `walkMinutes`, `kstDayStartUtc`, `DAILY_NEW_SHOPS`, `similarName`, `SIMILAR_RADIUS_M`, `visibleInLists`, `NEED_SET`; Task 3 `loadHiddenGems`, `syncPickTrust`; `lib/geo.ts` `parseLngLat`, `distM`.
- Produces:
  - `GET /api/picks?need=<NeedId>&at=<lng,lat>` → `{ picks: (HiddenGemPick & { dist: number | null; walkMin: number | null })[] }` — 정식만, `need`가 있으면 `p.needs.includes(need)`, `at`이 있으면 가까운 순, 없으면 신뢰도 순, 최대 30개.
  - `GET /api/picks?kakao=<id>` → `{ pick: HiddenGemPick | null }` (미검증 포함, 올리기용)
  - `GET /api/picks?mine=1` → `{ picks }` 내가 추천한 가게 (미검증 포함). 비로그인 401.
  - `POST /api/picks` body `{ shop: NewShop, rec: RecInput }` → 새 가게 `201 { pick }`, 기존 가게에 붙음 `200 { pick }`, 하루 제한 `429 { error: 'daily_limit' }`, 입력 오류 `400 { error }`.
  - `GET /api/picks/similar?at=<lng,lat>&name=<q>` → `{ picks: HiddenGemPick[] }` — 반경 50m 안, `name`이 있으면 `similarName` 통과한 것만, 미검증 포함.

- [ ] **Step 1: GET 분기 구현** — 기존 `area/tag/tier/q/sort` 파라미터는 지운다 (홈·지도가 Task 10·11에서 새 파라미터로 바뀜. 그 전까지 지도 맛집 모드는 `GET /api/picks` 기본 응답을 그대로 받으므로 깨지지 않는다).
- [ ] **Step 2: POST 구현** — 순서: 로그인 → `writeBlock` → 파싱(둘 중 하나라도 실패 400) → `blockedText`(이름·메뉴·메모) → `kakaoId` 있으면 기존 가게 찾기 → 없으면 하루 제한 확인(`created_by = uid and created_at >= kstDayStartUtc(now)`) → `ensureHandle` → `insert … (name, address, category, area 'etc', lat, lng, kakao_place_id, created_by, submitted_by, submitter_handle, verified false) on conflict (kakao_place_id) do nothing returning id` → 비어 있으면 다시 select(동시 등록) → 추천 upsert(`needs, verdict, menu, note`) → `syncPickTrust` → `loadHiddenGems({ uid, pickId })`.
  - `// shortcut: kakaoId는 클라이언트가 보낸 값을 믿음 (좌표 위조 가능), 악용이 보이면 서버에서 카카오 장소 조회로 확인`
- [ ] **Step 3: similar 구현** — 후보는 bbox(±0.001도)로 SQL에서 줄이고 `distM ≤ 50`·`similarName`은 JS에서.
- [ ] **Step 4: 확인** — Run: `npx tsc --noEmit` → 오류 없음. 개발 서버에서 `GET /api/picks?need=value&at=126.991,37.566` → `picks[].walkMin` 숫자, 미검증 없음.
- [ ] **Step 5: Commit** — `git add app/api/picks && git commit -m "맛집 1단계: 가게 등록·니즈 목록·비슷한 가게 API"`

### Task 5: 추천·판정 API

**Files:**
- Modify: `app/api/picks/[id]/vote/route.ts`
- Create: `app/api/picks/[id]/judge/route.ts`, `app/api/picks/judge-queue/route.ts`

**Interfaces:**
- Consumes: Task 1 `parseRecInput`, `parseJudgment`, `judgeQueue`, `JUDGE_PER_DAY`, `JUDGE_RADIUS_M`, `kstDayStartUtc`; Task 3.
- Produces:
  - `PUT /api/picks/[id]/vote` body `RecInput` → `{ pick, notes }`. 추천하면 내 판정 행은 지운다 (추천이 판정을 대신함). `DELETE`는 그대로 + `syncPickTrust`.
  - `POST /api/picks/[id]/judge` body `{ verdict: Judgment }` → `{ pick }`. 내가 추천한 가게면 `409 { error: 'already_recommended' }`.
  - `GET /api/picks/judge-queue?at=<lng,lat>` → `{ cards: HiddenGemPick[]; left: number }`. `left = JUDGE_PER_DAY − (오늘 판정 수 + 오늘 찜 수)`, 최소 0. 후보: `at`에서 1,500m 안, 내가 등록·추천·판정·찜하지 않은 가게, 추천이 1건 이상. `at` 없으면 `{ cards: [], left }`.

- [ ] **Step 1: vote 라우트를 `parseRecInput`과 `syncPickTrust`로 교체**
- [ ] **Step 2: judge 라우트 구현** (로그인·`writeBlock`·upsert·`syncPickTrust`)
- [ ] **Step 3: judge-queue 구현** — 오늘 찜 수는 `food_bookmarks.created_at >= kstDayStartUtc(now)`.
- [ ] **Step 4: 확인** — `npx tsc --noEmit` 오류 없음, `npm test` PASS.
- [ ] **Step 5: Commit** — `git add app/api/picks && git commit -m "맛집 1단계: 추천·판정·판정 카드 API"`

### Task 6: 내 지도 API

**Files:**
- Create: `app/api/maps/me/route.ts`, `app/api/maps/public/route.ts`, `app/api/maps/[token]/route.ts`

**Interfaces:**
- Consumes: Task 2 `food_maps`; Task 3 `loadHiddenGems({ recBy })`.
- Produces:
  - `type MyMap = { title: string; visibility: 'private' | 'link' | 'public'; shareToken: string; count: number }` (`lib/food-tier.ts`에 타입 추가)
  - `GET /api/maps/me` → `{ map: MyMap }` (행이 없으면 insert 후 반환). 401 비로그인.
  - `PATCH /api/maps/me` body `{ title?: string; visibility?: string }` → `{ map }`. 제목 30자 초과·`blockedText`·잘못된 visibility는 400.
  - `GET /api/maps/public` → `{ maps: { token: string; title: string; handle: string; count: number }[] }` — `public`이고 정식 가게 추천이 1곳 이상, 정식 가게 수 많은 순 20개.
  - `GET /api/maps/[token]` → `{ map: { title, handle, visibility, own: boolean }, picks: (HiddenGemPick & { ownerNote: string | null })[] }` — `private`이고 주인 아니면 404. 주인이 아니면 정식 가게만.

- [ ] **Step 1: 세 라우트 구현** (기존 `json`·`login` 헬퍼 사용)
- [ ] **Step 2: 확인** — `npx tsc --noEmit` 오류 없음. 개발 서버에서 `GET /api/maps/public` → `{ maps: [] }`(아직 공개 지도 없음).
- [ ] **Step 3: Commit** — `git add app/api/maps lib/food-tier.ts && git commit -m "맛집 1단계: 내 지도 공개 범위와 공개 지도 API"`

### Task 7: 탭바와 올리기 화면

**Files:**
- Modify: `components/TabBar.tsx`, `lib/i18n/dict/shell.ts` (`tab.add`)
- Create: `app/[lang]/add/page.tsx`, `components/AddShop.tsx`
- Modify: `lib/i18n/dict/home.ts` (`add.*`, `need.*` 키 — `need.<id>`, `need.<id>.sub`, 시안 A 문구: 가성비 끝판/1만 원 안쪽 든든, 돈값 하는 집/비싸도 후회 없음, 점심특선 꿀/11:30–14:00만, 여기서만/이 동네 아니면 못 먹음, 많이 안 알려진 곳/아는 사람 30명 이하, 사장님 진심/더 주고 정성 들이는 집)

**Interfaces:**
- Consumes: `GET /api/places?q=&near=` (기존, 카카오 결과는 `id`가 숫자 문자열), Task 4 API, `LocationPicker`(기존, 수동 핀), `requestLogin`.
- Produces: `RecForm` 컴포넌트 `components/RecForm.tsx` — props `{ initial: RecInput | null; busy: boolean; onSubmit(rec: RecInput): void }`. 니즈(투표형 5개, 최대 3개 선택), 판정 3개(필수), 추천 메뉴(60자), 한 줄 메모(160자). Task 8에서도 쓴다.

- [ ] **Step 1: 탭바** — 5칸: 홈 `/` · 지도 `/map` · 가운데 + `/add`(`aria-label` = `tab.add`, 원형 강조 버튼) · 동네 `/town`(1단계는 그대로, 2단계에서 일보로) · 마이 `/me`.
- [ ] **Step 2: `RecForm` 만들기**
- [ ] **Step 3: `AddShop` 흐름**
  1. 가게 이름 검색 → `/api/places` 결과 중 `id`가 숫자인 것(카카오)만 보여 줌.
  2. 고르면 `GET /api/picks?kakao=<id>` → 있으면 "이미 N명이 추천했어요 · 나도 추천", 없으면 "새 가게로 올리기".
  3. "검색에 없어요" → `LocationPicker`로 위치 + 이름 입력 → `GET /api/picks/similar` → 결과가 있으면 "혹시 이 집인가요?" 목록(고르면 2번의 "나도 추천"), 아니면 계속.
  4. `RecForm` 제출 → `POST /api/picks` → 성공 시 `/map?open=<id>`로 이동. 401 → `requestLogin()`, 429 → `add.dailyLimit` 문구("오늘은 새 가게를 5곳까지 올릴 수 있어요").
- [ ] **Step 4: 확인** — `npx tsc --noEmit` 오류 없음. 개발 서버에서 + 탭 → 검색 결과 표시까지 (로그인 필요한 제출은 Task 12에서).
- [ ] **Step 5: Commit** — `git add components/TabBar.tsx components/AddShop.tsx components/RecForm.tsx "app/[lang]/add" lib/i18n/dict && git commit -m "맛집 1단계: 가운데 + 탭과 가게 올리기"`

### Task 8: 가게 상세 시트 개편

**Files:**
- Modify: `components/GemDetailSheet.tsx`, `lib/i18n/dict/home.ts` (`gem.*`)

**Interfaces:**
- Consumes: Task 7 `RecForm`; Task 5 vote/judge API; Task 3 `HiddenGemPick` 새 필드.
- Produces: `GemDetailSheet` props는 그대로 (`pick`, `onChange`, `onDirections`, `onClose`).

- [ ] **Step 1: 위쪽 요약 교체** — 니즈 배지(`p.needs`, 색 `NEEDS[].color`), "서로 다른 N명이 인정"(`trust`), "또 갈래요 N%"(`againRate`가 null이면 숨김), "이렇게 시켜요 {topMenu}"(없으면 숨김), 미검증이면 `gem.unverified` 배지("아직 미검증 · 2명이 더 추천하면 정식").
- [ ] **Step 2: 투표 영역 교체** — 기존 키워드·상황·가성비 투표 UI를 `RecForm`으로 (`initial = p.myRec`). 
- [ ] **Step 3: 맨 아래 판정** — `myRec`이 없고 `mine`이 아니면 "가봤어요?" + 인정/안 맞음 버튼 (`myJudgment`면 눌린 상태). "가는 길"은 기존 `onDirections` 그대로.
- [ ] **Step 4: 확인** — `npx tsc --noEmit` 오류 없음. 개발 서버 지도 탭 맛집 핀 → 시트에 배지·신뢰도 표시.
- [ ] **Step 5: Commit** — `git add components/GemDetailSheet.tsx lib/i18n/dict && git commit -m "맛집 1단계: 가게 상세에 추천 폼과 판정"`

### Task 9: 판정 카드 덱 (시안 D)

**Files:**
- Create: `components/JudgeDeck.tsx`, `lib/i18n/dict/home.ts` (`judge.*`)

**Interfaces:**
- Consumes: Task 5 `judge-queue`, `judge`; 기존 `POST /api/picks/[id]/bookmark`.
- Produces: `JudgeDeck` props `{ at: LatLng | null; onClose(): void; onDone?(left: number): void }`. 전체 화면 시트.

- [ ] **Step 1: 구현** — 카드: 분류·도보 시간, "추천한 사람 N명", 가게 이름, 니즈 배지, 추천자 메모 한 줄(공개 메모가 있을 때만, `GET /api/picks/[id]`의 `notes[0]`), "또 갈래요 N%". 버튼: 나랑 안 맞음(`nope`) · 안 가봄·찜(bookmark) · 가봤는데 인정(`agree`). 누르면 다음 카드, 상단 "오늘 N건 남음", 방금 결과 한 줄(`aria-live="polite"`). 카드가 없으면 `judge.empty`("근처에 판정할 집이 없어요").
- [ ] **Step 2: 확인** — `npx tsc --noEmit` 오류 없음.
- [ ] **Step 3: Commit** — `git add components/JudgeDeck.tsx lib/i18n/dict && git commit -m "맛집 1단계: 판정 카드 덱"`

### Task 10: 홈 = 시안 A, 옛 도감 화면 정리

**Files:**
- Create: `components/TodayMeal.tsx`, `lib/i18n/dict/home.ts` (`today.*`)
- Modify: `app/[lang]/page.tsx` (`GemsHome` → `TodayMeal`), `app/globals.css` (시안 A 스타일 섹션, 클래스 접두어 `tm-`)
- Modify: `components/me/ScoutCard.tsx`, `app/[lang]/town/page.tsx` (`TipSheet` 대신 `/add` 링크)
- Delete: `components/GemsHome.tsx`, `components/TipSheet.tsx`
- Modify: `lib/food-tier.ts` — `PICK_KEYWORDS`, `PICK_SITUATIONS`, `VALUE_FEELS`, `parseVoteInput`, `VoteInput`, `parseTipInput`, `TipInput`과 `HiddenGemPick`의 `topKeywords`·`situations`·`valueFeels`·`myVote`·`editorTags` 제거, 사용처 정리 (`rg "PICK_KEYWORDS|PICK_SITUATIONS|VALUE_FEELS|parseVoteInput|parseTipInput|topKeywords|myVote|editorTags"`로 전부 찾기). `app/api/picks/tips`·`/admin/picks`가 `parseTipInput`을 쓰면 그 검증을 해당 라우트 파일 안으로 옮긴다 (교통 정리 단계에서 지울 것).
- Modify: `tests/food-tier.test.ts` (지운 함수의 테스트 제거)

**Interfaces:**
- Consumes: Task 1 `defaultNeed`, `lunchLeftMin`, `NEEDS`; Task 4 `GET /api/picks?need&at`; Task 5 `judge-queue`; Task 9 `JudgeDeck`; Task 8 `GemDetailSheet`; 기존 `LocationPicker`, `devPos`.

- [ ] **Step 1: `TodayMeal` 구현** (시안 A 그대로)
  - 위치: `devPos()` → `navigator.geolocation` → 거부 시 "동네 고르기" 버튼으로 `LocationPicker` 시트, 고른 곳의 동 이름을 상단 위치 자리에 "{동} 기준"으로 표시 (도보 시간은 고른 지점 기준으로 계산 — 설계 문서의 "도보 시간 대신 동네 이름"을 이렇게 해석함).
  - 상단: 위치 이름 + `lunchLeftMin`이 있으면 "점심시간 N분 남음".
  - "오늘은 어떤 한 끼?" + 니즈 6개(3열 2줄, 처음 선택 = `defaultNeed(new Date())`, `aria-pressed`).
  - 목록: `GET /api/picks?need&at` 카드 — 이름, "도보 N분", 니즈 배지 + 분류, "서로 다른 N명이 인정 · 또 갈래요 N%", "이렇게 시켜요 {topMenu}". 누르면 `GemDetailSheet`, 그 안 "가는 길"은 `/map?pick=<id>`로 이동(기존 지도 딥링크).
  - 목록 아래 "판정 대기 N건" 띠 (`judge-queue`의 `left`가 0보다 크고 `cards`가 있을 때만) → `JudgeDeck`.
  - 빈 목록: `today.empty`("이 근처엔 아직 없어요 · 첫 가게 올리기" → `/add`).
- [ ] **Step 2: 옛 화면·함수 정리** (위 Files 목록대로)
- [ ] **Step 3: 확인** — Run: `npm test` → PASS. Run: `npx tsc --noEmit` → 오류 없음. Run: `npm run check:i18n` → `components/TodayMeal.tsx`·`AddShop.tsx`·`RecForm.tsx`·`JudgeDeck.tsx`의 한글 0건.
- [ ] **Step 4: Commit** — `git add -A components app lib tests && git commit -m "맛집 1단계: 홈을 오늘 한 끼로, 옛 도감 화면 정리"`

### Task 11: 지도 = 시안 B

**Files:**
- Modify: `components/BusMap.tsx` (맛집 모드만), `lib/i18n/dict/route.ts` (`mymap.*`)
- Create: `components/food/MyMapBar.tsx`, `components/food/PublicMapsSheet.tsx`

**Interfaces:**
- Consumes: Task 4 `GET /api/picks?mine=1`·`?need`; Task 6 `/api/maps/*`; Task 1 `NEEDS`.
- Produces:
  - `MyMapBar` props `{ scope: 'mine' | 'all'; onScope(s): void; map: MyMap | null; onVisibility(v: MyMap['visibility']): void; onOpenPublic(): void }` — "내 지도 / 모두의 맛집" 전환, 공개 범위 선택(나만 보기·링크 공유·전체 공개), 링크 공유면 `/map?m=<shareToken>` 복사 버튼, "남의 지도" 버튼.
  - `PublicMapsSheet` props `{ onPick(token: string): void; onClose(): void }` — `/api/maps/public` 목록(제목·닉네임·N곳).

- [ ] **Step 1: 데이터 출처 교체** — 맛집 모드에서 `scope === 'mine'`이면 `GET /api/picks?mine=1`, `'all'`이면 `GET /api/picks?at=…`. 로그인했고 내 추천이 1곳 이상이면 처음 `mine`, 아니면 `all` (내 판단). `?m=<token>`이면 `/api/maps/<token>`의 핀을 읽기 전용으로 보여 주고 상단에 "{닉네임}님의 지도 · 닫기".
- [ ] **Step 2: 동네 칩을 니즈 칩으로** — 기존 `foodArea` 칩 자리에 니즈 6개(전체 포함 7개) 필터, 핀 색 = 그 가게 `needs[0]`의 색(`NEEDS`), 니즈가 없으면 기존 티어 색. `?open=<id>` 딥링크로 상세 열기(기존 `pendingFood` 흐름 재사용).
- [ ] **Step 3: `MyMapBar`·`PublicMapsSheet` 붙이기** — 공개 범위 변경은 `PATCH /api/maps/me`.
- [ ] **Step 4: 확인** — `npx tsc --noEmit` 오류 없음. 개발 서버 지도 탭: 니즈 칩 누르면 핀 수가 바뀜, "모두의 맛집"에 미검증 가게 없음.
- [ ] **Step 5: Commit** — `git add components/BusMap.tsx components/food lib/i18n/dict && git commit -m "맛집 1단계: 지도 탭을 내 비밀 지도로"`

### Task 12: 전체 확인

- [ ] **Step 1:** Run: `npm test` → Expected: 모두 PASS
- [ ] **Step 2:** Run: `npx tsc --noEmit` → Expected: 오류 없음
- [ ] **Step 3:** Run: `npm run build` → Expected: 성공
- [ ] **Step 4: 개발 서버 확인** (preview_start, 로그인은 사용자에게 부탁)
  - 홈: 니즈 버튼 전환, 11~14시에 점심 문구, 위치 거부 시 동네 고르기.
  - 올리기: 카카오 검색 → 새 가게 등록 → 지도에 내 핀 → 같은 가게를 다른 계정으로 검색하면 "이미 1명이 추천".
  - Review Focus 1: 두 계정이 같은 카카오 가게를 거의 동시에 올려도 `food_picks`에 한 행.
  - Review Focus 4: 비공개 계정 메모가 다른 계정의 상세 메모 목록에 안 보임.
  - 정식 승격: 다른 두 계정이 추천/인정하면 상세의 미검증 배지가 사라지고 홈 목록에 나옴.
  - 판정 카드: 3장 판정 후 띠가 사라짐.
- [ ] **Step 5:** 결과를 사용자에게 보고. push·운영 DB 적용은 묻고 나서.

## 1단계에서 하지 않는 것 (설계 문서 기준)
- 조합 투표, 타유 일보, 지도 팔로우·반응, 테마 지도, 가게 정보 필터 → 2단계.
- 마이 탭 정리(판정 기록·찜 목록), 교통 기능 삭제, `food_tips`·옛 컬럼 삭제 → 교통 기능 정리 단계.
