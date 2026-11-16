# 안드로이드 앱 (Capacitor) + FCM 알림 소리 계획

> 2026-11-16 갱신: 마이그레이션 번호 014 → 017, 푸시 호출처에 `worker/src/notice.ts` 추가, 토큰 발급을 `lib/google-auth.ts`로 공유.
> 구독·알림 개수·AdMob은 다음 계획에서: `docs/superpowers/plans/2026-11-16-subscription-limits-ads-plan.md` (이 계획 1~3단계가 끝난 뒤).

**목표:** tayou를 Play 스토어 안드로이드 앱으로 내고, 버스·지하철 알림이 **tayou만의 소리**로 울리게 한다. 화면은 지금 웹(tayou.co.kr)을 그대로 쓰고, 웹을 배포하면 앱 화면도 바로 바뀐다. 웹 브라우저·아이폰 사용자는 지금처럼 웹 푸시를 받는다.

**구조:**
```
Play 스토어 앱 (Capacitor 8, 패키지 kr.co.tayou.app)
 ├ WebView → https://tayou.co.kr (server.url)   ← 화면은 전부 웹, 배포하면 바로 반영
 ├ 네이티브: 푸시(FCM) · 알림 채널(소리) · 구글 로그인
 └ 인터넷 끊김 → 앱 안의 offline.html (server.errorPath)

Worker 크론 → push_subscriptions
 ├ kind='web' → 지금 웹 푸시 (VAPID)       브라우저·아이폰
 └ kind='fcm' → FCM HTTP v1                안드로이드 앱 → 채널 'tayou_alert'의 소리로 울림
```

## 0. 결정해 둔 것과 이유
- **Capacitor + `server.url`:** Next.js가 서버(API·세션 쿠키)를 쓰기 때문에 화면 파일을 앱에 넣을 수 없다. 사이트를 그대로 띄운다.
  - ⚠️ Capacitor 문서는 `server.url`을 "운영용으로 만든 기능이 아니다(라이브 리로드용)"라고 적어 둔다. 실제로는 많이들 쓰지만 보장은 없다 → **1단계 스파이크에서 플러그인이 동작하는지 먼저 확인**하고, 안 되면 여기서 멈춘다.
- **푸시는 FCM:** WebView는 웹 푸시(서비스 워커 Push API)를 지원하지 않는다. Firebase 프로젝트(`tayou-60798`)가 이미 로그인에 쓰이고 있어서 같은 프로젝트에 안드로이드 앱만 추가한다.
- **소리는 알림 채널에 묶인다:** 안드로이드 8+에서는 메시지가 아니라 채널이 소리를 정한다. 채널은 한 번 만들면 앱이 소리를 못 바꾼다 → 소리를 바꿀 땐 채널 ID를 새로 만든다(`tayou_alert` → `tayou_alert_2`) + 앱 업데이트.
- **로그인은 네이티브:** 구글은 WebView 안 구글 로그인을 막는다(`disallowed_useragent`). 앱에서는 `@capacitor-firebase/authentication`의 네이티브 구글 로그인 → Firebase ID 토큰 → **지금 있는 `POST /api/auth/firebase`** 그대로. 서버는 손댈 게 없다.
- **표 하나로:** FCM 토큰도 `push_subscriptions`에 넣는다(`kind` 열 추가). "푸시 받을 기기가 있는 사용자" 조건, 기기 5대 제한, 죽은 구독 지우기가 그대로 다 동작한다.

## 1. 사용자가 할 일 (코드 전에)
1. **Android Studio + JDK 21** 설치 (이 PC, Windows).
2. **Play 개발자 계정:** 조직 계정(D-U-N-S, 테스터 면제) 또는 개인 계정(테스터 12명 × 14일). 상호·D-U-N-S 이름·계정 이름 일치.
3. **Firebase 콘솔** (`tayou-60798`):
   - Android 앱 추가, 패키지 `kr.co.tayou.app` → `google-services.json` 받기 (저장소에 안 올림, `.gitignore`).
   - 서비스 계정 키(JSON) 만들기 → Worker 비밀값 `FCM_SERVICE_ACCOUNT` (제가 `.env`에서 echo 없이 `wrangler secret put`으로 넣음, 승인 후).
   - SHA-1/SHA-256 지문 등록: 디버그 키, 업로드 키, Play 앱 서명 키 (Play Console에서 확인) 3개. 빠지면 그 빌드에서 구글 로그인이 안 된다.
4. **알림 소리 파일:** 2~3초, `.wav` 또는 `.ogg`, 직접 만들었거나 상업 이용이 허락된 것. 노래는 저작권 확인 필수.
5. **업로드 키스토어**를 만들고 안전한 곳에 백업 (잃어버리면 Play 지원 요청을 거쳐야 함).

## 2. 할 일

### 1단계: 스파이크 — 이게 되는지부터 (반나절, 버리는 코드 가능)
- `mobile/` 폴더에 Capacitor 프로젝트(`package.json`, `capacitor.config.ts`, `www/index.html`, `android/`). 루트 Next 빌드와 분리해서 Vercel에 영향 없음.
- `capacitor.config.ts`: `appId: 'kr.co.tayou.app'`, `appName: '타유'`, `server: { url: 'https://tayou.co.kr', errorPath: 'offline.html' }`.
- 실제 안드로이드 폰에 설치하고 확인:
  - [ ] 원격 페이지에서 `window.Capacitor?.isNativePlatform()`가 true (= 플러그인 사용 가능). **false면 여기서 중단하고 TWA로 다시 계획.**
  - [ ] 위치 권한 요청 → 내 주변 정류장 뜸
  - [ ] 카카오 지도 뜸 (도메인 tayou.co.kr이라 키 그대로)
  - [ ] 앱을 껐다 켜도 로그인 세션 쿠키 유지
  - [ ] 뒤로 가기: 이전 화면 → 홈에서 앱 종료
  - [ ] 비행기 모드 → offline.html

### 2단계: 웹에서 네이티브 감지 (`lib/native.ts`)
- `isNativeApp(): boolean` = `window.Capacitor?.isNativePlatform?.() === true`. 브라우저에선 false라 지금 동작 그대로.
- 루트 `package.json`에 `@capacitor/core`, `@capacitor/push-notifications`, `@capacitor-firebase/authentication` 추가(웹 쪽 호출용 JS). **`mobile/package.json`과 버전을 같게** 맞춘다. 네이티브 플러그인 코드는 `import()`로 네이티브일 때만 불러온다.

### 3단계: 앱 로그인 (`lib/firebase-client.ts`)
- `startGoogleLogin()`: 네이티브면 `FirebaseAuthentication.signInWithGoogle()` → `getIdToken()` → `/api/auth/firebase`에 POST → 원래 가려던 곳(`safeNext`)으로 이동. 웹이면 지금 리다이렉트 그대로.
- 로그아웃: 네이티브면 `FirebaseAuthentication.signOut()`도.

### 4단계: DB `db/017-push-fcm.sql` (014~016은 이미 씀)
```sql
alter table push_subscriptions add column if not exists kind text not null default 'web' check (kind in ('web','fcm'));
alter table push_subscriptions alter column p256dh drop not null, alter column auth drop not null;
```
- FCM은 `endpoint` = FCM 토큰, `p256dh`/`auth` = null. 기존 행은 전부 `web`.

### 5단계: FCM 발송 (`lib/fcm.ts`, 테스트 먼저 `tests/fcm.test.ts`)
- `fcmMessage(token, payload): object` (순수 함수, 테스트 대상):
  ```
  { message: { token,
      notification: { title, body },
      data: { url, again: JSON 문자열 또는 '' },
      android: { priority: 'high', ttl: '600s',
        notification: { channel_id: 'tayou_alert', sound: 'tayou_chime', tag: 'bus-alert', icon: 'ic_stat_tayou' } } } }
  ```
  테스트: 제목·본문·url이 들어감; `again` 있으면 data에 JSON; 채널 ID `tayou_alert`; ttl `600s` (웹 푸시의 TTL 10분과 같게).
- `googleAccessToken(saJson, scope): Promise<string>` (`lib/google-auth.ts`, 구독 검증 계획에서도 씀): 서비스 계정으로 RS256 JWT(`jose`의 `importPKCS8`) → `https://oauth2.googleapis.com/token`. scope별로 모듈 변수에 50분 캐시(같은 인스턴스가 재사용되면 호출 0회). FCM은 scope `https://www.googleapis.com/auth/firebase.messaging`.
- `sendFcm(saJson, token, payload): Promise<'ok'|'gone'|'fail'>`: `POST https://fcm.googleapis.com/v1/projects/tayou-60798/messages:send`. 404 또는 오류 상태 `UNREGISTERED` → `'gone'`, 400 `INVALID_ARGUMENT`이면서 토큰 문제 → `'gone'`, 그 외 실패 → `'fail'` (로그에 상태만, 토큰은 안 찍음).
- `lib/push.ts`:
  - `PushSub`에 `kind: 'web' | 'fcm'`, `p256dh`/`auth`는 `string | null`.
  - `pushAll(sql, keys, subs, payload)`로 바꾼다. `keys = { vapid: string; contact: string; fcm?: string }`. `kind`에 따라 `sendPush` / `sendFcm`. `fcm`이 없으면 FCM 구독은 건너뛴다(`'fail'`).
  - 호출하는 곳 3군데 고침: `worker/src/index.ts`(버스), `worker/src/subway.ts`(막차·도착), `worker/src/notice.ts`(지연·무정차).
- Worker:
  - `Env`에 `FCM_SERVICE_ACCOUNT?: string`.
  - 구독 조회 SQL에 `kind` 추가.
  - 예산: 비용 = 기기 수 + 1(죽은 구독 삭제) + (FCM 기기가 있으면 토큰 발급 1). 넘치면 지금처럼 다음 분에 보낸다.

### 6단계: 구독 저장 API (`app/api/push/subscribe/route.ts`)
- POST 본문이 `{ fcmToken }`이면 `kind='fcm'`로 저장 (토큰 검사: 문자열, 길이 20~4096, `[A-Za-z0-9_:-]`만). 기존 웹 구독 본문은 그대로.
- 기기 5대 제한, upsert, DELETE `{ endpoint }`는 그대로 쓴다(FCM은 endpoint = 토큰).

### 7단계: 앱에서 알림 켜기 (`components/PushButton.tsx`, `lib/native-push.ts`)
- `enableNativePush(): Promise<boolean>`:
  1. `createChannel({ id: 'tayou_alert', name: '버스·지하철 알림', importance: 5, sound: 'tayou_chime.wav', vibration: true, visibility: 1 })`
  2. `checkPermissions` → `prompt`면 `requestPermissions` (안드로이드 13+), 거절이면 false
  3. `register()` → `registration` 이벤트의 토큰을 `/api/push/subscribe`에 `{ fcmToken }`로 저장
- `PushButton`: `isNativeApp()`이면 위 흐름을 쓰고, 상태는 `checkPermissions()` 결과로 표시한다. iOS 홈 화면 안내 같은 웹 전용 문구는 숨긴다. 끄기는 DELETE + `unregister()`.
- 앱을 열 때마다 토큰을 다시 저장한다(토큰이 바뀔 수 있음). 지금 웹 구독을 다시 저장하는 것과 같다.
- **알림을 눌렀을 때** (`components/NativeBridge.tsx`, `app/layout.tsx`에 한 번 넣음): `pushNotificationActionPerformed` → `location.assign(data.url)`. 앱이 꺼져 있다가 알림으로 켜질 때도 오는지 1단계 기기에서 확인한다.
- **"놓쳤어요, 다음 차도 알려줘":** 시스템이 띄우는 FCM 알림에는 버튼을 못 단다(버튼을 달려면 네이티브 `FirebaseMessagingService`를 직접 짜야 함 → 이번엔 안 함). 대신 `again`이 있으면 알림을 눌러 열린 버스 화면(`/bus?...`)에 같은 버튼을 띄우고, 지금 있는 `POST /api/alerts/{id}/again`을 부른다. URL에 `again=ID`(`p`는 이미 있음)를 붙이는 건 `busUrl`에서 FCM용으로만.

### 8단계: 앱 마무리 (`mobile/`)
- 소리 파일 → `android/app/src/main/res/raw/tayou_chime.wav` (파일 이름은 소문자·밑줄만).
- 알림 아이콘(흰색 단색) `ic_stat_tayou` + `AndroidManifest.xml`의 `default_notification_icon`, `default_notification_channel_id = tayou_alert`.
- 앱 아이콘·스플래시: `public/icon-512.png`로 `@capacitor/assets` 생성.
- `www/offline.html`: "인터넷에 연결되면 다시 열어 주세요" + 다시 시도 버튼 (플러그인 없이 순수 HTML).
- 권한: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`(앱을 쓸 때만, 백그라운드 위치 없음), `POST_NOTIFICATIONS`, `INTERNET`.

### 9단계: 개인정보처리방침 페이지 (`app/privacy/page.tsx`)
- Play는 개인정보처리방침 URL이 필수인데 지금 없다. 수집하는 것: 구글 계정 이름·이메일, 알림 설정(정류장·노선·시간), 푸시 토큰, 위치(기기에서만 쓰고 서버에 저장 안 함 — 코드로 확인 후 적음). 삭제 요청 방법.
- 내 정보 아래쪽에 링크. Play Console의 "데이터 보안" 양식도 같은 내용으로 작성.

### 10단계: 확인
- 단위 테스트: `fcmMessage`, 구독 API 토큰 검사, `pushAll`의 kind 분기(가짜 sender 주입 없이 `fcmMessage`·검사 함수만 테스트).
- 실제 기기: 내 계정으로 버스 알림 1개 → **tayou 소리로 울림**, 화면 꺼진 상태·방해 금지 아님에서 확인; 알림 탭 → 버스 화면; "놓쳤어요" 버튼 → 다음 차 알림 생성; 앱 삭제 후 다음 발송에서 FCM 구독이 지워짐.
- 같은 사람이 웹(PC 크롬)과 앱 둘 다 쓰면 둘 다 받는다 (지금도 기기마다 받는 구조).

### 11단계: 배포 (각각 사용자 확인 후)
1. db/017 적용 (운영 DB)
2. `wrangler secret put FCM_SERVICE_ACCOUNT` → Worker 배포 (FCM 구독이 아직 없으니 기존 알림엔 영향 없음)
3. main 푸시 (웹: 네이티브 분기, 개인정보처리방침)
4. AAB 빌드 → Play Console 비공개 테스트 → (개인 계정이면 12명 × 14일) → 프로덕션 신청

## 3. 안 하는 것
- 아이폰 앱 (App Store, APNs) — 웹 푸시 그대로.
- 알림 버튼을 네이티브로 직접 그리기(`FirebaseMessagingService`) — "놓쳤어요"는 화면 버튼으로 대신.
- 백그라운드 위치, 위젯 — 필요해지면 따로. (유료 노래 알림 고르기는 구독 계획 Task 7)
- 앱 전용 화면 — 화면은 전부 웹.

## 4. 위험
- **`server.url`은 Capacitor가 운영용으로 보장하지 않는다.** 1단계에서 플러그인이 안 되면 중단. 되더라도 Capacitor 메이저 업데이트 때마다 기기에서 다시 확인한다.
- **Play 심사 "최소 기능"·"웹사이트 감싸기"**: 우리 사이트라 웹뷰 규정은 괜찮고, 네이티브 푸시·소리·오프라인 화면이 앱만의 기능이다. 그래도 반려되면 사유를 보고 보완.
- **구글 로그인 지문 누락**이 가장 흔한 실패 → 3개 지문(디버그·업로드·Play 서명) 체크리스트.
- **채널 소리는 사용자가 설정에서 바꿀 수 있다.** 그건 사용자 선택이라 그대로 둔다.
- **웹 JS와 네이티브 플러그인 버전이 어긋나면** 호출이 실패한다 → 두 `package.json` 버전을 같이 올린다.
- FCM 토큰 발급(OAuth)이 Worker 하위 요청 1개를 더 쓴다 → 예산 계산에 넣음.

**크기:** 코드 2~3일 + 사용자 준비(계정·D-U-N-S·Firebase·소리 파일)와 Play 심사 기간. 새 의존성: Capacitor 코어·푸시·Firebase 인증 플러그인(웹 쪽 3개, `mobile/`에 같은 것 + CLI). 서버 쪽은 `jose`만 씀(이미 있음).
