# 지하철 막차 알림 구현 계획 (지하철 알림 공통 기반 포함)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 지하철 방향 카드의 🌙 막차로 "막차 20분 전" 푸시를 받는다. 지하철 알림 테이블·API·목록·워커 라운드를 함께 만들어 도착 알림 계획이 그 위에 얹힌다.

**Architecture:** 역코드(`subway_lines`)는 역 가져오기 스크립트가 한 번에 채운다. 막차 시각은 서울 시간표 API를 (역코드, 요일구분, 방향)별로 받아 `subway_last`에 7일 캐시한다. 판정은 순수 함수(lib/subway-alert-logic.ts), 발송은 워커의 두 번째 크론 트리거.

**Tech Stack:** Next.js 16 App Router (AGENTS.md: node_modules/next/dist/docs 먼저), React 19, postgres.js, Cloudflare Worker, `node --test`. 새 의존성 없음.

**Spec:** docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md (§3, §4, §7, §8)

## Global Constraints
- 운행일 = KST − 4시간의 날짜. 요일·WEEK_TAG·last_notified_on 모두 운행일 기준 (spec §4-2).
- `LAST_MIN` = 20 (lib/alert-logic.ts 값을 그대로 import).
- 시간표 캐시 7일, 워커 한 번에 시간표 새로 받기 최대 4개, 카운터 이름 `seoul_subway_tt`, 한도 900.
- 사용자당 지하철 알림 최대 10개.
- 운영 DB(로컬 .env도 운영) 마이그레이션, 역 가져오기, wrangler secret/deploy, push는 각각 사용자 확인 후.
- 키 값을 출력·커밋하지 않는다.
- 커밋 메시지 끝: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. 자정 넘은 막차(LEFTTIME `24:20:00`): 23:50에 계산하면 30분, 00:05에 계산하면 15분이어야 한다. 00:05의 운행일은 전날.
2. 토요일·일요일·공휴일 시간표 선택 (운행일 기준, 금요일 밤 00:30은 금요일 = 평일 시간표).
3. 방향 매핑: 2호선 내선/외선, 일반 노선 상행/하행이 시간표 INOUT 1/2와 맞는지.
4. 시간표가 없는 역(경춘선 가평): 버튼이 안 보이고 워커가 매번 다시 받지 않는다 (빈 결과도 캐시).
5. 역 재가져오기가 알림이 가리키는 역을 지우지 않는다.

---

### Task 1: 운행일·요일구분·방향·막차 순수 함수

**Files:**
- Create: `lib/subway-tt.ts`
- Test: `tests/subway-tt.test.ts`

**Interfaces:**
- Produces:
  - `serviceDay(d: Date): { date: string; dayBit: number }` — KST−4h 기준 날짜와 요일 비트(월=1 … 일=64, `kstNow`와 같은 비트).
  - `weekTag(date: string): 1 | 2 | 3` — 공휴일/일 3, 토 2, 그 외 1 (`isHoliday` from lib/holidays.ts).
  - `inoutOf(updn: string): 1 | 2` — 상행·내선 1, 하행·외선 2.
  - `type TtRow = { LEFTTIME: string; SUBWAYENAME: string }`
  - `lastTrain(rows: TtRow[]): { time: string; dest: string } | null` — LEFTTIME 최댓값, `''`·`00:00:00` 제외.
  - `minutesUntil(last: string, nowTime: string): number` — nowTime(HH:MM:SS, KST)이 04:00 전이면 +24h로 보고 분 차이(소수 허용).

- [ ] **Step 1: 실패하는 테스트 작성**
```ts
test('serviceDay: before 04:00 KST belongs to the previous day', () => {
  assert.deepEqual(serviceDay(new Date('2026-11-16T15:30:00Z')), { date: '2026-11-16', dayBit: 1 }); // KST 11-17(화) 00:30 → 월요일 운행
  assert.deepEqual(serviceDay(new Date('2026-11-16T19:30:00Z')), { date: '2026-11-17', dayBit: 2 }); // KST 11-17 04:30 → 화요일
});
test('weekTag: weekday 1, Saturday 2, Sunday and holidays 3', () => {
  assert.equal(weekTag('2026-11-16'), 1); assert.equal(weekTag('2026-11-21'), 2);
  assert.equal(weekTag('2026-11-22'), 3); assert.equal(weekTag('2026-12-25'), 3);
});
test('inoutOf: 상행/내선 1, 하행/외선 2', () => {
  assert.equal(inoutOf('상행'), 1); assert.equal(inoutOf('내선'), 1); assert.equal(inoutOf('하행'), 2); assert.equal(inoutOf('외선'), 2);
});
test('lastTrain: latest LEFTTIME incl. after midnight; terminal rows ignored', () => {
  // live 정부과천청사 4호선 하행 평일 tail, 2026-11-15
  assert.deepEqual(lastTrain([{ LEFTTIME: '23:42:00', SUBWAYENAME: '오이도' }, { LEFTTIME: '24:20:00', SUBWAYENAME: '금정' },
    { LEFTTIME: '23:56:00', SUBWAYENAME: '안산' }, { LEFTTIME: '00:00:00', SUBWAYENAME: '당고개' }]), { time: '24:20:00', dest: '금정' });
  assert.equal(lastTrain([]), null);
});
test('minutesUntil: 24:xx is after midnight', () => {
  assert.equal(minutesUntil('24:20:00', '23:50:00'), 30);
  assert.equal(minutesUntil('24:20:00', '00:05:00'), 15);
  assert.equal(minutesUntil('23:52:00', '23:30:00'), 22);
  assert.ok(minutesUntil('23:52:00', '23:55:00') < 0);
});
```
- [ ] **Step 2:** `node --test tests/subway-tt.test.ts` → FAIL (모듈 없음).
- [ ] **Step 3:** `lib/subway-tt.ts` 구현. `serviceDay`는 `kstNow(new Date(d.getTime() - 4 * 3600_000))`를 재사용해 date·dayBit만 돌려준다. `minutesUntil`은 `HH:MM:SS`를 초로 바꿔 `(last − now') / 60`.
- [ ] **Step 4:** `node --test tests/subway-tt.test.ts` → PASS, `npm test` 전체 PASS.
- [ ] **Step 5: 커밋** `subway: service day, timetable tag, last-train helpers`

### Task 2: 막차 판정과 알림 입력 검증

**Files:**
- Create: `lib/subway-alert-logic.ts`, `lib/subway-alert-input.ts`
- Modify: `lib/subway.ts` (LINES에 `tt` 필드, spec §4-4 값 그대로)
- Test: `tests/subway-alert-logic.test.ts`, `tests/subway-alert-input.test.ts`

**Interfaces:**
- Consumes: Task 1 `minutesUntil`, `LAST_MIN`·`Decision` from lib/alert-logic.ts.
- Produces:
  - `type SubwayAlertRow = { id: number; name: string; lineId: string; updn: string; heading: string; kind: 'arrival' | 'last'; threshold: number | null; leadMin: number | null; days: number; startTime: string | null; endTime: string | null; active: boolean; lastNotifiedOn: string | null; skipHolidays: boolean }`
  - `isSubwayDue(a: SubwayAlertRow, day: { date: string; dayBit: number }, nowTime: string): boolean` — active, 요일, 운행일 미발송, 공휴일 쉬기(막차는 공휴일에도 운행하므로 `skipHolidays`는 arrival에만 적용). arrival은 시간대 안, last는 시간대 검사 없음.
  - `decideSubwayLast(a: SubwayAlertRow, last: { time: string; dest: string } | null, nowTime: string): Decision` — 0 < m ≤ LAST_MIN + 2 → 발송, 메시지 `🌙 {노선} 막차가 {round(m)}분 뒤 떠나요 · {HH:MM} {dest}행\n{stationTitle(name)} · {heading} 방면`. 아니면 `{ notify: false, diff }`.
  - `LINES[id].tt: string` (시간표 LINE_NUM).
  - `parseSubwayAlertInput(b): { ok: true; value: SubwayAlertInput } | { ok: false; error: string }` — name ≤30, lineId ∈ LINES, updn ∈ 상행/하행/내선/외선, heading ≤30, kind, days 1..127; arrival: threshold 2..8 또는 leadMin 1..30 중 하나, start<end (HH:MM); last: threshold·leadMin·시간 null.

- [ ] **Step 1: 실패하는 테스트 작성**
```ts
const last = (o = {}) => ({ id: 1, name: '강남', lineId: '1002', updn: '내선', heading: '역삼', kind: 'last' as const, threshold: null, leadMin: null,
  days: 127, startTime: null, endTime: null, active: true, lastNotifiedOn: null, skipHolidays: true, ...o });
test('decideSubwayLast: within 20(+2) minutes sends once with time and destination', () => {
  const d = decideSubwayLast(last(), { time: '23:52:00', dest: '성수' }, '23:31:00');
  assert.ok(d.notify && d.message.startsWith('🌙 2호선 막차가 21분 뒤 떠나요 · 23:52 성수행') && d.message.endsWith('강남역 · 역삼 방면'));
  assert.equal(decideSubwayLast(last(), { time: '23:52:00', dest: '성수' }, '23:20:00').notify, false);
  assert.equal(decideSubwayLast(last(), { time: '23:52:00', dest: '성수' }, '23:53:00').notify, false); // already gone
  assert.equal(decideSubwayLast(last(), null, '23:40:00').notify, false);
});
test('decideSubwayLast: after-midnight last train at 00:05', () => {
  assert.ok(decideSubwayLast(last(), { time: '24:20:00', dest: '금정' }, '00:05:00').notify);
});
test('isSubwayDue: last ignores time window and holidays; arrival needs its window', () => {
  const day = { date: '2026-12-25', dayBit: 16 };
  assert.equal(isSubwayDue(last(), day, '23:30:00'), true);
  assert.equal(isSubwayDue(last({ lastNotifiedOn: '2026-12-25' }), day, '23:30:00'), false);
  const arr = last({ kind: 'arrival', threshold: 3, startTime: '07:30', endTime: '08:30' });
  assert.equal(isSubwayDue(arr, { date: '2026-11-16', dayBit: 1 }, '07:45:00'), true);
  assert.equal(isSubwayDue(arr, { date: '2026-11-16', dayBit: 1 }, '09:00:00'), false);
  assert.equal(isSubwayDue(arr, day, '07:45:00'), false); // holiday rest
});
```
입력 검증 테스트: 정상 last·arrival 각 1건, threshold 9 거절, threshold와 leadMin 둘 다 없음 거절, 모르는 lineId 거절, start ≥ end 거절, last에 보낸 threshold는 null로 정리.
- [ ] **Step 2:** 두 테스트 파일 실행 → FAIL.
- [ ] **Step 3:** 구현. `LINES`에 `tt` 추가 후 기존 tests/subway.test.ts의 LINES 단언이 깨지면 그 단언을 새 모양으로 고친다.
- [ ] **Step 4:** `npm test` → 전체 PASS.
- [ ] **Step 5: 커밋** `subway: last-train decision and alert input`

### Task 3: 테이블과 역코드 가져오기

**Files:**
- Create: `db/010-subway-alerts.sql`
- Modify: `lib/subway-stations.ts` (역코드 매칭 함수), `scripts/import-subway-stations.ts`
- Test: `tests/subway-stations.test.ts`

**Interfaces:**
- Produces:
  - 테이블 `subway_lines`, `subway_last`, `subway_alerts`, `subway_polls` (spec §7). `subway_alerts.name`·`subway_polls.name` → `subway_stations(name)`; `subway_last` PK (station_cd, week_tag, inout_tag), `last_time text null`(시간표 없음도 캐시), `dest text null`, `fetched_on date not null`. RLS on.
  - `buildLineCodes(rows: { STATION_CD: string; STATION_NM: string; LINE_NUM: string }[], stationNames: string[]): { rows: { name: string; line: string; stationCd: string }[]; unmatched: string[] }` — `matchKey` 같은 역에 붙이고, 같은 key 후보가 여럿이면 이름이 정확히 같은 것, 아니면 가장 짧은 이름 (buildStations와 같은 규칙).

- [ ] **Step 1: 실패하는 테스트**: `buildLineCodes([{STATION_CD:'0222',STATION_NM:'강남',LINE_NUM:'02호선'},{STATION_CD:'4307',STATION_NM:'강남',LINE_NUM:'신분당선'},{STATION_CD:'0426',STATION_NM:'서울',LINE_NUM:'04호선'},{STATION_CD:'9999',STATION_NM:'없는역',LINE_NUM:'01호선'}], ['강남','서울역'])` → rows 3개(서울 → '서울역'), unmatched `['없는역']`.
- [ ] **Step 2:** 실행 → FAIL.
- [ ] **Step 3:** 구현. SQL 파일 작성(create if not exists). 스크립트: `SearchSTNBySubwayLineInfo/1/1000/` 한 번 더 호출(총 4회), `buildLineCodes` 결과를 `subway_lines`에 upsert(이름 기준 전부 지우고 다시 넣기, 트랜잭션), 못 붙인 이름 출력. 역 삭제 조건에 `and name not in (select name from subway_alerts)` 추가.
- [ ] **Step 4:** `npm test` PASS, `npx tsc --noEmit -p .` 통과.
- [ ] **Step 5: 커밋** `subway: station codes and alert tables`
- [ ] **Step 6 (사용자 확인 후):** 운영 DB에 db/010 적용, `npm run import-subway-stations` 실행. Expected: "역코드 N줄", 못 붙은 이름 목록(서울역 계열이 붙었는지 확인).

### Task 4: 막차 조회 API와 시간표 캐시

**Files:**
- Create: `lib/subway-last.ts` (DB 캐시 + fetch, 앱·워커 공용), `app/api/subway/last/route.ts`
- Modify: `lib/db.ts` (`SUBWAY_TT_LIMIT = 900`)
- Test: `tests/subway-last.test.ts`

**Interfaces:**
- Consumes: Task 1 함수, `subway_lines`, `subway_last`, `countCall`.
- Produces:
  - `ttUrl(key: string, stationCd: string, week: 1|2|3, inout: 1|2): string`
  - `fetchLastTrain(key, stationCd, week, inout, f = fetch): Promise<{ time: string; dest: string } | null | 'fail'>` — 응답 INFO-000 → `lastTrain(rows)`, 빈/INFO-200 → null, 그 외 'fail'.
  - `getLastTrain(sql, key, name, lineId, updn, date, opts: { fetchIfStale: boolean }): Promise<{ time: string; dest: string } | null>` — subway_lines에서 역코드(line = LINES[lineId].tt), subway_last 캐시(7일), 없거나 오래되면 받아서 저장(null도 저장). 한도 초과·'fail'이면 캐시 그대로(없으면 null).
  - `GET /api/subway/last?name=&line=&updn=` → `{ last: { time, dest } | null, week: 1|2|3 }`.

- [ ] **Step 1: 실패하는 테스트**: `fetchLastTrain`에 가짜 fetch 3가지 — INFO-000 rows(Task 1 픽스처) → `{time:'24:20:00',dest:'금정'}`, `{ "RESULT": { "CODE": "INFO-200" } }` → null, HTTP 500 → 'fail'. `ttUrl('K','0222',1,1)`이 `http://openapi.seoul.go.kr:8088/K/json/SearchSTNTimeTableByIDService/1/1000/0222/1/1/`.
- [ ] **Step 2:** FAIL 확인. **Step 3:** 구현. **Step 4:** `npm test` PASS.
- [ ] **Step 5 (Task 3 Step 6 이후):** dev 서버에서 `curl "localhost:3000/api/subway/last?name=강남&line=1002&updn=내선"` → `last.time`이 23:xx 또는 24:xx, `?name=가평&line=1067&updn=상행` → `last: null`. 같은 요청 두 번째는 `api_usage`의 `seoul_subway_tt`가 늘지 않음.
- [ ] **Step 6: 커밋** `subway: last-train lookup with a 7-day timetable cache`

### Task 5: 지하철 알림 API

**Files:**
- Create: `app/api/subway/alerts/route.ts` (GET, POST), `app/api/subway/alerts/[id]/route.ts` (PATCH active, DELETE)
- Modify: `lib/alerts-client.ts` (`SubwayAlertItem`, `loadSubwayAlerts`, `subwayWhenText`)

**Interfaces:**
- Consumes: Task 2 `parseSubwayAlertInput`.
- Produces:
  - `GET` → `{ alerts: SubwayAlertItem[] }` (`{ id, name, line_id, updn, heading, kind, threshold, lead_min, days, start_time, end_time, active, last_notified_on, skip_holidays }`, 시간은 HH:MM).
  - `POST` body = SubwayAlertInput → 201 `{ id }`; 역 없음 400, 10개 초과 400, 같은 (name, line_id, updn, kind='last')가 이미 있으면 400 "이미 막차 알림이 있어요".
  - `PATCH /[id] { active }`, `DELETE /[id]`: 기존 `/api/alerts/[id]`와 같은 모양(본인 것만, 없으면 404).
  - `subwayWhenText(a)`: last → `막차 20분 전`, arrival → `N정거장 전` | `걸어서 N분`.

- [ ] **Step 1:** 라우트 작성(기존 app/api/alerts 패턴 그대로, `params: Promise<…>`).
- [ ] **Step 2:** `npx tsc --noEmit -p .`, `npm test` PASS.
- [ ] **Step 3 (DB 적용 후):** 로그아웃 상태 `curl -i localhost:3000/api/subway/alerts` → 401.
- [ ] **Step 4: 커밋** `subway: alert API`

### Task 6: 🌙 막차 시트와 알림 목록

**Files:**
- Create: `components/SubwayAlertSheet.tsx`
- Modify: `components/Subway.tsx` (방향 카드에 🌙 막차), `app/alerts/page.tsx`, `components/MyAlerts.tsx` (지하철 알림도 표시), `app/globals.css`

**Interfaces:**
- Consumes: Task 4 `/api/subway/last`, Task 5 API, `requestLogin`, `DAYS`, `PushButton`.
- Produces: `SubwayAlertSheet({ station: SubwayStation; line: SubwayLine; dir: SubwayDirection; kind: 'last' | 'arrival'; walkMin: number | null; onClose; onSaved })` — 도착 알림 계획이 kind 'arrival' 폼을 채운다(이번엔 'last'만 구현, 'arrival'은 렌더하지 않음).

- [ ] **Step 1:** 방향 카드 헤더 오른쪽에 `🌙 막차` pill. 카드가 처음 보일 때 `/api/subway/last`를 방향별 1회 조회(역·노선이 바뀔 때만), `last: null`이면 pill 숨김. 로그아웃이면 `requestLogin('막차 알림을 받을 수 있어요')`.
- [ ] **Step 2:** 시트: "오늘 막차 {HH:MM} {dest}행 ({평일|토요일|휴일} 시간표)", 요일 칩(기본 매일), 푸시 미구독이면 PushButton, [알림 만들기] → POST, 성공 시 flash "막차 알림을 만들었어요".
- [ ] **Step 3:** /alerts와 홈 MyAlerts에 지하철 알림 행: `🚇 {stationTitle(name)} · {heading} 방면` / `{subwayWhenText} · {dayText}`; 켜기/끄기·삭제는 `/api/subway/alerts/[id]`. 버스 알림 동작은 그대로.
- [ ] **Step 4:** `npx tsc --noEmit -p .`, `npm test`, `npm run build` 통과.
- [ ] **Step 5 (DB 적용 후, 브라우저):** 강남 2호선 방향 카드에 🌙 막차가 보이고, 가평(경춘선)에는 안 보인다. 로그아웃에서 누르면 로그인 시트. (로그인 흐름은 사용자 로그인 필요.)
- [ ] **Step 6: 커밋** `subway: last-train alert sheet and alert list`

### Task 7: 워커 지하철 라운드 (막차)

**Files:**
- Modify: `worker/src/index.ts` (scheduled에서 `event.cron` 분기, `subwayRound`), `worker/wrangler.toml` (crons 두 개, 비밀값 주석)
- Create: `worker/src/subway.ts`

**Interfaces:**
- Consumes: Task 1 `serviceDay`, `weekTag`, `inoutOf`; Task 2 `isSubwayDue`, `decideSubwayLast`; Task 4 `getLastTrain`; `pushAll`, `toPayload`.
- Produces: `subwayRound(env, sql): Promise<void>`; 이후 도착 알림 계획이 같은 함수에 arrival 분기를 더한다.

- [ ] **Step 1:** wrangler.toml `crons = ["* * * * *", "*/1 * * * *"]`; `scheduled(event)`에서 `event.cron === '*/1 * * * *'`이면 `subwayRound`, 아니면 기존 `run`. `Env`에 `SEOUL_SUBWAY_ARRIVAL_KEY?`, `SUBWAY_ALERTS?`.
- [ ] **Step 2:** `subwayRound`: 운행일 기준으로 due 지하철 알림 조회(푸시 구독 있는 사용자, 휴가 모드 제외, last_notified_on < 운행일) → kind 'last'만 → (name, lineId, updn)별 `getLastTrain(..., { fetchIfStale })`(새로 받기 최대 4개) → `decideSubwayLast` → `pushAll(toPayload(message, `${APP_URL}/subway?station=${encodeURIComponent(name)}`))` → 보낸 것 `last_notified_on = 운행일`. 하위 요청 50 예산은 버스와 같은 방식으로 센다.
- [ ] **Step 3:** `npx tsc --noEmit -p .`; `npm run worker-once` 방식으로 로컬 1회 실행할 수 있게 scripts/run-worker-once.ts에 `--subway` 인자 추가 → 실행 시 "subway due=N" 로그. (운영 DB라 실제 발송될 수 있음: 테스트 알림은 만들지 않은 상태로 실행.)
- [ ] **Step 4: 커밋** `worker: subway round for last-train alerts`
- [ ] **Step 5 (사용자 확인 후):** `wrangler secret put SEOUL_SUBWAY_ARRIVAL_KEY`(값은 .env에서 파이프), `wrangler deploy`. Expected: Cloudflare 로그에 두 트리거 모두 실행, subway 라운드 "due=0".

### Task 8: 마무리 확인
- [ ] `npm test`, `npm run build` 통과.
- [ ] 사용자 로그인 후: 막차 알림 하나 만들기 → /alerts에 보임 → 끄기/켜기/삭제. 발송 확인은 그날 막차 20분 전 로그로.
- [ ] spec §9 배포 순서를 보여 주고 확인받은 항목만 실행.
