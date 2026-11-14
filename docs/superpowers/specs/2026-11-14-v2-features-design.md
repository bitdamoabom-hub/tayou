# tayou v2: 구글 로그인 + 알림 기능 7개

2026-11-14. 사용자가 결정한 것과 내 판단(📝)을 구분해 적음.

## 왜
- 카카오 로그인은 공유 앱(BrainCraft) 제약이 많고, 알림은 이미 웹 푸시가 주력이다. 로그인을 구글로 바꾸고 카톡 알림은 버린다.
- 알림을 "정거장 수"에서 "생활"에 맞춘다: 나갈 시간, 쉬는 날, 좌석, 막차, 놓친 차.

## 결정 (사용자)
- 카카오 로그인과 카톡 "나에게 보내기" 알림을 **모두 제거**. 알림은 웹 푸시만. 기존 카카오 계정과 그 알림·푸시 구독은 삭제.
- 로그인은 **Firebase Authentication (Google)**.
- 막차: 서울은 정확히, 경기도는 실시간 판단.

## 1. 구글 로그인 (Firebase)
- 브라우저: `firebase` SDK의 auth만 쓴다. `signInWithRedirect(GoogleAuthProvider)`.
  - 아이폰 홈화면 앱과 사파리의 제3자 저장소 차단 때문에 `authDomain`을 `tayou-sigma.vercel.app`로 두고, Next `rewrites`로 `/__/auth/*` → `https://<projectId>.firebaseapp.com/__/auth/*` 프록시 (Firebase 공식 권장 방식 3).
- 서버: 로그인 후 받은 ID 토큰을 `POST /api/auth/firebase`로 보낸다. 서버는 `jose`로 Google 공개키(securetoken JWKS)에 검증한다(iss/aud = projectId). 📝 firebase-admin은 쓰지 않음(의존성·서비스 계정 키 불필요).
  - 검증되면 `users`를 firebase uid로 upsert하고 기존 `setSession()` 쿠키를 발급. 이후 앱은 지금과 같다.
- DB(006): 기존 users 전부 삭제(cascade로 alerts·push_subscriptions도). kakao 컬럼 삭제, `firebase_uid text unique not null`, `name text`, `email text` 추가.
- 삭제: `lib/kakao.ts`, `/api/auth/kakao/*`, Worker의 카톡 발송, `/api/me/test-message`의 카톡 부분(푸시만 남김), `Me.kakaoStatus`, 화면의 "카카오로 시작하기" → "Google로 시작하기".
- 사용자가 할 일: Firebase 프로젝트 생성, Authentication에서 Google 사용 설정, 승인된 도메인에 `tayou-sigma.vercel.app` 추가, 웹 앱 설정값(apiKey, projectId 등) 전달, Google Cloud OAuth 클라이언트 리디렉션 URI에 `https://tayou-sigma.vercel.app/__/auth/handler` 추가.

## 2. 알림 기능

alerts에 컬럼 추가(006): `lead_min smallint null`, `min_seats smallint null`, `skip_holidays boolean not null default true`, `kind text not null default 'arrival'` ('arrival' | 'last'), `skip_plate text null`. users에 `paused_until date null`.

| # | 기능 | 동작 |
|---|---|---|
| 1 | 지금 나가세요 | `lead_min`(1–30분)이 있으면 정거장 대신 시간으로 판단. 탈 수 있는 버스(도착 예정 ≥ (lead−1)분) 중 첫 차가 `lead + 2분` 안으로 들어오면 "🚶 지금 나가세요 · 720번 약 8분 후". 폼에 "3정거장 / 5정거장 / 걸어서 N분" 선택. |
| 2 | 공휴일 쉬기 | `lib/holidays.ts`에 2026–2027 공휴일·대체공휴일 하드코딩. 반복 알림 중 `skip_holidays`면 그날 isDue=false. 한 번 알림은 해당 없음. 폼에 체크박스(기본 켬). 📝 shortcut: 2028년 목록은 2027년 말에 추가. |
| 3 | 휴가 모드 | `users.paused_until`. 그날까지 반복 알림 전부 안 보냄(한 번 알림은 보냄). 내 정보·알림 탭에 "○월 ○일까지 쉬기 / 다시 켜기". |
| 4 | 정류장 별명 | localStorage 즐겨찾기에 `alias`. 홈에서 선택한 정류장 제목 옆 "✎ 별명" → 입력. 동그라미·제목에 별명 우선 표시. 📝 서버 저장 안 함. |
| 5 | 놓쳤어요, 다음 차도 | 푸시 payload에 `{alertId, plate}`. 서비스워커가 알림에 액션 버튼 "놓쳤어요, 다음 차도 알려줘"를 단다. 누르면 SW가 `POST /api/alerts/:id/again {plate}` → 같은 정류장·버스·조건으로 1시간짜리 한 번 알림 생성, `skip_plate`=방금 그 차(그 차는 판단에서 제외). 서울도 `plainNo1/2` 파싱 추가. ⚠️ 아이폰 웹 푸시는 알림 버튼을 지원하지 않아 안드로이드·PC 크롬에서만 보임. |
| 6 | 좌석 있을 때만 | `min_seats`(1·5·10석 등)가 있으면 남은 좌석이 그보다 적은 차는 건너뛰고 다음 차로 판단. 좌석 정보가 없는 차(-1/null)는 걸러내지 않음. 폼에서는 그 버스 도착정보에 좌석 수가 있을 때만(경기 광역·좌석버스) 보임. |
| 7 | 막차 알림 | `kind='last'` 알림. 막차가 정류장에 오기 약 20분 전에 한 번 "🌙 720번 막차가 약 N분 후 와요". 서울: 도착정보의 `isLast1/2`가 1인 차의 도착 예정 ≤ 20분 + 2분. 경기: `경기도_버스노선 조회`(신청 필요)로 노선의 기점 막차 출발시각을 하루 1번 캐시(`route_info` 테이블), 지금이 그 이후이고 도착정보에 그 노선 차가 1대만 남았으면 그 차를 막차로 보고 같은 기준. 버스 카드에 "🌙 막차 알림" 버튼, 기본 시간대 21:00–23:59 매일. 📝 자정을 넘는 막차는 v2 범위 밖. |

Worker: due 쿼리에 `paused_until`, 공휴일, `kind`, 새 컬럼 반영. 판단은 `lib/alert-logic.ts`의 순수 함수(`decide`)에 넣고 테스트로 고정.

## 범위 밖
- 즐겨찾기 서버 동기화, 자정 넘는 시간대, 노선 위 버스 위치 지도, 안드로이드 앱.

## 순서 / 배포
1. 기능 1·2·3·4·6 (DB 006 일부 + 로직 + 화면) — 카카오 로그인 상태에서도 동작, 먼저 배포 가능.
2. 기능 5·7 (서비스워커, 노선 API).
3. Firebase 로그인 전환 + 카카오 제거 (사용자 설정값 받은 뒤). 이때 기존 계정 삭제 마이그레이션.
각 단계 끝에 테스트 통과 후 배포 승인 요청.
