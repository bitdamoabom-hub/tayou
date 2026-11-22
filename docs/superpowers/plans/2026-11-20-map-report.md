# 지도에서 바로 제보하기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 길에서 본 일을 유형 → 지도 위치 → 사진 → 제목·내용 → 등록 순서로 올리면, 동네 탭 지도와 목록에 사진과 함께 핀으로 보이게 한다.

**Architecture:** posts에 제목·사건 위치·주소·끝나는 때와 post_photos를 더한다. 사진은 Vercel이 multipart로 받아 EXIF를 지우고,
새 Worker `tayou-photos`(R2 바인딩, DB 없음)에 넣고 꺼낸다. 동네 탭의 근처 조회가 제보 핀을 더 돌려주고, 글쓰기는 5단계 시트가 된다.
위치 고르기 지도는 기존 kept 카카오 지도('stops')를 옮겨 붙인다.

**Tech Stack:** Next.js 16 (app router), postgres.js + PostGIS (Supabase), Cloudflare Workers + R2, Kakao Maps JS SDK (services), node:test.

**Spec:** docs/superpowers/specs/2026-11-20-map-report-design.md (위에 docs/superpowers/specs/2026-11-20-town-map-design.md)

## Global Constraints
- 화면 문구는 한국어, 기존 말투("~해요"). 사진 0~2장, 장당 ≤ 600KB, JPEG만, 긴 변 1280px, 품질 0.8.
- 제목 1~40자(필수), 내용 0~500자, 주소 한 줄 ≤ 60자. 금칙(blockedText)은 제목·내용 둘 다.
- 지도 제보 유형과 끝나는 때: parking 24h, hazard 3d, animal 7d, found 14d, stop_issue 3d. 기존 다섯 카테고리는 끝나지 않음.
- 서비스 지역 상자: 위도 36.9~38.3, 경도 125.9~127.9.
- 사진에 가입 기간 제한 없음(사용자 결정). 글 수 제한은 그대로(하루 5개, 첫날 1개).
- 커뮤니티 푸시 없음. 사용자 위치는 저장하지 않음(사건 위치만, "공개돼요" 안내).
- 새 카카오 지도를 만들지 않음: `keptMap(kakao, 'stops', …)`만. 사진 Worker는 알림 Worker(worker/)와 따로(photos/).
- 비밀값(PHOTO_SECRET 등)은 코드·커밋·채팅에 남기지 않음. 운영 DB 적용, R2 버킷 생성, Worker 배포, main 푸시는 사용자 승인 후.
- 로컬 .env의 DATABASE_URL은 운영 DB다: 쓰기 확인은 사용자 승인 후 테스트 글 1개를 만들고 바로 지운다.

## Review Focus
1. PNG·HEIC·가짜 JPEG를 올림 → 400 "사진은 JPEG만 올릴 수 있어요", 글도 안 생김. (Task 6 테스트)
2. 사진 2장 중 2번째 업로드 실패 → 1번째 사진을 지우고 글을 만들지 않음. (Task 6 테스트, fake Worker)
3. 신고 3번째로 숨김이 될 때만 사진을 held로 옮김(이미 숨김이면 다시 안 옮김), 운영자가 보이기로 바꾸면 p로 되돌림. (Task 7 테스트)
4. 계정 삭제 → DB 삭제 전에 그 사람 사진 키를 모아 지움(사진 없으면 Worker를 부르지 않음). (빈 키 = 호출 없음은 Task 5 테스트, 실제 흐름은 운영 DB라 Task 11 Step 6에서 테스트 계정으로 확인)
5. 서비스 지역 밖 좌표, 위도·경도 뒤바뀜, NaN → 400. (Task 1 테스트)

---

### Task 1: 유형·끝나는 때·입력 검사 (순수 로직)

**Files:**
- Modify: `lib/community.ts` (CATEGORIES 옆에 SPOTS, parsePostInput 확장, PostRow·PostInput 확장)
- Test: `tests/map-report.test.ts`

**Interfaces:**
- Produces:
  - `SPOTS: Record<'parking'|'hazard'|'animal'|'found'|'stop_issue', { label: string; hours: number; official?: true }>` (official = 안전신문고 링크: parking, hazard)
  - `CATEGORIES`는 그대로 두고, `ALL_KINDS = { ...SPOTS 라벨, ...CATEGORIES 라벨 }`로 글 종류 이름을 한곳에서 찾는다: `kindLabel(cat: string): string`
  - `inArea(p: { lat: number; lng: number }): boolean`
  - `spotEnds(category: string, now: Date): Date | null` (지도 제보면 now + hours, 아니면 null)
  - `PostInput`에 `title: string; at: { lat: number; lng: number } | null; spot: string | null` 추가
  - `PostRow`에 `title: string | null; spot: string | null; at: { lat: number; lng: number } | null; endsAt: string | null; photos: string[]` 추가
  - `parsePostInput(b)`: category는 SPOTS 또는 CATEGORIES. 지도 제보는 `at` 필수. `at`이 있으면 inArea여야 함. title 1~40 필수. body 0~500(제목이 있으니 빈 내용 허용). spot ≤ 60(선택). place는 기존 parsePlace 통과(위치 글은 dong 키).

- [ ] **Step 1: 실패하는 테스트 쓰기** (`tests/map-report.test.ts`)
  - `parsePostInput({ place:'dong:1165010800', placeName:'서초동', category:'parking', title:'인도 위 불법 주차', body:'', at:{lat:37.49,lng:127.01}, spot:'서초동 1688-6 앞' })` → ok, value.at 그대로, value.body === ''
  - 같은 것에서 at 없음 → ok false
  - at `{lat:35.1,lng:129.0}`(부산) → ok false; `{lat:127.01,lng:37.49}`(뒤바뀜) → ok false; `{lat:NaN,lng:127}` → ok false
  - title '' 또는 41자 → ok false; title '010-1234-5678 연락' → error '전화번호·링크·계좌번호와 욕설은 쓸 수 없어요.'
  - category 'news', at 없음, title 있음 → ok (위치 없는 기존 글)
  - `spotEnds('parking', new Date('2026-11-20T00:00:00Z'))?.toISOString()` === '2026-11-21T00:00:00.000Z'; `spotEnds('found', …)` = +14일; `spotEnds('news', …)` === null
  - `inArea({lat:37.5665,lng:126.978})` true(서울시청), `{lat:37.4563,lng:126.7052}` true(인천시청), `{lat:37.48,lng:126.0}` true(인천 섬쪽 경계 안), `{lat:35.18,lng:129.07}` false
  - `kindLabel('stop_issue')` === '정류장 문제', `kindLabel('food')` === '맛집·카페'
- [ ] **Step 2: 실행해서 실패 확인** — Run: `node --test tests/map-report.test.ts` Expected: FAIL (SPOTS·inArea·spotEnds 없음)
- [ ] **Step 3: 구현** — 위 Interfaces대로. 기존 테스트(tests/community-posts.test.ts의 parsePostInput)는 title이 필수가 되므로 그 테스트 입력에 `title`을 더한다(이 Task에서 함께 고침).
- [ ] **Step 4: 통과 확인** — Run: `npm test` Expected: 전부 PASS
- [ ] **Step 5: 커밋** — `git add lib/community.ts tests/map-report.test.ts tests/community-posts.test.ts && git commit -m "community: map report kinds, titles, event location checks"`

### Task 2: JPEG에서 사진 정보(EXIF) 지우기

**Files:**
- Create: `lib/jpeg.ts`
- Test: `tests/jpeg.test.ts`

**Interfaces:**
- Produces: `stripExif(buf: Uint8Array): Uint8Array | null` — JPEG(FF D8로 시작)가 아니면 null. SOS(FF DA) 전까지의 APP1(FF E1) 조각을 모두 빼고 나머지는 그대로.

- [ ] **Step 1: 실패하는 테스트** — 바이트로 직접 만든 JPEG: `FFD8` + APP0(FFE0, len 4, 2바이트) + APP1(FFE1, len 6, 'Exif') + SOS(FFDA, len 4, 2바이트) + 'xx' + `FFD9`.
  - 결과에 FF E1이 없음, 길이가 APP1(2+6=8바이트)만큼 줄어듦, 앞 FFD8과 APP0·SOS 이후 바이트는 그대로.
  - PNG 시그니처(89 50 4E 47) → null. 빈 배열 → null. 길이 값이 파일보다 긴 깨진 조각 → null.
- [ ] **Step 2: 실패 확인** — `node --test tests/jpeg.test.ts` Expected: FAIL (모듈 없음)
- [ ] **Step 3: 구현** — 조각 단위로 걸으며 FFE1만 건너뛰기. FFDA를 만나면 나머지를 통째로 붙임.
- [ ] **Step 4: 통과 확인** — `node --test tests/jpeg.test.ts` Expected: PASS
- [ ] **Step 5: 커밋** — `git commit -m "photos: strip EXIF (APP1) from JPEGs on the server"`

### Task 3: DB 변경 파일

**Files:**
- Create: `db/032-map-reports.sql`

- [ ] **Step 1: 파일 쓰기** — 스펙 "데이터" 그대로:
  - `posts` 카테고리 체크를 drop/add로 바꿔 10개 허용.
  - 칸 추가: `title text check (char_length(title) between 1 and 40)`, `geom geography(Point, 4326)`, `spot text check (char_length(spot) <= 60)`, `ends_at timestamptz`.
  - `posts_geom` gist 인덱스(`where geom is not null`).
  - `post_photos (post_id bigint not null references posts(id) on delete cascade, idx smallint not null check (idx between 0 and 1), key text not null unique, w smallint not null, h smallint not null, primary key (post_id, idx))`, RLS on.
  - 맨 위에 "운영 DB 적용은 사용자 승인 후, 앱 배포 전에" 주석. 다시 실행해도 안전하게(`if not exists`).
- [ ] **Step 2: 확인** — 운영 DB에 적용하지 않는다. `begin; \i …; rollback;`도 운영 DB라 하지 않는다. 문법은 Task 11 승인 단계에서 트랜잭션으로 적용하며 확인.
- [ ] **Step 3: 커밋** — `git commit -m "db: 032 map reports (title, event location, ends_at, post_photos)"`

### Task 4: 사진 Worker (`photos/`)

**Files:**
- Create: `photos/wrangler.toml` (name `tayou-photos`, `workers_dev = true`, `[[r2_buckets]] binding = "PHOTOS", bucket_name = "tayou-photos"`, 비밀값 PHOTO_SECRET는 `wrangler secret`으로)
- Create: `photos/src/index.ts`
- Test: `tests/photos-worker.test.ts`
- Modify: `.cache/tsconfig.worker.json`이 있으면 `../photos/src/**/*.ts` 포함(로컬 타입 검사용, 커밋 안 함)

**Interfaces:**
- Produces: `export default { fetch(req: Request, env: { PHOTOS: R2Bucket; PHOTO_SECRET: string }): Promise<Response> }`
  - 키 형식 `^[0-9a-f]{32}\.jpg$`, 그 밖은 404/400.
  - `GET /p/<key>` → 200 image/jpeg, `Cache-Control: public, max-age=600`; 없으면 404. 비밀값 불필요.
  - 아래는 `X-Photo-Secret` 헤더가 맞아야 함(아니면 403):
    - `PUT /up/<key>` (본문 ≤ 600KB, content-type image/jpeg) → `p/<key>`에 저장, 201
    - `POST /move` `{ keys: string[], to: 'held' | 'p' }` → 반대쪽 접두어에서 옮김(복사 후 삭제), 없는 키는 건너뜀, 200 `{ moved: n }`
    - `POST /delete` `{ keys }` → `p/`와 `held/` 둘 다 지움, 200
    - `GET /held/<key>` → 운영자 보기용, `Cache-Control: no-store`

- [ ] **Step 1: 실패하는 테스트** — 메모리 Map으로 만든 가짜 R2(get/put/delete/head)로:
  - 비밀값 없이 PUT → 403; 맞는 비밀값 PUT → 201, 이어서 `GET /p/<key>` → 200, 헤더 max-age=600
  - move to held → `GET /p/<key>` 404, `GET /held/<key>`(비밀값) 200; move to p → 다시 200
  - delete → 둘 다 404. 키 `../x.jpg` → 404. 700KB PUT → 413
- [ ] **Step 2: 실패 확인** — `node --test tests/photos-worker.test.ts` Expected: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 Expected: PASS
- [ ] **Step 5: 커밋** — `git commit -m "photos: tayou-photos Worker (R2): public /p, secret upload, move to held, delete"`

### Task 5: 서버에서 사진 Worker 부르기

**Files:**
- Create: `lib/photos-server.ts`
- Test: `tests/photos-server.test.ts`

**Interfaces:**
- Consumes: Task 4의 경로들.
- Produces (모두 `f: typeof fetch = fetch` 주입 가능, env `PHOTO_WORKER_URL`, `PHOTO_SECRET`):
  - `newPhotoKey(): string` (crypto.randomUUID에서 하이픈 뺀 32자 + '.jpg')
  - `putPhoto(key: string, bytes: Uint8Array, f?): Promise<boolean>`
  - `movePhotos(keys: string[], to: 'held' | 'p', f?): Promise<void>` (keys 비면 부르지 않음)
  - `deletePhotos(keys: string[], f?): Promise<void>` (keys 비면 부르지 않음)
- 공개 주소는 클라이언트용 `lib/community.ts`에 `photoUrl(key: string): string` = `${process.env.NEXT_PUBLIC_PHOTO_URL}/p/${key}`.

- [ ] **Step 1: 실패하는 테스트** — 가짜 fetch가 받은 URL·메서드·헤더를 기록: putPhoto는 `PUT …/up/<key>`에 X-Photo-Secret; movePhotos([], 'held')는 fetch 0번; deletePhotos(['a…'])는 `POST …/delete` 본문 `{"keys":[…]}`; Worker가 500이면 putPhoto false. `newPhotoKey()`가 `/^[0-9a-f]{32}\.jpg$/`.
- [ ] **Step 2: 실패 확인** — `node --test tests/photos-server.test.ts` Expected: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — Expected: PASS
- [ ] **Step 5: 커밋** — `git commit -m "photos: server calls to the photo Worker"`

### Task 6: 글 등록 API가 위치·사진을 받기

**Files:**
- Modify: `app/api/community/posts/route.ts`
- Create: `lib/post-create.ts` (라우트에서 뺀 순수에 가까운 흐름, 테스트하려고)
- Modify: `lib/community-server.ts` (`postCols`에 title, spot, ends_at as "endsAt", st_y/st_x as lat/lng, `(select coalesce(array_agg(key order by idx), '{}') from post_photos where post_id = p.id) as photos`; `toPost`가 lat/lng를 `at`으로 묶음)
- Test: `tests/post-create.test.ts`

**Interfaces:**
- Consumes: Task 1 `parsePostInput`, `spotEnds`; Task 2 `stripExif`; Task 5 `putPhoto`, `deletePhotos`, `newPhotoKey`.
- Produces: `readPostForm(req: Request): Promise<{ body: unknown; photos: { bytes: Uint8Array; w: number; h: number }[] } | { error: string }>`
  - `application/json`이면 지금처럼(사진 없음).
  - `multipart/form-data`면 `data`(JSON 문자열) + `photo0`, `photo1`(파일) + `w0,h0,w1,h1`(숫자).
  - 사진 3장 이상, 600KB 초과, stripExif가 null이면 `{ error }`를 돌려준다. 문구: '사진은 2장까지 올릴 수 있어요.' / '사진이 너무 커요.' / '사진은 JPEG만 올릴 수 있어요.'
- Produces: `uploadAll(photos, put = putPhoto, del = deletePhotos): Promise<string[] | null>` — 하나라도 실패하면 이미 올린 것을 지우고 null.
- 라우트 순서:
  1. 로그인 → writeBlock → readPostForm → parsePostInput.
  3. 기존 하루 제한.
  4. stop_issue면 at에서 200m 안 가장 가까운 정류장을 찾아 place·placeName을 그 정류장으로 바꾼다(`stations`, `not hidden`).
  5. uploadAll(실패 시 502 '사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요.').
  6. 트랜잭션 안에서 insert posts(title, geom = `st_makepoint(lng, lat)::geography`, spot, ends_at = spotEnds) + post_photos.
  7. DB가 실패하면 deletePhotos 후 500.

- [ ] **Step 1: 실패하는 테스트** — `readPostForm`에 `new Request(url, { method:'POST', body: FormData })`로:
  - JPEG 2장 → photos 2개, 바이트에 FFE1 없음
  - PNG 1장 → error 'JPEG만'
  - 3장 → error '2장까지'
  - 700KB → error '너무 커요'
  - JSON 본문 → photos []
  
  `uploadAll`: 가짜 put이 두 번째에서 false → null, 가짜 del이 첫 키로 불림. 둘 다 성공 → 키 2개.
- [ ] **Step 2: 실패 확인** — `node --test tests/post-create.test.ts` Expected: FAIL
- [ ] **Step 3: 구현** (라우트 + lib/post-create.ts + postCols/toPost)
- [ ] **Step 4: 통과 확인** — `npm test` 그리고 `npx tsc --noEmit -p .` Expected: PASS, exit 0
- [ ] **Step 5: 커밋** — `git commit -m "community: posts take a title, an event location and up to 2 photos (EXIF stripped)"`

### Task 7: 숨김·보이기·삭제·탈퇴 때 사진 따라가기

**Files:**
- Modify: `lib/community-server.ts` (`photoKeys(sql, where: { postId?: number; userId?: number }): Promise<string[]>`)
- Modify: `app/api/community/flag/route.ts` (post가 이번 신고로 막 숨겨졌을 때만 `movePhotos(keys,'held')`: update … `returning id`가 행을 돌려줄 때, 조건에 `and not hidden` 추가)
- Modify: `app/api/admin/community/route.ts` (post hide → held, show → p, delete → 지우기 전에 키 모아 deletePhotos)
- Modify: `app/api/community/posts/[id]/route.ts` DELETE (지우기 전에 키 모아 → 삭제 성공하면 deletePhotos)
- Modify: `app/api/me/route.ts` DELETE (users 삭제 전에 `photoKeys(sql, { userId })` → deletePhotos)
- Create: `app/api/admin/community/photo/route.ts` (GET ?key= : isAdmin 아니면 403, Worker `/held/<key>` 또는 `/p/<key>`를 받아 그대로 전달, no-store)
- Test: `tests/photo-follow.test.ts`

**Interfaces:**
- Consumes: Task 5 `movePhotos`, `deletePhotos`.
- Produces: `photoAction(before: { hidden: boolean }, action: 'flag-hid' | 'hide' | 'show' | 'delete'): 'held' | 'p' | 'delete' | null` (lib/community-server.ts, 순수):
  - 이미 숨김에서 hide·flag-hid → null
  - 숨김 아님에서 show → null
  - delete → 'delete'

- [ ] **Step 1: 실패하는 테스트** — photoAction 표 전부(6가지 조합). me DELETE 흐름은 Task 11 수동 확인으로 둔다(운영 DB).
- [ ] **Step 2: 실패 확인** — `node --test tests/photo-follow.test.ts` Expected: FAIL
- [ ] **Step 3: 구현** — 라우트마다 photoAction 결과로 movePhotos/deletePhotos 호출. Worker 호출 실패는 글 처리를 막지 않는다(로그만). `shortcut: Worker가 실패하면 사진이 p/에 남음, 출시 후 하루 한 번 숨김 글 사진을 다시 옮기는 정리 작업을 추가`.
- [ ] **Step 4: 통과 확인** — `npm test`, `npx tsc --noEmit -p .` Expected: PASS, exit 0
- [ ] **Step 5: 커밋** — `git commit -m "community: photos follow hide, show, delete and account deletion; operator photo view"`

### Task 8: 근처 조회에 제보 핀과 위치 글 더하기

**Files:**
- Modify: `app/api/community/near/route.ts`
- Modify: `lib/community.ts` (`SpotPin` 타입)
- Modify: `lib/community-server.ts` (`feedRows`에 `around?: { lng; lat; r }` 인자: 있으면 `p.place = any(keys) or (p.geom is not null and st_dwithin(p.geom, point, r) and p.created_at > now() - interval '30 days')`)

**Interfaces:**
- Produces: 응답에 `spots: SpotPin[]`.
  - `SpotPin = { id: number; category: string; title: string; lat: number; lng: number; dist: number; photo: string | null; createdAt: string }`
  - 조건: 반경 안, `ends_at > now()`, 숨김 아님, 차단한 사람 제외. 거리순, 최대 40개, `before`가 있으면 [].

- [ ] **Step 1: 확인 방법** — SQL은 운영 DB 읽기만으로 확인: dev 서버에서 `fetch('/api/community/near?near=127.008,37.492&r=1000')` → 200, `spots` 배열(지금은 []), `pins`·`posts` 그대로. (DB 변경 전이면 geom 칸이 없어 실패하므로 이 확인은 Task 11의 DB 적용 뒤에 한 번 더.)
- [ ] **Step 2: 구현**
- [ ] **Step 3: 확인** — `npx tsc --noEmit -p .` exit 0, `npm test` PASS
- [ ] **Step 4: 커밋** — `git commit -m "community: near returns map report pins and nearby located posts"`

### Task 9: 5단계 글쓰기

**Files:**
- Create: `lib/photo-client.ts` (`fitSize(w, h, max = 1280): { w: number; h: number }` 순수 + `shrinkPhoto(file: File): Promise<{ blob: Blob; w: number; h: number }>` canvas → JPEG 0.8)
- Create: `components/LocationPicker.tsx` (props: `kakao: any | false; start: LatLng | null; onPick(p: { at: LatLng; spot: string; dong: { key: string; name: string } | null }): void`)
  - kakao가 있으면 `keptMap(kakao, 'stops', box, start ?? START, 3)`를 쓰고, 가운데 고정 핀을 둔다.
  - `idle`마다 coord2Address + coord2RegionCode(dongPlace)를 부른다.
  - [현재 위치] 버튼과 "이 위치는 글과 함께 공개돼요" 문구를 둔다.
  - 영역 밖이면 "서울·경기·인천에서만 올릴 수 있어요"를 보여 주고 다음 버튼을 막는다.
  - kakao가 false면 [현재 위치 사용]만 둔다(spot "현재 위치 근처", dong null → place는 가까운 역 또는 내 장소 첫 번째, 없으면 막음).
- Modify: `components/WriteSheet.tsx` → 단계 시트. 위에 1/5 표시와 [이전]·[다음]을 둔다.
  1. 유형 격자: SPOTS 5개 + CATEGORIES 5개.
  2. 위치: LocationPicker. 기존 카테고리는 [위치 없이 올리기]로 지금의 장소 고르기를 쓴다.
  3. 사진 `input type=file accept="image/*" multiple`(2장까지). 안내 문구와 미리보기·지우기를 둔다.
  4. 제목·내용.
  5. 미리보기 + 올리기(FormData). SPOTS.official이면 안전신문고 링크 `https://www.safetyreport.go.kr`을 둔다.
  - props에 `kakao?: any | false; me?: LatLng | null`를 더한다. 기존 호출부(MyBuses, Subway)는 그대로 둬도 동작한다: kakao가 없으면 위치 단계는 [현재 위치 사용]과 [위치 없이 올리기]만 보인다.
- Modify: `app/town/page.tsx`
  - 글쓰기 시트에 kakao·pos를 넘긴다.
  - 시트가 닫히면 TownMap을 `key`로 다시 붙인다. 위치 고르기가 'stops' 지도를 가져갔기 때문이다.
- Test: `tests/photo-client.test.ts`
  - `fitSize(4032, 3024)` → `{w:1280,h:960}`
  - `fitSize(800, 600)` → 그대로
  - `fitSize(3024, 4032)` → `{w:960,h:1280}`

- [ ] **Step 1: 실패하는 테스트** (fitSize) → Step 2: `node --test tests/photo-client.test.ts` FAIL
- [ ] **Step 3: 구현** (fitSize, shrinkPhoto, LocationPicker, WriteSheet 단계, town page 연결)
- [ ] **Step 4: 확인** — `npm test` PASS, `npx tsc --noEmit -p .` exit 0, 브라우저(dev, 위치 override)에서 다섯 단계를 끝까지 넘기되 **올리기는 누르지 않음**. 위치 단계에서 지도를 끌면 주소가 바뀌고, 부산 좌표로 옮기면 다음이 막히는지 확인.
- [ ] **Step 5: 커밋** — `git commit -m "community: 5-step write — kind, map location, photos, title, preview"`

### Task 10: 지도·목록·글 페이지에 보이기, 문구

**Files:**
- Modify: `components/TownMap.tsx`
  - `spots` prop으로 제보 핀(유형 색·아이콘, "제목 앞 8자")을 그린다.
  - 누르면 `onPickSpot(id)`. 정류장 핀과 같은 picked 방식으로, 키는 `spot:<id>`.
- Modify: `app/town/page.tsx`
  - 응답의 spots를 보관한다.
  - 제보 핀 미리보기 카드: 사진 썸네일, 제목, "200m · 30분 전", [보기] → `/town/<id>`.
- Modify: `components/PostList.tsx`
  - 제목이 있으면 제목을 굵게 보여 준다.
  - 첫 사진이 있으면 tw-thumb 자리에 `<img src={photoUrl(key)} loading="lazy" alt="">`를 넣는다.
  - endsAt이 지났으면 "지난 제보" 알약을 붙인다.
- Modify: `components/PostView.tsx`
  - 사진을 넣는다(누르면 크게, 같은 화면 안 전체 보기).
  - 주소 한 줄과 [카카오맵에서 보기]를 넣는다. 링크는 `https://map.kakao.com/link/map/${encodeURIComponent(title)},${lat},${lng}`이다.
  - 지난 제보 표시를 붙인다.
  - 신고 사유 문구는 `['privacy','개인정보 노출 (얼굴·차량번호 포함)']`이다.
- Modify: `app/admin/community/page.tsx` — 신고된 글의 사진을 `/api/admin/community/photo?key=`로 보여 준다.
- Modify: `app/community-rules/page.tsx`, `app/privacy/page.tsx` — 스펙 "신고·이용규칙·개인정보" 문단 그대로.
- Modify: `docs/PROJECT_SUMMARY.md` 8장(출시 때 할 일) — 위치정보법 확인 항목에 "사건 위치 저장, 사진 게시(불법촬영물 의무)"를 더한다.
- Modify: `app/globals.css` — 제보 핀 색(parking #e5484d, hazard #ff7a45, animal #e0a100, found #8b5cf6, stop_issue #3b82f6), 사진 썸네일 `object-fit: cover`.

- [ ] **Step 1: 구현**
- [ ] **Step 2: 확인** — `npx tsc --noEmit -p .` exit 0, `npm test` PASS. 브라우저에서 fetch를 가로채 가짜 spots·사진 글 3개로:
  - 지도 제보 핀을 누르면 카드가 뜬다.
  - 목록 썸네일이 보이고 지난 제보 알약이 붙는다.
  - 폰 크기·다크 모드에서도 확인한다.
- [ ] **Step 3: 커밋** — `git commit -m "town: map report pins, photo thumbnails, post photos and Kakao Map link, rules and privacy text"`

### Task 11: 승인 받아 켜기 (사용자 승인 단계)

각 단계는 사용자에게 무엇을 하는지 말하고 "응"을 받은 뒤에만 한다.

- [ ] **Step 1:** R2 버킷 `tayou-photos` 만들기 (Cloudflare MCP `r2_bucket_create` 또는 `wrangler r2 bucket create`).
- [ ] **Step 2:** `cd photos && npx wrangler secret put PHOTO_SECRET`(값은 사용자가 터미널에 직접 입력) → `npx wrangler deploy`. 확인: `curl -s -o /dev/null -w "%{http_code}" https://tayou-photos.<account>.workers.dev/p/00000000000000000000000000000000.jpg` → 404.
- [ ] **Step 3:** Vercel 환경변수 `PHOTO_WORKER_URL`, `PHOTO_SECRET`, `NEXT_PUBLIC_PHOTO_URL`(사용자가 대시보드에서 넣거나 `vercel env add`).
- [ ] **Step 4:** `db/032-map-reports.sql`를 운영 DB에 적용(트랜잭션, 적용 뒤 `\d posts`와 `post_photos` 존재 확인).
- [ ] **Step 5:** 브랜치 → main 합치기와 푸시(배포). 확인: `/api/community/near` 200 + `spots` 키.
- [ ] **Step 6:** 사용자 승인 받고 폰에서 테스트 제보 1개(사진 1장) 올리기 → 지도 핀·목록 썸네일·글 페이지 사진 확인 → 그 글 삭제 → `GET /p/<key>` 404 확인.
