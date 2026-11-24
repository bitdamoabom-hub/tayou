# 안드로이드 위젯 + 잠금화면 실시간 알림 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 안드로이드 앱에 홈 화면 위젯(2×1, 4×2)과 잠금화면 실시간 알림(대기 중·탑승 중)을 넣고, 모든 화면에 "차가 어디까지 왔는지"를 보여 준다.

**Architecture:** 위젯이 그릴 내용은 서버의 새 공개 API `/api/widget`이 TypeScript로 계산하고(기존 `stripRows`·도착 정보 재사용), 자바 위젯은 그 JSON을 그리기만 한다. "자동" 위젯이 고를 정류장은 앱(웹)이 열릴 때 계산해 기기 저장소에 쓴다. 잠금화면은 Worker가 바뀐 값만 FCM 데이터 푸시(`type: live`)로 보내고, 네이티브 서비스가 하나의 알림(`live`)을 그리고 바꾸며, 보낼 때가 되면 그 알림이 울린다.

**Tech Stack:** Next.js route handlers, Cloudflare Worker, Postgres, node --test, Capacitor 8 Android(자바, AppWidgetProvider, WorkManager, RemoteViews, FirebaseMessagingService), JUnit 4

**Spec:** docs/superpowers/specs/2026-11-24-android-widget-lockscreen-design.md

## Global Constraints

- 모든 위젯과 잠금화면에 **차 위치 줄 + 진행 트랙**(spec 0장). 위치를 모르면 "위치 정보 없음"을 흐리게, 칸은 남김.
- 위젯은 **절대 시각만**("08:12 도착"), "N분 뒤" 금지. "몇 시 기준" 표시, 기준에서 2분 넘으면 시각·위치를 흐리게 + ↻ 강조.
- 잠금화면 알림은 하나(태그 `live`). 갱신은 조용한 채널 `tayou_live`, 보낼 때는 소리 채널 `tayou_alert`로 같은 알림을 다시 올려 한 번 울림. 웹 푸시는 지금 그대로.
- 남은 시간 "(4분 뒤)"는 기기 카운트다운(크로노미터, `when` = 도착 예정 시각).
- Worker는 값이 바뀔 때만 `live`를 보냄(도착 예정 30초 이상, 몇 정거장 전, 지금 정류장, 목록 구성). 회차 예산을 넘으면 그 회차는 건너뜀.
- 위젯·알림 저장소에 토큰·쿠키·개인정보를 두지 않음. 잠금화면 버튼은 `CookieManager` 쿠키로 API를 부르고, 401/실패면 앱을 엶.
- 무료/유료는 기존 출시 스위치(`plansOn()`, Worker `PLANS_ON`)를 따름: 위젯 1개 무료, 둘째부터 유료. 잠금화면은 모두.
- 빌드: `cd mobile/android && JAVA_HOME="C:/Program Files/Microsoft/jdk-21.0.13.102-hotspot" ./gradlew assembleDebug testDebugUnitTest` (Android Studio의 Java 25로는 안 됨). `compileSdk 36`, `minSdk 24`.
- 웹 테스트: `npm test`, 타입: `npx tsc --noEmit`.
- 운영 DB 변경(040)은 사용자 승인 뒤, 그 코드를 배포하기 전에.

## Review Focus

- 위젯이 몇 시간 안 갱신된 채 있을 때(배터리 절약, 네트워크 없음): 위치 줄 "3정거장 전"이 새 정보처럼 보이면 안 됨 → Task 5 `isStale` 테스트.
- FCM이 순서가 바뀌어 옛 `live`가 늦게 올 때: 화면이 뒤로 가면 안 됨 → Task 7 `LiveState.accept` 테스트(`at`이 더 오래된 것은 버림).
- 네이티브가 `live` 메시지를 처리하다 실패할 때 울려야 할 알림이 사라지면 안 됨 → Task 7: `ring`이면 예외 시 기본 알림을 띄우는 테스트.
- Worker가 `end`를 못 보냈을 때(예산, 실패) 잠금화면에 알림이 남으면 안 됨 → Task 7: `setTimeoutAfter`(마지막 `at` + 3분)로 스스로 사라짐, `LiveState` 테스트.
- 서울 외 노선이나 위치를 모르는 탑승: 진행 막대 대신 글자만 → Task 6 `rideLive` 테스트(`stopsAway: null`).

---

### Task 1: 위젯 카드 계산 (서버, 순수 함수)

**Files:** Create `lib/widget-card.ts`, Test `tests/widget-card.test.ts`

**Interfaces — Produces** (`Arrival`: lib/alert-logic.ts, `RouteStop`: lib/bus-position.ts, `SubwayTrain`: lib/subway.ts):
```ts
export type TrackCell = 'stop' | 'bus' | 'gap' | 'mine';
export type Position = { stopsAway: number | null; nowName: string | null; track: TrackCell[] };
export type WidgetRow = { mode: 'bus' | 'subway'; title: string; place: string; times: string[]; // "08:12" 최대 3개, 첫째가 큰 글자
  position: Position; leaveAt: string | null; url: string };
export type WidgetCard = { at: string; rows: WidgetRow[] }; // at = "08:05" 기준 시각(KST)
export function trackCells(stopsAway: number | null): TrackCell[];
export function busRow(arrivals: Arrival[], stops: RouteStop[], pick: { region: string; id: string; routeId: number; place: string; walkMin: number | null }, now: Date): WidgetRow | null;
export function subwayRow(trains: SubwayTrain[], pick: { name: string; lineId: string; updn: string; place: string; walkMin: number | null }, now: Date): WidgetRow | null;
```
- `trackCells`: `stripShape`(lib/my-bus.ts)와 같은 줄임 규칙. 0~5 → `['bus', 'stop'×(n-1), 'mine']`(0이면 `['bus']`가 곧 'mine' 자리: `['bus']`), 5 넘으면 `['bus','gap','stop','stop','mine']`, null → `[]`.
- `busRow`: 고른 노선의 `predictTimeSec1/2`로 도착 시각, `nowName`은 `stops`에서 `seq === staOrder - locationNo1`(`stripRows`의 정류장 찾기와 같게), `leaveAt` = 첫 도착 − 걸음.
- `subwayRow`: `SubwayTrain.now`(lib/subway.ts)와 상태의 "N정거장 전"에서 `stopsAway`.

- [ ] 테스트: `trackCells(3)` → `['bus','stop','stop','mine']`; `trackCells(8)` → `['bus','gap','stop','stop','mine']`; `trackCells(null)` → `[]`; `busRow`가 08:05에 `predictTimeSec1: 420, locationNo1: 3, staOrder: 12`, 정류장 9번 "○○" → `times[0] === '08:12'`, `position.nowName === '○○'`, `stopsAway === 3`, walkMin 3 → `leaveAt === '08:09'`; 정보 없는 도착(`hasInfo` false)만 있으면 `null`; `subwayRow`가 "[2]번째 전역 (이수)" → `stopsAway 2, nowName '이수'`.
- [ ] 실패 확인 → 구현 → `npm test` 통과 → 커밋 `위젯 카드 계산(도착 시각·차 위치·트랙)`.

### Task 2: 공개 API `/api/widget`

**Files:** Create `app/api/widget/route.ts`

**Interfaces — Consumes:** Task 1. 도착 정보는 `app/api/stations/[region]/[id]/arrivals`가 쓰는 같은 함수(`lib/stop-arrivals.ts`)와 같은 한도 카운터, 정류장 목록은 `app/api/routes/[routeId]/[kind]` `stops`와 같은 함수. 지하철은 `/api/subway/arrivals`와 같은 함수.
**Produces:** `GET /api/widget?b=<region>:<id>:<routeId>:<walk>&s=<name>:<lineId>:<updn>:<walk>` (각각 0~2개, 합쳐서 최대 2) → `WidgetCard`. 로그인 없음. `Cache-Control`은 도착 API와 같게(CDN 20초). 잘못된 입력은 400.

- [ ] `npx tsc --noEmit` 통과. dev 서버에서 버스 1·지하철 1을 불러 `rows[*].position`이 채워지는지 확인 → 커밋.

### Task 3: "자동" 위젯용 시간대 목록 (웹)

**Files:** Create `lib/widget-slots.ts`, `lib/native-widget.ts`; Modify `components/NativeBridge.tsx`; Test `tests/widget-slots.test.ts`

**Interfaces — Produces** (`Favorite`: lib/favorites.ts, `SubwayFav`: lib/subway-favorites.ts, `AlertItem`/`SubwayAlertItem`: lib/alerts-client.ts, `Routine`: lib/routine.ts):
```ts
export type WidgetPlace = { key: string; b?: string; s?: string; label: string }; // b/s = Task 2의 쿼리 값
export type WidgetSlot = { from: string; to: string; places: WidgetPlace[] }; // "HH:MM" KST, places 최대 2
export type WidgetSync = { favorites: WidgetPlace[]; slots: WidgetSlot[]; fallback: WidgetPlace[]; plan: 'free' | 'paid'; plansOn: boolean; savedAt: string };
export function widgetSlots(favs: { bus: Favorite[]; subway: SubwayFav[] }, alerts: AlertItem[], subAlerts: SubwayAlertItem[], routines: Routine[], now: Date): { slots: WidgetSlot[]; fallback: WidgetPlace[] };
export async function syncWidget(sync: WidgetSync): Promise<void>; // 앱 안에서만, TayouWidget.save({ json })
```
- 오늘 남은 알림·루틴 시간대 → 그 정류장(루틴은 첫 구간), 겹치면 시작이 이른 것 먼저, 최대 2곳. `fallback` = 홈 첫 카드 기준(`pickStartStop`이 없을 때의 첫 즐겨찾기 버스 1 + 지하철 1).
- `NativeBridge`: 앱일 때 즐겨찾기·알림·루틴을 읽은 뒤와 페이지가 숨겨질 때(`visibilitychange`) `syncWidget`.

- [ ] 테스트: 07:30, 출근 루틴 07:50–08:20(찬우물 11-5) → `slots[0]` = `{from:'07:50', to:'08:20', places:[찬우물]}`; 이미 끝난 시간대는 빠짐; 알림이 없으면 `slots: []`, `fallback`은 즐겨찾기 버스 1·지하철 1.
- [ ] 실패 확인 → 구현 → `npm test`, `tsc` 통과 → 커밋.

### Task 4: 일반 알림 "오늘은 쉬기"

**Files:** Modify `app/api/alerts/[id]/route.ts`, `app/api/subway/alerts/[id]/route.ts` (PATCH), 필요하면 입력 파서와 그 테스트

- `PATCH { restToday: true }` → 내 알림이면 `last_notified_on` = 오늘(버스는 KST 날짜, 지하철은 서비스 날짜 KST−4h, `db/010` 주석). Worker는 이미 `lastNotifiedOn === 오늘`이면 안 봄(lib/alert-logic.ts). 남의 알림은 404.
- [ ] 파서 테스트(`restToday`만 있는 본문 허용, 다른 값과 섞이면 400) → 구현 → `npm test` 통과 → 커밋.

### Task 5: 안드로이드 위젯

**Files:** Create in `mobile/android/app/src/main/java/kr/co/tayou/app/`: `WidgetStore.java`(SharedPreferences, `WidgetSync` JSON), `WidgetPlugin.java`(Capacitor 플러그인 `TayouWidget.save`), `TayouWidgetSmall.java`·`TayouWidgetLarge.java`(AppWidgetProvider 2×1·4×2), `WidgetConfigActivity.java`(즐겨찾기 또는 "자동" 고르기), `WidgetRefreshWorker.java`(WorkManager 15분), `WidgetRender.java`(JSON → RemoteViews), `WidgetPick.java`(순수: 지금 시각의 places 고르기, `isStale`); res: `layout/widget_small.xml`, `layout/widget_large.xml`, `xml/widget_small_info.xml`, `xml/widget_large_info.xml`, `drawable/mascot_wait.xml`(임시 벡터, 사용자 PNG가 오면 교체), 트랙 점 drawable; Modify `MainActivity.java`(`registerPlugin(WidgetPlugin.class)`), `AndroidManifest.xml`, `app/build.gradle`(work-runtime); Test `mobile/android/app/src/test/java/kr/co/tayou/app/WidgetPickTest.java`

**Interfaces — Consumes:** Task 2 API, Task 3 `WidgetSync` JSON. **Produces:** `WidgetPick.places(String syncJson, String configKey, java.time.LocalTime now)` → 위젯이 부를 `b`/`s` 쿼리, `WidgetPick.isStale(String at, LocalTime now)` (2분 넘으면 true), `WidgetUpdater.refreshAll(Context)`(Task 7이 부름).
- 모양: spec 1장 + 0장(위치 줄·트랙 필수, 2×1은 높이가 모자라면 걸음 줄을 먼저 뺌). 누르면 `row.url`을 앱에서 엶. ↻는 즉시 새로 고침.
- 유료: `plansOn && plan == 'free'`이면 둘째 위젯부터 "구독하면 위젯을 더 쓸 수 있어요" 카드.
- [ ] JUnit: 07:55·자동 → 출근 슬롯 places; 슬롯 밖 → fallback; 고른 키가 있으면 그것; `isStale("08:05", 08:07:30)` true, `08:06:59` false.
- [ ] 실패 확인 → 구현 → gradle `assembleDebug testDebugUnitTest` 통과 → 에뮬레이터(시스템 이미지 설치됨)에 두 위젯을 놓고 모양·↻·흐려짐 확인, 화면 캡처를 `docs/superpowers/specs/2026-11-24-android-widget-lockscreen/`에 → 커밋.

### Task 6: 잠금화면 내용 계산 + 보낸 상태 (서버)

**Files:** Create `lib/live.ts`, `db/040-live-state.sql`; Test `tests/live.test.ts`

**Interfaces — Produces:**
```ts
export type LiveWait = { mode: 'bus' | 'subway'; label: string; place: string; arriveAt: number; leaveAt: number | null;
  stopsAway: number | null; nowName: string | null; ref: { alertId?: number; subwayAlertId?: number; setNo?: number; routeId?: number; plate?: string | null; staOrder?: number } };
export type LivePayload =
  | { type: 'live'; kind: 'wait'; at: number; items: LiveWait[]; ring?: { message: string; again?: { id: number; plate: string | null } } }
  | { type: 'live'; kind: 'ride'; at: number; mode: 'bus' | 'subway'; label: string; dest: string; stopsAway: number | null; total: number | null }
  | { type: 'live'; kind: 'end'; at: number };
export function waitLive(items: LiveWait[], at: number): LivePayload; // 나갈 시각(없으면 도착) 이른 순, 같은 place는 붙여서 한 줄 라벨
export function rideLive(r: { mode; label; dest; boardSeq: number | null; destSeq: number | null; busSeq: number | null }, at: number): LivePayload;
export function liveSig(p: LivePayload): string; // arriveAt은 30초 단위로 내려서, at 제외
```
- DB 040: `create table live_state (user_id bigint primary key references users(id) on delete cascade, sig text not null, sent_at timestamptz not null default now(), ended_on date)`, RLS 켜고 정책 없음(`bus_rides`와 같게).
- [ ] 테스트: 두 줄(나갈 08:12, 08:09) → 08:09가 먼저; 같은 정류장 두 노선 → 한 줄 "11-5 08:12, 11-3 08:15"; 도착이 20초 바뀌면 `liveSig` 같고 40초면 다름; `rideLive`에서 `busSeq` null → `stopsAway: null`; board 3·dest 9·bus 6 → `stopsAway 3, total 6`.
- [ ] 실패 확인 → 구현 → `npm test` 통과 → 커밋(040은 운영 적용 안 함, 배포 전 승인).

### Task 7: 네이티브 잠금화면 알림

**Files:** Create in `kr/co/tayou/app/`: `LiveMessagingService.java`(Capacitor `com.capacitorjs.plugins.pushnotifications.MessagingService`를 이어받아 `data.type == "live"`만 처리, 나머지는 `super`), `LiveState.java`(순수: 받은 `at`이 최신일 때만, 만료 시각), `LiveNotifier.java`(RemoteViews `layout/live_wait.xml`·`live_ride.xml`, `DecoratedCustomViewStyle`, 크로노미터, 채널 `tayou_live`/`tayou_alert`, `setTimeoutAfter`), `LiveActionReceiver.java`(탔어요·오늘은 쉬기·그만 알리기: `CookieManager`로 API 호출, 401/실패면 앱 열기); Modify `AndroidManifest.xml`(플러그인 서비스 `tools:node="remove"`, 새 서비스·리시버); Test `LiveStateTest.java`

**Interfaces — Consumes:** Task 6 `LivePayload` JSON(데이터 필드 `payload`), Task 4 `PATCH restToday`, 기존 `POST/DELETE /api/bus/rides`, `/api/subway/rides`, `PATCH /api/routines/sets/[no] {pause:true}`, Task 5 `WidgetUpdater.refreshAll`.
- `ring`이 있으면 같은 알림 ID로 `tayou_alert` 채널에 다시 올려 한 번 울리고 문구를 `ring.message`로, `again`이면 놓쳤어요 버튼. 처리 중 예외가 나도 `ring`이면 기본 알림(`ring.message`)을 띄움.
- 탔어요는 맨 위 줄의 `ref`로 기존 탔어요 API 본문을 만듦. 위치 줄·트랙은 spec 0장, 탑승은 진행 막대(`stopsAway`/`total`, null이면 글자만).
- [ ] JUnit: 옛 `at` 버림; 같은 `at` 무시; `end` 뒤 같은 날 `wait`는 받음(새 시간대); 만료 = 마지막 `at` + 3분.
- [ ] 실패 확인 → 구현 → gradle 통과 → 에뮬레이터에서 `adb shell`로 가짜 데이터 메시지 대신 디버그 빌드 전용 인텐트로 `LiveNotifier`를 불러 대기·탑승·울림 모양과 잠금화면 표시를 확인(Firebase 등록 전이라 실제 FCM은 Task 9) → 커밋.

### Task 8: Worker가 `live` 보내기

**Files:** Modify `lib/fcm.ts`(`fcmLiveMessage(token, p: LivePayload)`: notification 없이 `data.payload` = JSON, `android.priority 'high'`, `ttl '120s'`), `lib/push.ts`(`pushLive(sql, saJson, subs, p)`: FCM 구독만, 비용 계산 `pushCost`와 같은 방식), `worker/src/index.ts`(대기·울림), `worker/src/bus-ride.ts`, `worker/src/subway.ts`(탑승); Test `tests/fcm.test.ts`(있으면 추가), `tests/live.test.ts`

- 대기: 정류장 결과 단계에서 사용자별로 지금 시간대 알림의 `LiveWait`를 모아 `waitLive` → `live_state.sig`와 다르면 보내고 저장. 보낼 때(기존 `sends`)인 사용자의 FCM 기기는 기존 푸시 대신 `ring`을 담은 `live`, 웹 기기는 기존 푸시 그대로. 시간대 끝·오늘 보냄·쉬기 → `end` 한 번(`ended_on` = 오늘).
- `nowName`: 그 회차에 이미 있는 정보(서울 노선 사본·위치의 정류장 이름)만, 없으면 null. 정류장 목록을 따로 부르지 않음.
- 탑승: `rideLive`, 하차 알림을 보낼 때는 `end` 대신 그 하차 푸시(FCM 기기는 `ring` 단 `live` 탑승).
- 예산: 기존 `used`/`BUDGET`에 포함, 넘치면 이번 회차 `live`는 건너뜀(울림은 기존 푸시와 같은 우선순위).
- `PLANS_ON`과 상관없이 모두에게(잠금화면은 무료 포함).
- [ ] 테스트: `fcmLiveMessage`에 `notification` 키 없음, `data.payload`가 JSON 문자열, ttl `'120s'`. Worker 타입 검사(`npx tsc --noEmit --allowImportingTsExtensions --module esnext --target es2022 --moduleResolution bundler --skipLibCheck --strict worker/src/index.ts`, subway.ts groupBy 기존 오류만)와 `npx wrangler deploy --dry-run` 통과 → 커밋.

### Task 9: 실제 기기 확인과 문서

**Files:** Modify `docs/PROJECT_SUMMARY.md`(8-5를 이 기능으로, 3장 새 항목, 12-1/12-2 문서 표, 11장 남은 일, 13장 커밋), `docs/superpowers/plans/2026-11-18-android-widget.md` 맨 위에 "이 계획으로 대체됨"

- 사용자 할 일(막히면 멈추고 알림): Firebase 프로젝트 `tayou-60798`에 안드로이드 앱 등록 → `google-services.json`, 캐릭터 PNG(대기·달리기).
- [ ] 등록 뒤 실제 폰: 알림 시간대에 잠금화면 대기 → 울림 → 탔어요 → 탑승 진행 → 하차, 앱이 꺼진 상태에서도. 위젯 자동·고정, 다크 모드, 배터리.
- [ ] `npm test`, `tsc`, gradle 통과 → 문서 커밋. 배포(push, `wrangler deploy`, DB 040)는 승인 뒤.
