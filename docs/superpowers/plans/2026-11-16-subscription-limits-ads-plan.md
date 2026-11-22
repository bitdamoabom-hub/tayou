# 월 구독 + 알림 개수 제한 + 노래 알림 + AdMob 광고 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 무료는 정기 도착 알림을 버스 1개, 지하철 1개만 쓸 수 있게 한다. 안드로이드 앱에서 월 구독한 사용자는 알림을 더 쓰고, "놓쳤어요"를 쓰고, 알림이 노래로 울리게 고를 수 있으며, 광고가 없다. 무료 사용자는 앱에서 AdMob 배너를 본다.

**Architecture:**
- 알림 개수는 서버가 정한다. `lib/plan.ts`의 순수 함수가 "이 플랜에서 이 종류 알림을 하나 더 켤 수 있나"를 판정하고, 알림 POST와 PATCH(다시 켜기) 네 곳에서 부른다.
- 구독은 Google Play Billing으로 산다.
  - 앱이 받은 `purchaseToken`을 서버가 Play Developer API로 확인하고 `subscriptions` 표에 만료 시각을 저장한다.
  - 갱신, 해지, 환불은 Play 실시간 개발자 알림(RTDN, Pub/Sub push)으로 받는다.
  - 구독이 끝나면 DB 함수 `trim_to_free`가 무료 범위를 넘는 알림을 끈다.
- 노래 알림은 노래마다 안드로이드 알림 채널을 하나씩 만든다. Worker가 유료 사용자가 고른 노래의 채널로 FCM을 보낸다.
- 광고는 앱에서만, 무료 사용자에게만 하단 배너를 띄운다.

**Tech Stack:** Next.js 16 API 라우트, Supabase Postgres(postgres.js), Capacitor 8, `jose`(이미 있음), `@capacitor-community/admob`, 결제 플러그인 `cordova-plugin-purchase`(v13, Capacitor 호환)

**Spec:** 별도 설계서 없음. 결정은 아래 Global Constraints와 `docs/PROJECT_SUMMARY.md` 부록 A "유료 플랜 방향"에 있다.
**선행:** `docs/superpowers/plans/2026-11-15-android-app-fcm-sound-plan.md`의 1~3단계(앱 스파이크, `lib/native.ts` `isNativeApp()`, 앱 로그인)와 `lib/google-auth.ts` `googleAccessToken()`

## Global Constraints

- 알림은 **로그인한 사용자만** 쓴다(지금 그대로). 비로그인 사용자는 도착 정보 보기만 한다.
- 무료: 정기 도착 알림 **버스 1개 + 지하철 1개**(켜진 것 기준). 한 번만 알림 0개, 막차 알림 0개(버스·지하철 모두).
- 유료(월 구독): 정기 도착 알림 버스·지하철 **각 6개**(`PAID_REGULAR = 6`, 2~6 중 확정 전 임시값, 상수 하나만 바꾸면 됨), 한 번만 알림 **6개**, 막차 알림 버스 **1개**, 지하철 **1개**.
- "놓쳤어요, 다음 차도 알려줘"(`/api/alerts/[id]/again`)는 **유료 전용**이다. 이걸로 생기는 알림은 한 번만 알림으로 세서 6개 안에 든다. 무료 사용자의 푸시에는 "놓쳤어요" 버튼을 붙이지 않는다.
- 노래 알림은 **유료 전용, 안드로이드 앱에서만** 된다(웹 푸시와 아이폰은 소리를 못 바꿈). 무료이거나 노래를 안 골랐으면 기본 효과음 `tayou_alert` 채널로 보낸다. 지연·무정차 알림은 항상 기본 효과음이다.
- 노래 파일은 직접 만들었거나 상업 이용이 허락된 것만 쓴다. 앱에 넣고, 노래를 더하려면 앱을 업데이트한다.
- 개수는 **켜진(active) 알림**만 센다. 꺼 둔 알림은 남아 있어도 된다. 다시 켤 때 같은 판정을 받는다.
- 기존 사용자(지금은 운영자 1명)도 배포 때 `trim_to_free`로 무료 범위에 맞춘다(삭제가 아니라 끄기, 한 번만 알림은 삭제).
- 구독 상품 ID `tayou_plus_monthly`, 앱 패키지 `kr.co.tayou.app`. 가격은 Play Console에서 정한다(코드에 없음).
- 구독은 안드로이드 앱에서만 산다. 산 구독은 같은 계정이면 웹·아이폰에서도 적용된다. 웹에서는 "안드로이드 앱에서 구독할 수 있어요"만 보여 준다.
- 광고: 앱(안드로이드)에서만, 무료 사용자에게만, 하단 배너 한 개. 전면 광고 없음. 웹 AdSense 없음.
- 도착 정보 갱신 주기와 캐시는 건드리지 않는다(정확도 우선).
- 새 의존성은 `@capacitor-community/admob`, `cordova-plugin-purchase` 두 개뿐이다(노래 알림은 앱 계획의 푸시 플러그인으로 된다). 루트와 `mobile/` 버전을 맞춘다.
- push, Worker 배포, 운영 DB 변경, Play Console 제출은 각각 사용자 승인 뒤에 한다.
- 광고나 구독이 운영에 나가기 전에 **Vercel을 Pro로 바꾼다**(Hobby는 상업 이용 금지). 이건 사용자가 한다.

## Review Focus

1. 무료 사용자가 꺼 둔 알림을 PATCH로 다시 켜서 제한을 넘는 경우 → 400과 구독 안내. Task 2에서 테스트한다.
2. 같은 `purchaseToken`을 다른 계정이 등록하는 경우 → 409, 원래 계정의 구독은 그대로. Task 4에서 테스트한다.
3. 구독을 갱신하거나 다시 구독해서 새 토큰이 오는 경우(`linkedPurchaseToken`) → 이전 행을 지우고 플랜은 계속 유료. Task 3과 Task 4에서 테스트한다.
4. 환불이나 만료 RTDN이 온 뒤에도 추가 알림이 계속 울리는 경우 → `trim_to_free`로 꺼져야 한다. 다른 유효한 구독이 남아 있으면 끄지 않는다. Task 4에서 수동으로 확인한다.
5. 구독자에게 광고가 보이거나 `/api/me`가 실패했을 때 광고가 뜨는 경우 → 플랜을 모르면 광고를 띄우지 않는다. Task 6에서 테스트한다.
6. 구독이 끝난 사용자에게 노래가 계속 울리는 경우 → Worker가 매번 플랜을 보고 정하므로 기본 효과음으로 돌아가야 한다. 목록에 없는 노래 값이 DB에 남아 있어도 마찬가지다. Task 7에서 테스트한다.

---

## 사용자가 할 일 (코드 전에, 앱 계획의 준비물에 더해)

1. **Play Console 결제 프로필**과 정기 결제 상품 `tayou_plus_monthly`(월 기본 요금제, 가격)를 만든다.
2. **Google Cloud**:
   - 서비스 계정에 Play Console "재무 데이터 보기, 주문 및 구독 관리" 권한을 준다(FCM과 같은 계정이어도 됨). Vercel 환경 변수 `PLAY_SERVICE_ACCOUNT`에 넣는다(승인 뒤 제가 넣음).
   - Pub/Sub 주제 `tayou-play-rtdn`과 push 구독을 만든다. 엔드포인트는 `https://tayou.co.kr/api/billing/rtdn?secret=<RTDN_SECRET>`이고, `RTDN_SECRET`도 Vercel 환경 변수에 넣는다.
   - Play Console 수익 창출 설정에서 이 주제를 연결한다.
3. **노래 파일**: 유료 노래 알림용 노래 1곡 이상을 준비한다. `.ogg` 권장, 30초 이내, 상업 이용 허락 확인. 곡마다 화면에 보일 이름도 정한다.
4. **AdMob**: 계정과 앱(안드로이드, `kr.co.tayou.app`)을 등록하고, 배너 광고 단위를 만든다. 앱 ID와 광고 단위 ID를 알려 주면 코드 상수에 넣는다(비밀값 아님).
5. **Vercel Pro** 전환(광고·구독 출시 전).
6. Play Console **"광고 포함" 선언**과 데이터 보안 양식에 광고 ID와 구매 기록을 추가한다.

---

### Task 0: `subway-unlimited` 브랜치 가져오기

지하철 실시간 키 한도가 풀린 것(하루 한도 상향, Worker 역 개수 제한 제거)을 먼저 반영한다. 이 커밋은 지하철 도착 알림 1개 제한도 지우는데, 그 부분은 Task 2가 플랜 기준으로 다시 쓴다.

- [ ] **Step 1:** `git cherry-pick 28dbb66` (충돌이 나면 `lib/db.ts` 한도와 `worker/src/subway.ts`의 `MAX_STATIONS` 제거만 남긴다)
- [ ] **Step 2:** `npm test` → 전부 통과
- [ ] **Step 3:** 커밋이 이미 cherry-pick으로 생겼으니 확인만 한다(`git log -1`).

### Task 1: 플랜별 알림 개수 판정 (`lib/plan.ts`)

**Files:**
- Create: `lib/plan.ts`
- Test: `tests/plan.test.ts`

**Interfaces:**
- Produces:
  - `type Plan = 'free' | 'paid'`
  - `type AlertClass = 'regular' | 'once' | 'last'`
  - `const LIMITS: Record<Plan, Record<AlertClass, number>>` = `free { regular: 1, once: 0, last: 0 }`, `paid { regular: PAID_REGULAR, once: 6, last: 1 }`, `PAID_REGULAR = 6` (모두 버스·지하철 각각)
  - `alertLimitError(plan: Plan, cls: AlertClass, mode: 'bus' | 'subway', activeCount: number): string | null`: 하나 더 켤 수 없으면 사용자에게 보여 줄 문구, 켤 수 있으면 null
  - `busAlertClass(row: { kind: string; once_on: string | null }): AlertClass`: `kind='last'`이면 last, `once_on`이 있으면 once, 아니면 regular
  - `subwayAlertClass(kind: 'arrival' | 'last'): AlertClass`

- [ ] **Step 1: 실패하는 테스트 작성** (`tests/plan.test.ts`, 기존 테스트처럼 `node:test` + `node:assert/strict`)

```ts
test('free: one regular bus alert, none of the others', () => {
  assert.equal(alertLimitError('free', 'regular', 'bus', 0), null);
  assert.match(alertLimitError('free', 'regular', 'bus', 1)!, /무료는 버스 정기 알림 1개까지/);
  assert.match(alertLimitError('free', 'once', 'bus', 0)!, /구독/);
  assert.match(alertLimitError('free', 'last', 'subway', 0)!, /구독/);
});
test('paid: regular up to PAID_REGULAR, once 6, last 1', () => {
  assert.equal(alertLimitError('paid', 'regular', 'subway', PAID_REGULAR - 1), null);
  assert.match(alertLimitError('paid', 'regular', 'subway', PAID_REGULAR)!, new RegExp(`${PAID_REGULAR}개까지`));
  assert.equal(alertLimitError('paid', 'once', 'bus', 5), null);
  assert.ok(alertLimitError('paid', 'once', 'bus', 6));
  assert.equal(alertLimitError('paid', 'last', 'bus', 0), null);
  assert.match(alertLimitError('paid', 'last', 'subway', 1)!, /막차 알림은 1개까지/);
});
test('busAlertClass', () => {
  assert.equal(busAlertClass({ kind: 'last', once_on: null }), 'last');
  assert.equal(busAlertClass({ kind: 'arrival', once_on: '2026-11-16' }), 'once');
  assert.equal(busAlertClass({ kind: 'arrival', once_on: null }), 'regular');
});
```

- [ ] **Step 2:** `node --test tests/plan.test.ts` → FAIL (모듈 없음)
- [ ] **Step 3: `lib/plan.ts` 구현.** 문구:
  - 무료 정기: `무료는 {버스|지하철} 정기 알림 1개까지예요. 구독하면 ${PAID_REGULAR}개까지 쓸 수 있어요.`
  - 무료 한 번만·막차: `{한 번만|막차} 알림은 구독하면 쓸 수 있어요.`
  - 유료 상한: `{종류} 알림은 N개까지 켤 수 있어요.` (막차는 "막차 알림은 1개까지 켤 수 있어요.")
- [ ] **Step 4:** `node --test tests/plan.test.ts` → PASS
- [ ] **Step 5:** 커밋 `plan: per-plan alert limits (free 1 regular bus + 1 subway; paid more + once + last)`

### Task 2: 구독 표, 플랜 조회, 알림 API에 제한 적용

**Files:**
- Create: `db/018-subscriptions.sql`, `lib/subscription.ts`
- Modify:
  - `app/api/alerts/route.ts`: `MAX_ALERTS_PER_USER` 삭제
  - `app/api/alerts/[id]/route.ts`
  - `app/api/alerts/[id]/again/route.ts`: 유료 전용, 한 번만 알림으로 셈
  - `worker/src/index.ts`: 무료 사용자 푸시에는 "놓쳤어요" 버튼을 붙이지 않음
  - `app/api/subway/alerts/route.ts`
  - `app/api/subway/alerts/[id]/route.ts`
  - `lib/subway-alert-input.ts`: `subwayAlertLimit`, `MAX_SUBWAY_*` 삭제
  - `tests/subway-alert-input.test.ts`: 지운 함수의 테스트 삭제
  - `app/api/me/route.ts`: `plan`, `planUntil` 추가

**Interfaces:**
- Consumes: Task 1 `alertLimitError`, `busAlertClass`, `subwayAlertClass`
- Produces:
  - 표 `subscriptions(purchase_token text primary key, user_id bigint not null references users(id) on delete cascade, product_id text not null, expires_at timestamptz not null, updated_at timestamptz not null default now())`, 인덱스 `(user_id)`, RLS 켬
  - `users.alert_sound text` 열(null = 기본 효과음, Task 7에서 씀)
  - DB 함수 `trim_to_free(uid bigint) returns void`:
    - 한 번만 알림(`once_on is not null`) 삭제
    - `users.alert_sound = null`
    - 버스·지하철 막차 알림 `active=false`
    - 버스 정기 알림과 지하철 도착 알림은 각각 켜진 것 중 `id`가 가장 작은 것 하나만 남기고 `active=false`
  - `planOf(sql: Sql, userId: number): Promise<{ plan: Plan; until: string | null }>`: `expires_at > now()`인 행이 있으면 paid, until은 가장 늦은 `expires_at`
  - `GET /api/me` 응답 `user.plan: 'free' | 'paid'`, `user.planUntil: string | null`

- [ ] **Step 1: `db/018-subscriptions.sql` 작성.** 표, 인덱스, RLS, `create or replace function trim_to_free`, 그리고 마지막 줄에 `select trim_to_free(id) from users;`(기존 사용자를 무료 범위로 맞춤)
- [ ] **Step 2: `lib/subscription.ts`에 `planOf` 구현** (SQL 한 줄)
- [ ] **Step 3: 버스 POST.** `once`는 `busAlertClass`로 분류한다. 켜진 같은 종류 수는 `select count(*) ... where user_id = $uid and active and <종류 조건> and (once_on is null or once_on >= 오늘)`로 센다. `alertLimitError(plan, cls, 'bus', n)`이 문구를 주면 400 `{ error, upgrade: true }`.
  - 한 번만 알림은 같은 버스의 이전 것을 지운 **뒤에** 센다(지금 순서 그대로).
- [ ] **Step 4: 버스 PATCH.** `active: true`일 때만 해당 행을 읽어 `busAlertClass`로 분류하고, 자기 자신을 뺀 켜진 수로 같은 판정을 한다. `active: false`는 판정 없이 통과.
- [ ] **Step 4b: "놓쳤어요" (`/api/alerts/[id]/again`).**
  - 같은 버스의 이전 한 번만 알림을 지운 뒤, 켜진 한 번만 알림 수로 `alertLimitError(plan, 'once', 'bus', n)`을 판정한다. 무료면 0개라 항상 400.
  - 서비스 워커가 400을 받으면 지금처럼 그 버스 화면을 연다(그 화면에서 문구를 보여 줄 필요는 없음).
- [ ] **Step 4c: Worker에서 무료 사용자는 "놓쳤어요" 버튼 빼기.**
  - `worker/src/index.ts`의 알림 조회 SQL(지금 `join users u`)에 `exists(select 1 from subscriptions s where s.user_id = u.id and s.expires_at > now()) as paid`를 더한다. 추가 조회는 0회다.
  - `again`은 `paid`이고 `kind !== 'last'`일 때만 붙인다.
- [ ] **Step 5: 지하철 POST와 PATCH.** 같은 방식으로 `subwayAlertClass`를 쓴다. 막차 중복 검사는 지금 그대로 둔다.
- [ ] **Step 6: `subwayAlertLimit`과 그 테스트 삭제.** `grep -rn "subwayAlertLimit\|MAX_SUBWAY_" app lib components tests`에 아무것도 안 나와야 한다.
- [ ] **Step 7: `/api/me`에 `plan`, `planUntil` 추가** (`planOf`)
- [ ] **Step 8:** `npm test` → 전부 통과, `npx tsc --noEmit` → 오류 없음
- [ ] **Step 9: 로컬 확인 (주의: 로컬 `.env`도 운영 DB를 쓴다).**
  - 018은 아직 운영에 적용하지 않았으니, 이 단계는 **018 적용 승인 뒤에** 한다.
  - 지난 시간대(지금 시각이 아닌) 알림으로만 확인한다: 무료 계정으로 정기 버스 알림 2번째 → 400, 꺼 둔 알림 다시 켜기 → 400.
- [ ] **Step 10:** 커밋 `plan: subscriptions table, trim_to_free, enforce limits on alert create and re-enable`

### Task 3: Play 응답 해석 (`lib/play.ts`, 순수 함수)

**Files:**
- Create: `lib/play.ts`
- Test: `tests/play.test.ts`

**Interfaces:**
- Produces:
  - `parsePlaySubscription(json: unknown): { active: boolean; expiresAt: string | null; linkedToken: string | null; productId: string | null } | null`
    - Play Developer API `purchases.subscriptionsv2.get` 응답에서 꺼낸다.
    - `active` = `subscriptionState`가 `SUBSCRIPTION_STATE_ACTIVE`, `_IN_GRACE_PERIOD`, `_CANCELED` 중 하나이면서(해지했어도 만료 전이면 유효) `expiresAt`이 미래.
    - `expiresAt` = `lineItems`의 `expiryTime` 중 가장 늦은 것.
    - 모양이 틀리면 null.
  - `parseRtdn(body: unknown): { purchaseToken: string; type: number } | null`: Pub/Sub push 본문 `{ message: { data: base64(JSON) } }` → `subscriptionNotification.{purchaseToken, notificationType}`. 테스트 알림이나 일회성 상품 알림은 null.

- [ ] **Step 1: 실패하는 테스트 작성.** 실제 응답 모양의 고정 JSON으로 확인한다:
  - 활성 → `active: true`, `expiresAt` 일치
  - `SUBSCRIPTION_STATE_EXPIRED` → `active: false`
  - `CANCELED`인데 만료가 미래 → `active: true`
  - `linkedPurchaseToken` 있음 → `linkedToken`에 그 값
  - `{}` → null
  - `parseRtdn`: base64 JSON에서 토큰과 타입을 꺼냄, `testNotification`만 있음 → null, data가 깨진 base64 → null
- [ ] **Step 2:** `node --test tests/play.test.ts` → FAIL
- [ ] **Step 3:** 구현. base64는 `Buffer.from(data, 'base64')`, 실패하면 null.
- [ ] **Step 4:** `node --test tests/play.test.ts` → PASS
- [ ] **Step 5:** 커밋 `billing: parse Play subscriptionsv2 and RTDN payloads`

### Task 4: 구독 확인 API와 RTDN 받기

**Files:**
- Create:
  - `app/api/billing/google/route.ts`: POST
  - `app/api/billing/rtdn/route.ts`: POST
  - `lib/play-api.ts`
- Test: `tests/billing-claim.test.ts` (순수 판정 함수만)

**Interfaces:**
- Consumes:
  - `googleAccessToken(saJson, scope)` (앱 계획 `lib/google-auth.ts`), scope `https://www.googleapis.com/auth/androidpublisher`
  - Task 3 `parsePlaySubscription`, `parseRtdn`
  - Task 2 `planOf`, `trim_to_free`
- Produces:
  - `fetchPlaySubscription(token: string): Promise<ReturnType<typeof parsePlaySubscription>>`: `GET https://androidpublisher.googleapis.com/androidpublisher/v3/applications/kr.co.tayou.app/purchases/subscriptionsv2/tokens/{token}`, 404·410이면 null
  - `claimDecision(existingOwner: number | null, userId: number): 'insert' | 'update' | 'conflict'`: 순수, `lib/play.ts`에 둔다
  - `POST /api/billing/google` 본문 `{ purchaseToken: string }` → 200 `{ plan, planUntil }` | 400 | 401 | 402(활성 아님) | 409(다른 계정 토큰)
  - `POST /api/billing/rtdn?secret=` → 항상 200(잘못된 secret만 401). Pub/Sub이 다시 보내지 않게 한다.

- [ ] **Step 1: 실패하는 테스트.** `claimDecision(null, 7)='insert'`, `claimDecision(7, 7)='update'`, `claimDecision(8, 7)='conflict'`
- [ ] **Step 2:** `node --test tests/billing-claim.test.ts` → FAIL
- [ ] **Step 3: `claimDecision` 구현 → PASS 확인**
- [ ] **Step 4: `lib/play-api.ts` `fetchPlaySubscription`.** 환경 변수 `PLAY_SERVICE_ACCOUNT`가 없으면 throw. 로그에 토큰을 찍지 않는다.
- [ ] **Step 5: `/api/billing/google`.**
  - 로그인을 확인한다(401). 토큰은 문자열이고 길이 10~4096, `[A-Za-z0-9._:-]`만 허용한다(400).
  - `fetchPlaySubscription`에서 `active`가 아니면 402.
  - 기존 소유자를 `claimDecision`으로 판정한다. conflict면 409.
  - upsert한다. `linkedToken`이 있고 그 행이 같은 사용자 것이면 지운다.
  - `planOf`를 돌려준다.
- [ ] **Step 6: `/api/billing/rtdn`.**
  - secret은 `RTDN_SECRET`과 길이 고정 비교한다(`crypto.timingSafeEqual`).
  - `parseRtdn`이 null이면 200으로 끝낸다.
  - 토큰 행이 없으면 200으로 끝낸다(아직 앱이 등록 전 → 앱의 POST가 나중에 처리).
  - `fetchPlaySubscription`으로 다시 확인한다. active면 `expires_at`을 갱신하고, `linkedToken` 행은 지운다.
  - active가 아니면 행을 지운다. 그 사용자의 `planOf`가 free면 `select trim_to_free(uid)`.
  - 실패해도 200을 주고 `console.error`에 상태만 남긴다. shortcut 주석: `RTDN을 놓치면 만료가 반영되지 않음, 놓치는 일이 보이면 Worker에서 하루 한 번 만료 행 재확인`.
- [ ] **Step 7:** `npm test` → PASS, `npx tsc --noEmit` → 오류 없음
- [ ] **Step 8:** 커밋 `billing: verify Play subscriptions and handle RTDN (renew, cancel, refund)`

### Task 5: 앱에서 구독하기, 구독 관리, 웹 안내

**Files:**
- Create: `lib/native-billing.ts`
- Modify:
  - `mobile/package.json`(플러그인 추가), 루트 `package.json`(같은 버전)
  - `app/me/page.tsx`: "구독" 칸
  - 알림 만드는 곳(제한 문구를 받으면 구독 안내): `components/AlertForm.tsx`, `components/OnceSheet.tsx`, `components/MyBuses.tsx`, `components/Subway.tsx`, `components/SubwayAlertSheet.tsx`

**Interfaces:**
- Consumes: `isNativeApp()` (앱 계획), `POST /api/billing/google`, `/api/me`의 `plan`·`planUntil`, 알림 API 400 응답의 `upgrade: true`
- Produces:
  - `buySubscription(): Promise<'ok' | 'cancel' | 'fail'>`
    - `cordova-plugin-purchase`로 `tayou_plus_monthly`를 주문한다.
    - 승인된 거래의 `purchaseToken`을 `/api/billing/google`에 보낸다.
    - 200이면 `transaction.finish()`(Play 확인 처리)를 부르고, 실패하면 finish하지 않는다(3일 뒤 자동 환불).
  - `restorePurchases(): Promise<void>`: 앱을 열 때 미완료 거래가 있으면 같은 흐름으로 다시 보낸다(결제는 됐는데 서버 저장이 실패한 경우).
  - `SUBSCRIPTION_MANAGE_URL = 'https://play.google.com/store/account/subscriptions?sku=tayou_plus_monthly&package=kr.co.tayou.app'`

- [ ] **Step 1: 스파이크 확인 (실제 기기, Play 내부 테스트 트랙, 라이선스 테스터 계정).** `cordova-plugin-purchase`가 Capacitor 8 + `server.url`에서 상품 정보를 읽고 테스트 결제가 되는지 본다. 안 되면 여기서 멈추고 대안(RevenueCat `@revenuecat/purchases-capacitor`)을 사용자와 다시 정한다.
- [ ] **Step 2: `lib/native-billing.ts` 구현.** 네이티브일 때만 `import()`한다.
- [ ] **Step 3: 내 정보 "구독" 칸.**
  - 무료 + 앱: "알림 더 쓰기 · 광고 없애기" [구독하기] 버튼
  - 무료 + 웹: "안드로이드 앱에서 구독할 수 있어요"
  - 유료: "구독 중 · {planUntil 날짜}까지" + [구독 관리] 링크(`SUBSCRIPTION_MANAGE_URL`)
- [ ] **Step 4: 알림 만들기 화면.** 400 응답에 `upgrade: true`가 있으면 문구 아래에 [구독 알아보기] 버튼을 띄운다(`/me`의 구독 칸으로 이동). 무료 사용자에게 한 번만·막차 버튼은 숨기지 않고 그대로 두며, 누르면 이 안내가 나온다.
- [ ] **Step 5: `NativeBridge`(앱 계획 7단계)에서 앱을 열 때 `restorePurchases()`**
- [ ] **Step 6: 실제 기기 확인.**
  - 테스트 결제 → `/api/me`의 plan이 paid
  - 정기 알림 2번째를 만들 수 있음
  - Play에서 테스트 구독 해지 후 만료(테스트 구독은 5분 주기) → RTDN → 알림이 무료 범위로 꺼짐
- [ ] **Step 7:** 커밋 `billing: subscribe in the Android app, manage link, upgrade prompt on limit`

### Task 6: AdMob 하단 배너 (무료 사용자, 앱에서만)

**Files:**
- Create: `lib/native-ads.ts`, `public/app-ads.txt`
- Test: `tests/native-ads.test.ts` (판정 함수만)
- Modify:
  - `mobile/package.json`, 루트 `package.json`
  - `mobile/android/app/src/main/AndroidManifest.xml`: `com.google.android.gms.ads.APPLICATION_ID` meta-data
  - `components/NativeBridge.tsx`
  - `components/TabBar.tsx`, `app/globals.css`: `--ad-h`만큼 위로

**Interfaces:**
- Consumes: `isNativeApp()`, `/api/me`의 `plan`
- Produces:
  - `shouldShowAd(native: boolean, plan: 'free' | 'paid' | null): boolean`: `native && plan === 'free'`일 때만 true. 플랜을 모르면(null) false.
  - `showBanner(): Promise<void>`, `hideBanner(): Promise<void>`
    - `@capacitor-community/admob`의 `AdMob.initialize()`를 한 번 부른 뒤 `showBanner({ adId: BANNER_ID, position: BOTTOM_CENTER, adSize: ADAPTIVE_BANNER, isTesting })`를 부른다.
    - `BannerAdPluginEvents.SizeChanged`의 높이를 `document.documentElement.style.setProperty('--ad-h', h + 'px')`로 넘긴다. 숨기면 `0px`.
  - `BANNER_ID`, `ADMOB_APP_ID` 상수(사용자에게 받은 값). 개발 중에는 `isTesting: true`, 릴리스 빌드에서만 false.

- [ ] **Step 1: 실패하는 테스트**

```ts
test('ads only for free users in the app, never when the plan is unknown', () => {
  assert.equal(shouldShowAd(true, 'free'), true);
  assert.equal(shouldShowAd(true, 'paid'), false);
  assert.equal(shouldShowAd(true, null), false);
  assert.equal(shouldShowAd(false, 'free'), false);
});
```

- [ ] **Step 2:** `node --test tests/native-ads.test.ts` → FAIL
- [ ] **Step 3: `shouldShowAd` 구현 → PASS**
- [ ] **Step 4: `showBanner`/`hideBanner` 구현.** 네이티브일 때만 `import()`한다.
- [ ] **Step 5: `NativeBridge`.**
  - `/api/me`를 받은 뒤 `shouldShowAd`가 true면 `showBanner()`, false면 `hideBanner()`.
  - `/login` 화면에서는 숨긴다.
  - 구독을 마치면(`buySubscription()`이 'ok') 바로 `hideBanner()`.
- [ ] **Step 6: 탭바와 화면 아래 여백.** `bottom: var(--ad-h, 0px)` 및 기존 safe-area와 더한다. 웹에서는 `--ad-h`가 없어서 지금 그대로다.
- [ ] **Step 7: `public/app-ads.txt`.** AdMob이 알려 주는 한 줄(`google.com, pub-…, DIRECT, f08c47fec0942fa0`)을 넣는다. `https://tayou.co.kr/app-ads.txt`로 열리는지 확인하고, Play 스토어 등록 정보의 웹사이트를 `https://tayou.co.kr`로 한다.
- [ ] **Step 8: 실제 기기 확인.**
  - 무료 계정 → 하단 테스트 배너가 보이고 탭바가 가려지지 않음
  - 구독 → 배너가 사라짐
  - 비행기 모드 → 배너 자리 없이 offline.html
- [ ] **Step 9:** 커밋 `ads: AdMob bottom banner for free users in the Android app`

### Task 7: 유료 노래 알림 (앱에서만)

**Files:**
- Create: `lib/alert-sounds.ts`
- Test: `tests/alert-sounds.test.ts`
- Modify:
  - `lib/fcm.ts`: `fcmMessage`에 채널 인자 추가
  - `lib/push.ts`: `pushAll`에 채널 전달
  - `worker/src/index.ts`, `worker/src/subway.ts`: 사용자별 채널
  - `lib/native-push.ts`: 노래 채널 만들기
  - `app/api/me/route.ts`: PATCH `alertSound`
  - `app/me/page.tsx`: 알림 소리 고르기
  - `mobile/android/app/src/main/res/raw/`: 노래 파일

**Interfaces:**
- Consumes:
  - 앱 계획 `fcmMessage(token, payload)`, `pushAll(sql, keys, subs, payload)`, `enableNativePush()`
  - Task 2 `users.alert_sound`, `planOf`, Worker 조회의 `paid`
- Produces:
  - `ALERT_SOUNDS: readonly { id: string; name: string }[]`: 노래 목록. `id`는 소문자·숫자·밑줄만 쓰고 raw 파일 이름과 같다. 예: `{ id: 'song_morning', name: '아침 노래' }`
  - `alertChannel(paid: boolean, sound: string | null): string`: `paid`이고 `sound`가 목록에 있으면 `tayou_song_${sound}`, 아니면 `'tayou_alert'`
  - `fcmMessage(token, payload, channel = 'tayou_alert')`: `android.notification.channel_id`와 `sound`를 채널에 맞춘다(`tayou_alert` → `tayou_chime`, 노래 → 그 노래 id)
  - `pushAll(sql, keys, subs, payload, channel?: string)`: 웹 푸시는 channel을 무시한다
  - `PATCH /api/me` 본문 `{ alertSound: string | null }`: 유료가 아니면 403, 목록에 없는 값이면 400

- [ ] **Step 1: 실패하는 테스트**

```ts
test('alertChannel: song only for paid users with a known song', () => {
  const id = ALERT_SOUNDS[0].id;
  assert.equal(alertChannel(true, id), `tayou_song_${id}`);
  assert.equal(alertChannel(false, id), 'tayou_alert');
  assert.equal(alertChannel(true, null), 'tayou_alert');
  assert.equal(alertChannel(true, 'removed_song'), 'tayou_alert');
});
test('song ids are valid Android resource names', () => {
  for (const s of ALERT_SOUNDS) assert.match(s.id, /^[a-z][a-z0-9_]*$/);
});
```

  `tests/fcm.test.ts`(앱 계획)에 하나 더: `fcmMessage(t, p, 'tayou_song_x').message.android.notification.channel_id === 'tayou_song_x'`.
- [ ] **Step 2:** `node --test tests/alert-sounds.test.ts tests/fcm.test.ts` → FAIL
- [ ] **Step 3:** `lib/alert-sounds.ts` 구현, `fcmMessage`·`pushAll`에 채널 인자 추가
- [ ] **Step 4:** `node --test tests/alert-sounds.test.ts tests/fcm.test.ts` → PASS
- [ ] **Step 5: Worker.**
  - 버스(`index.ts`)와 지하철(`subway.ts`) 알림 조회 SQL에 `u.alert_sound`와 `paid`(Task 2 Step 4c와 같은 exists)를 더한다.
  - `pushAll(..., alertChannel(paid, alert_sound))`로 보낸다.
  - `notice.ts`(지연 알림)는 그대로 기본 채널이다.
- [ ] **Step 6: 앱에서 채널 만들기.** `enableNativePush()`에서 `tayou_alert`에 더해 `ALERT_SOUNDS`마다 채널을 만든다:
  - `createChannel({ id: 'tayou_song_' + id, name: '노래 알림 · ' + name, importance: 5, sound: id + '.ogg', vibration: true, visibility: 1 })`
  - 무료여도 만든다. 어느 채널로 보낼지는 서버가 정하고, 채널만 있는 건 해가 없다.
- [ ] **Step 7: 노래 파일.** `mobile/android/app/src/main/res/raw/{id}.ogg`로 넣는다.
- [ ] **Step 8: `PATCH /api/me` `alertSound`.** `planOf`가 paid가 아니면 403, `ALERT_SOUNDS`에 없고 null도 아니면 400.
- [ ] **Step 9: 내 정보 "알림 소리" 칸.**
  - 앱 + 유료: 기본 효과음과 노래 목록 중 하나를 고른다. 고르면 미리 듣기(`new Audio('/sounds/{id}.ogg')`, 같은 파일을 `public/sounds/`에도 둠).
  - 앱 + 무료: "구독하면 알림이 노래로 울려요" + 구독 칸으로 이동
  - 웹: 칸을 숨긴다.
- [ ] **Step 10: 실제 기기 확인.**
  - 유료 + 노래 고름 → 버스 알림이 노래로 울림(화면 꺼짐 상태)
  - 노래가 끝까지 나오는지, 기종에 따라 잘리는지 확인하고 결과를 계획서에 적는다.
  - 구독 해지·만료 → 다음 알림은 기본 효과음
- [ ] **Step 11:** 커밋 `sound: paid users can pick a song for alerts (Android channel per song)`

### Task 8: 개인정보처리방침 보완과 배포

**Files:**
- Modify: `app/privacy/page.tsx` (앱 계획 9단계에서 만든 것)

- [ ] **Step 1: 개인정보처리방침에 추가.**
  - 광고: AdMob이 광고 ID를 쓰는 것
  - 구독: 구매 토큰과 만료 시각을 저장하는 것. 결제 정보는 Google이 처리하고 tayou는 받지 않음.
- [ ] **Step 2: 배포 (각각 사용자 승인 뒤).**
  1. Vercel Pro 전환 확인(사용자)
  2. Vercel 환경 변수 `PLAY_SERVICE_ACCOUNT`, `RTDN_SECRET`
  3. `db/018` 운영 DB 적용. 이때 기존 알림이 무료 범위로 정리된다.
  4. main push(웹: 제한, 구독 API, 내 정보 구독 칸)
  5. AAB 빌드(릴리스 빌드는 `isTesting: false`) → Play 비공개 테스트 → 프로덕션 신청
- [ ] **Step 3: 운영 확인.**
  - Pub/Sub 구독의 전달 성공 지표
  - Vercel 로그에 `/api/billing/rtdn` 200
  - 테스트 구독 한 번 끝까지(구매 → 갱신 → 해지 → 만료)

## 안 하는 것

- 비로그인 사용자 알림(익명 계정): 알림은 로그인 사용자만 쓴다.
- 웹 AdSense, 전면·보상형 광고
- 아이폰 앱 구독(App Store): 아이폰은 웹으로만 쓰고, 안드로이드에서 산 구독이 적용된다.
- 연 구독, 무료 체험, 쿠폰: Play Console 설정만으로 나중에 붙일 수 있다(코드는 상품 ID 하나만 안다).
- 구독 해지 시 알림 고르기 화면: `trim_to_free`가 가장 먼저 만든 것을 남긴다.
- 사용자가 자기 노래 파일 올리기: 채널 소리는 앱에 든 파일만 쓸 수 있어서 앱 업데이트로만 노래를 더한다.
- 알림마다 다른 노래: 사용자당 하나만 고른다.
