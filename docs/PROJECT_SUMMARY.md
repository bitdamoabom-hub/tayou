# tayou 프로젝트 정리 (2026-11-19 기준)

> "내가 바로 타야 하는 버스가 어디까지 왔는지"를 알려 주는 버스 도착 알림 웹앱(PWA).
> 경기·서울 정류장을 고르면, 버스가 N정거장 전에 오거나 지금 나가야 할 때 휴대폰으로 푸시 알림을 보낸다.
> 지하철(수도권)도 있다: 역 도착 정보, 막차 알림, 빠른 하차·환승, 지연·무정차 알림.

- 운영 주소: https://tayou.co.kr (기본 주소, 루트 도메인). 예전 주소 https://tayou-sigma.vercel.app 도 아직 열린다.
- 저장소: GitHub `bitdamoabom-hub/tayou`, 기본 브랜치 `main` (push = 운영 배포)
- 커밋 169개 (2026-11-14 ~ 11-18), 테스트 399개 통과
- 11-16 ~ 11-18에 바뀐 것: 3-14 ~ 3-24, 커밋은 10장

---

## 1. 기술 구성

| 부분 | 쓰는 것 | 비고 |
|---|---|---|
| 웹앱 | Next.js 16 (App Router), React 19, TypeScript | Vercel 프로젝트 `tayou`, GitHub push로 자동 배포 |
| DB | Supabase Postgres (서울 `ap-northeast-2`, 프로젝트 `tayou-seoul`) | 앱은 postgres.js로 transaction pooler(6543)에 `tayou_app` 역할로 접속. 이 역할이 모든 테이블의 소유자라 RLS를 거치지 않음. 모든 테이블 RLS 켜짐(정책 없음 = 서버만 접근) |
| 알림 스케줄러 | Cloudflare Worker `tayou-bus-alert-cron` | 매분 cron 두 개: 버스(`* * * * *`), 지하철(`*/1 * * * *`). DB는 Hyperdrive `tayou-supabase`로 접속. Workers Paid(2026-11-16~)라 한 번 실행에 외부 요청 1,000개까지 |
| 로그인 | Firebase Google 로그인 | `/__/auth`를 next.config.ts에서 프록시. 서버는 자체 세션 쿠키(jose) |
| 알림 전송 | 웹 푸시 (VAPID, RFC 8291 직접 구현 `lib/push.ts`) | 카카오톡 전송은 v2에서 제거 |
| 지도 | Kakao Map JS SDK | 카카오 앱 "BrainCraft" 공용 (다른 서비스와 같이 씀) |
| 버스 데이터 | 공공데이터포털(data.go.kr) 경기 GBIS, 서울 ws.bus.go.kr | 운영계정 승인 완료 |
| 지하철 데이터 | 서울 열린데이터 실시간 도착(swopenapi)·시간표, data.go.kr 빠른하차정보·지하철알림정보, 국토부 빠른 환승 CSV | 아래 4장 참고 |
| 테스트 | `node --test` (외부 라이브러리 없음) | `npm test` |

의존성은 `next`, `react`, `firebase`, `jose`, `postgres`, `lucide-react`(아이콘)와 안드로이드 앱용 Capacitor 플러그인 5개(푸시, Firebase 로그인, 결제, AdMob, core)다.

### 환경 변수 (값은 `.env`, Vercel, Worker 비밀값에만 있음)

- `DATA_GO_KR_SERVICE_KEY`: 공공데이터포털 인증키. **이미 URL 인코딩된 값**이라 URL에 그대로 붙여야 함 (URLSearchParams에 넣으면 이중 인코딩돼서 403)
- `SEOUL_SUBWAY_ARRIVAL_KEY`: 서울 열린데이터 지하철 실시간 도착 키 (하루 1,000회)
- `DATABASE_URL`: Supabase transaction pooler 주소. **로컬 `.env`도 운영 DB를 가리킨다.** 로컬에서 시간대가 켜진 테스트 알림을 만들면 운영 Worker가 실제로 보낸다.
- `NEXT_PUBLIC_KAKAO_JS_KEY`: 카카오맵 JS 키
- `SESSION_SECRET`: 세션 쿠키 서명용
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: 웹 푸시 키
- Worker: `APP_URL = https://tayou.co.kr` (wrangler.toml), 나머지는 비밀값. Worker에도 `DATA_GO_KR_SERVICE_KEY`가 있어야 지연·무정차 알림이 돈다
- 지하철 도착 알림: Worker `SUBWAY_ALERTS = "1"`(wrangler.toml)로 켬. 앱 쪽 스위치는 없앰. 무료는 사용자당 1개

---

## 2. 폴더 구조

```
app/            화면과 API (Next.js App Router)
  page.tsx        홈 (즐겨찾는 정류장 + 내 버스)
  map/            지도에서 정류장 찾기
  alerts/         내 알림 목록
  me/             내 정보 (푸시, 휴가 모드 등)
  login/          구글 로그인 (애니메이션 로딩)
  bus/            버스 위치 보기
  subway/         지하철 역 화면 (도착, 막차, 빠른 하차·환승, 운행 알림 배너)
  api/            아래 API 목록 참고
components/     화면 조각 (MyBuses, MyBusHero, BusView, AlertForm, WhenField, Sheet ...)
lib/            순수 로직과 서버 유틸 (eta, my-bus, alert-logic, gbis, seoul, push, poll ...)
db/             SQL 스키마와 마이그레이션 (schema.sql, 002~027. schema.sql은 옛날 것, 마이그레이션이 기준)
worker/         Cloudflare Worker (매분 버스 알림, 지하철 막차·첫차·도착·하차·운행 알림)
live/           지하철 실시간 위치 푸시 Worker tayou-live (코드 완성, 출시 때 배포)
mobile/         Capacitor 안드로이드 앱 (tayou.co.kr을 앱으로 감쌈)
scripts/        정류장·지하철역·빠른 하차·빠른 환승 데이터 가져오기, Worker 한 번 돌려 보기
tests/          단위 테스트
docs/superpowers/specs, plans   설계서와 구현 계획서
```

### API

| 경로 | 하는 일 |
|---|---|
| `GET /api/stations`, `/api/stations/search` | 주변 정류장, 정류장 검색 |
| `GET /api/stations/[region]/[id]/arrivals` | 정류장 도착 정보 |
| `GET /api/routes/[routeId]/[kind]` | 노선 정류장(stops), 노선 모양(line), 실시간 버스 위치(positions) |
| `GET/POST /api/alerts`, `PATCH/DELETE /api/alerts/[id]`, `POST /api/alerts/[id]/again` | 알림 CRUD, "놓쳤어요" 다시 알림 |
| `POST /api/auth/firebase`, `POST /api/auth/logout` | 로그인/로그아웃 |
| `GET/PATCH /api/me`, `POST /api/me/test-message` | 내 정보, 테스트 푸시 |
| `POST/DELETE /api/push/subscribe` | 이 기기 푸시 구독 저장/삭제 |
| `GET/POST /api/favorites/bus`, `/api/favorites/subway` (+ 개별 PATCH/DELETE) | 즐겨찾기 (계정에 저장) |
| `GET /api/subway/stations`, `/api/subway/stations/search` | 주변 지하철역, 역 검색 |
| `GET /api/subway/arrivals` | 역 도착 정보 (30초 메모리 캐시) |
| `GET /api/subway/last` | 막차 시각 (시간표 7일 캐시) |
| `GET/POST /api/subway/alerts`, `PATCH/DELETE /api/subway/alerts/[id]` | 지하철 막차·도착 알림 |
| `GET /api/subway/fast` | 빠른 하차·빠른 환승 칸-문 |
| `GET /api/subway/notices` | 이 역 노선의 지연·무정차 알림 |
| `GET /api/subway/express`, `GET /api/subway/line` | 급행 정차역, 노선 전체 열차 위치 (11-17) |
| `GET/POST/DELETE /api/subway/rides`, `GET /api/subway/ride-stops` | 하차 알림 ("탔어요"), 내릴 역 목록 (11-18) |
| `GET /api/weather` | 기상청 초단기 실황 (정류장 있는 463칸만, 30분 저장) (11-18) |
| `POST /api/billing/google`, `POST /api/billing/rtdn` | Play 구독 확인, 구독 상태 알림(갱신·해지·환불) (11-16) |
| `GET /api/routines`, `GET/POST /api/routines/sets`, `PATCH/DELETE /api/routines/sets/[no]` | 출퇴근 루틴 세트 (11-18) |
| `DELETE /api/me` | 계정 삭제 (11-16) |

### DB 테이블

- `users`: 사용자 (Firebase 계정)
- `stations`: 경기·서울 정류장 (region, id로 구분)
- `alerts`: 알림 (정류장, 노선, N정거장, 요일, 시간대, 걸음 시간, 좌석 조건, 공휴일 제외, 한 번 알림, 막차 등)
- `push_subscriptions`: 기기별 푸시 구독
- `route_last`: 막차 정보
- `station_polls`, `api_usage`: 호출 기록과 하루 호출량 집계
- 즐겨찾기 테이블, `subway_stations`: 버스·지하철 즐겨찾기와 지하철역 (009)
- `subway_lines`, `subway_alerts`: 노선별 역 코드, 지하철 막차·도착 알림 (010)
- `fast_exits`, `fast_transfers`: 빠른 하차, 빠른 환승 (011, 012)
- `subway_notices`, `subway_notice_sends`: 지연·무정차 알림과 보낸 기록. `users.subway_notice` = 받기 설정 (013)
- 014 즐겨찾기 순서, 015 정류장 방향, 016 검색 인덱스
- 017 `push_subscriptions.kind` (웹 푸시 / 안드로이드 FCM)
- 018 `subscriptions` 구독 + `trim_to_free` (구독이 끝나면 무료 한도로 줄이기)
- 019 버스 노선 정류장 (TAGO 도시 코드, 서울 노선)
- 020 지하철 급행만 도착 알림, 021 `subway_rides` 하차 알림, 022 `routines` 출퇴근 루틴, 023 첫차 알림
- 024 공유 링크 → 026에서 삭제, 025 `weather_cache` 날씨 칸별 저장
- 027 루틴 세트: `alerts.routine`, `subway_alerts.routine`, `routines.set_no/leg/alert_id/subway_alert_id/paused_on`, 새 `trim_to_free` (11-18 운영 적용)

---

## 3. 만든 기능

### 3-1. 기본 알림 (v1, 2026-11-14)
- 경기 + 서울 정류장 지원
- 정류장과 버스를 고르면 **N정거장 전**(3~10, 기본 3)에 알림
- 요일·시간대 설정, 알림은 하루 한 번
- Worker가 매분 켜진 알림의 정류장을 조회해서 조건이 맞으면 전송
- 두 번의 cron 조회 사이에 버스가 기준 정거장을 지나쳐 버리는 경우도 놓치지 않게 처리
- 웹 푸시 추가 (카카오 "나에게 보내기"는 휴대폰 팝업이 안 떠서 바꿈)

### 3-2. 지도
- 내 위치 주변 정류장만 불러옴, 거리순 검색, 반경 조절(기본 2km, 최대 5km)

### 3-3. 디자인 개편
- 다크 + 전기 청록색(#3ddcff) 테마, 스플래시, 첫 실행 온보딩 6단계
- 홈 = 즐겨찾는 정류장(이 기기 localStorage) + 실시간 도착 카드
- 탭: 홈 / 지도 / 알림 / 내 정보
- 모바일: 끌어서 내리는 바텀시트, 로딩 상태, 큰 터치 영역

### 3-4. v2 알림 기능 (2026-11-14)
- 구글 로그인 (카카오 로그인 제거)
- **"다음 버스 한 번만 알려줘"**: 한 시간 동안만 유효한 일회성 알림
- **걸음 시간 알림**: "정류장까지 걸어서 N분" → 그때 "지금 나가세요"
- 좌석 조건 (N석 이상일 때만)
- 공휴일 제외 (`lib/holidays.ts`, 2027년까지)
- 휴가 모드 (기간 동안 알림 멈춤)
- 정류장 별명 ("집 앞", "회사 앞")
- 푸시의 "놓쳤어요" 버튼 → 다음 버스로 다시 알림
- 막차 알림
- 이 기기 푸시 구독 다시 저장, 푸시가 꺼져 있으면 경고

### 3-5. 버스 위치 보기 (2026-11-15)
- 세로 노선도: 내 정류장까지 버스들이 어디 있는지 (정차 중 / 지나는 중)
- 지도로 보기 (선택)
- 15초마다 갱신, 화면이 보일 때만 호출
- 공공데이터 요청을 두 곳에 동시에 보내 먼저 오는 답을 씀(hedged request)
- 지역·API별 하루 호출량 제한 (예: 경기 노선 900, 서울 노선 9500, 위치 9500). 넘으면 429

### 3-6. 홈 "내 버스" (2026-11-15, 이번 작업)
설계서: `docs/superpowers/specs/2026-11-15-home-my-bus-design.md`
계획서: `docs/superpowers/plans/2026-11-15-home-my-bus-plan.md`

- **내 버스 고르기**: 지금 감시 중인 알림의 버스 → ★ 고정한 버스 → 가장 빨리 오는 버스 순서
- **처음 열리는 정류장**: 지금 감시 중인 알림이 있는 즐겨찾기 (사용자가 고르기 전까지). 로그인·알림 정보를 다 불러온 뒤에 골라서 화면이 튀지 않음
- **미니 노선 띠**: 버스 위치 → 내 정류장. 5정거장 이내면 전부, 멀면 "… N개 정류장"으로 줄임. 15정거장보다 멀면 위치 API를 부르지 않고 점으로만 표시
- **오차 범위**: "12분 · 보통 9~16분". 빨리 오는 쪽 `eta − max(45초, 20%)`, 늦게 오는 쪽 `eta + max(60초, 30%)`. 예상 시간이 없으면 정거장당 90초로 추정하고 "추정" 표시
- **걸음 시간**: 정류장마다 직접 1~30분 설정 (GPS 안 씀, 이 기기에만 저장)
- **나갈 시간 판정** (버스가 빨리 오는 경우 기준, 여유 60초 포함)
  - 여유 있어요 · N분 뒤 나가세요 / 지금 나가세요 / 빠듯해요 · 서두르면 탈 수 있어요 / 빠듯해요 · 늦게 오면 탈 수 있어요 / 이번 건 어려워요 (+ 다음 버스 판정)
  - "지금 나가세요"가 한 번 뜨면 버스가 2분 넘게 늦어지지 않는 한 "여유"로 되돌아가지 않음
- **칩**: 남은 좌석, 혼잡도, 저상, "놓치면 다음 N분"
- 1정거장 전이 되면 한 번 진동 + 카드 깜빡임 (화면이 켜져 있을 때만)
- 운행 정보 없는 버스는 "운행 정보 없는 버스 N개 ⌄"로 접어 둠
- 위치 API가 실패하거나 한도(429)에 걸리면 점 표시로 바뀌고 판정은 계속 나옴
- **알림 만들기 도움말**: "4정거장 전 ≈ 약 6분 전 알림 · 버스에 따라 4~8분", 걸음 시간에 맞는 추천 정거장 수와 [추천값으로] 버튼
- **로그인**: 홈·내 정보의 "Google로 시작하기"가 바로 구글 로그인으로 감. 기다리는 동안 버스가 정류장 3개를 지나가는 애니메이션 → "계정 확인하는 중…" → ✓ 환영해요

### 3-7. 즐겨찾기 계정 저장 (2026-11-15)
- 버스·지하철 즐겨찾기를 계정에 저장. 이 기기에만 있던 즐겨찾기는 로그인하면 계정으로 옮김
- 홈에서 버스/지하철 고르기, 첫 실행 온보딩에서 위치 권한 받기

### 3-8. 지하철 도착 정보 (2026-11-15)
설계서: `docs/superpowers/specs/2026-11-15-subway-arrivals-design.md`
- 역 화면: 노선 칩 → 방면 카드(상행/하행, 내선/외선)마다 다음 열차 2대
- 방면 카드 위에 열차가 지금 어디쯤 있는지 보여 주는 역 띠
- 지도에서 버스/지하철 전환, 반경 3km 안의 역
- 실시간 API는 남은 정거장 수만 주므로 정거장당 2분으로 계산

### 3-9. 지하철 막차 알림 (2026-11-15)
설계서: `docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md`
- 방면 카드의 🌙 막차 시각, 막차 N분 전 알림 (요일 고르기)
- 시간표는 평일·토요일·휴일을 구분하고, 자정 넘어 다니는 열차는 전날 운행일로 봄
- 지하철 **도착** 알림도 만들어 두었지만 스위치로 꺼 둠

### 3-10. 빠른 하차·환승 (2026-11-15)
계획서: `docs/superpowers/plans/2026-11-15-fast-exit-plan.md`
- 데이터: 서울교통공사 빠른하차정보(엘리베이터·에스컬레이터·계단), 국토부 빠른 환승 CSV (1년에 한 번 갱신, `npm run import-fast-transfers -- <파일>`)
- **각 방면 카드 안에** 표시 (예전엔 아래 접는 카드였음):
  ```
  여기서 내리면 가까운 문
  엘리베이터    5-1
  에스컬레이터  9-2, 9-3
  계단          1-1, 3-4, 7-3, 10-4
  갈아타기      1-2, 10-4  4호선 · 경의중앙 · 공항철도
  5-1 = 5번째 칸 1번 문      (첫 카드에만)
  ```
- 갈아타기는 문이 같은 노선끼리 한 줄. 방면마다 문이 다르면 "4호선 회현 방면"처럼 나눔
- 환승 줄을 어느 카드에 넣나:
  - 2호선 외: 환승 자료의 "종착역"이 지금 오는 열차의 행선지와 맞는 카드
  - 2호선: 종착역 칸에 순환선 환승역이 들어 있어서, 역 코드 순서(0201 시청 ~ 0243 충정로)로 가까운 쪽 다음 역을 구해 그 방면 카드에 넣음 (`loopToward`)
  - 종착역이 비어 있는 줄(1·3·4호선에 많음): 방면 있는 환승 줄을 하나도 못 받은 카드에 넣음. 빈 줄만 있는 역(서울역 1호선, 시청, 종로3가)은 "양방향 같은 문"이라 모든 카드에, 섞인 역(서울역 4호선)은 "나머지 한 방면"이라 그 카드에 들어감
  - 어느 카드에도 못 들어간 것(지금 그 방면 열차가 없음 등)은 아래 "다른 방면 · 여기서 내리면 가까운 문" 카드
- 한계: 어떤 방면에 지금 열차가 없으면 반대 방면용 빈 환승 줄이 그 카드에도 보일 수 있음 (`lib/fast-info.ts` shortcut 주석)

### 3-11. 라이트 모드 외 (2026-11-15)
- 휴대폰 설정을 따르는 라이트 모드, 내 정보에서 직접 고르기
- 바텀시트가 iOS 키보드 위에 남게 수정
- 내 정보의 테스트 알림 제거, 홈의 "내 버스"를 누르면 버스 위치 화면

### 3-12. 지하철 지연·무정차 알림 (2026-11-15)
계획서: `docs/superpowers/plans/2026-11-15-subway-delay-alert-plan.md`
- 데이터: 서울교통공사 지하철알림정보 (data.go.kr `getNtceList`, 1~8호선만)
- Worker 지하철 cron이 **짝수 분마다** 어제~오늘 알림을 가져와 `subway_notices`에 저장 (7일 지나면 삭제)
- 실제 데이터에 맞춘 규칙:
  - 상황 시작·종료 시각이 대부분 비어 있어서 알림 발생 시각을 씀
  - 같은 제목으로 다시 올라오는 알림은 하나로 합침 (id = 제목 + 노선 + 날짜)
  - 종류 코드 1~6(화재·고장·탈선·장애·지연·무정차)만 급한 알림, 7~8(운행 조정·특별 운행)은 배너만
  - "조치완료 / 정상운행 / 운행재개" 알림이 뒤에 오면 같은 노선·구간의 앞 알림은 끝난 것으로 봄
  - 종료 시각이 없으면 3시간 동안, 종료 시각이 있으면 그 뒤 30분까지 유효
- **역 화면 배너**: 이 역 노선의 알림. 이 역 무정차면 빨간색으로 맨 위
- **푸시**: 그 노선을 즐겨찾기했거나 지하철 알림이 있는 사람에게. 알림마다 한 번, 하루 3개까지, 05:30~24:00만
- 내 정보에 "지하철 운행 알림" 켜고 끄기 (기본 켜짐)
- 배포 당시(2026-11-15) 새 알림이 없어서 실제 푸시는 아직 한 번도 안 나감

### 3-13. 지하철 역 찾기 (2026-11-15)
- iOS에서 역 찾기 바텀시트를 열면 화면이 계속 내려가는 문제가 있었음 (원인 확정 못 함, 키보드와 시트 높이 계산이 서로 반복되는 것으로 추정)
- 버스 "정류장 찾기"처럼 지도 화면 검색으로 가게 바꿔서 해결. `components/SubwaySearch.tsx` 삭제

### 3-14. 요금제와 안드로이드 앱 (2026-11-16, 출시 스위치로 꺼 둠)
계획서: `docs/superpowers/plans/2026-11-16-subscription-limits-ads-plan.md`, 출시 할 일: `docs/launch-todo.md`
- 알림은 로그인한 사람만. 무료: 버스 정기 1개 + 지하철 1개. 구독(안드로이드 월 구독): 더 많은 알림, 한 번만 알림, 막차, 놓쳤어요, 광고 없음
- `subscriptions` 테이블, 알림을 만들거나 다시 켤 때 한도 확인, 구독이 끝나면 `trim_to_free`
- Capacitor 안드로이드 앱(`mobile/`): FCM 푸시와 알림 소리, Firebase 구글 로그인, Play 결제(구독 확인 + RTDN), AdMob, 오프라인 화면, 아이콘
- 개인정보 처리방침 화면, 계정 삭제
- **출시 스위치**: Vercel `NEXT_PUBLIC_PLANS_ON`, Worker `PLANS_ON`. 꺼져 있는 동안(지금)은 모두 구독자 한도를 받음

### 3-15. Worker와 지하철 한도 (2026-11-16)
- Cloudflare Workers 유료 플랜으로 바꿔서 한 번 실행에 외부 요청 1,000개
- 버스·열차가 알림 지점 3정거장 안에 들어오면 30초마다 확인 (cron은 1분이 최소라 한 번 더 확인)
- 지하철 실시간 키가 하루 한도 없음으로 승인(활용사례) → 지하철 도착 알림 1개 제한, 하루 호출 상한, 역 10개 상한 없앰

### 3-16. 지하철 화면 개선 (2026-11-16 ~ 11-17)
- 방면 카드마다 승강장 그림: 실제 열차, 문 열림, 빠른 하차·환승 칸에 발자국
- 유령 줄("정보 지연") 없애고 15초마다 새로고침, 출발한 열차·같은 열차 두 번 안 보이게
- 노선 시트: 역 사이를 움직이는 열차(서버 메모리 5초, 열차가 뒤로 안 감), 카드의 열차 띠도 같은 방식
- 역 카드를 노선 색으로, 전체 노선도 시트(공식 노선도 그림)
- 급행: 9호선은 시간표로, 1호선·수인분당·경의중앙·경춘은 급행노선 API로 정차역. "급행 열차만" 보기와 급행만 도착 알림(db/020), 통과역에선 급행 숨김, 특급 안내

### 3-17. 지하철 실시간 위치 푸시 `live/` (2026-11-17, 배포 안 함)
설계: `docs/superpowers/specs/2026-11-17-subway-live-push-design.md`, 계획: `docs/superpowers/plans/2026-11-17-subway-live-push.md`, 상태: `docs/subway-live-status-2026-11-17.md`
- 수집기 + WebSocket 허브 Worker `tayou-live`. 역 그래프, 시간표 구간 시간, 열차 상태, 학습한 구간 시간, 섀도 모드 측정
- 앱 출시 때 배포 (위치 API 키 한도 때문에 지금은 안 씀)

### 3-18. 버스 API 한도 나누기 (2026-11-17)
설계: `docs/superpowers/specs/2026-11-17-bus-quota-design.md`, 계획: `docs/superpowers/plans/2026-11-17-bus-quota.md`
- 하루 50만 회인 TAGO(전국)와 서울 노선 전체 도착으로 정류장 화면·지도·노선을 보여 줌. 하루 1만 회인 GBIS·서울 정류장 API는 알림 확인, 좌석, 대체용으로만
- 경기 알림: TAGO로 지켜보다가 GBIS로 확인, TAGO가 안 되면 한 정거장 일찍
- 정류장당 20초에 한 번 호출, 호출량은 메모리에서 세고 5초마다 DB에 반영
- 버스 CDN 캐시는 스위치(`BUS_CDN`)로 만들어 두고 꺼 둠 → 지금은 서버 메모리. 출시 때 켬
- 새로고침이 실패하면 마지막 도착 정보를 몇 초 전 것인지와 같이 보여 줌

### 3-19. 홈 헤더 (2026-11-17 ~ 11-18)
- "지금 나가면" 헤더: 내 버스와 내 열차 중 먼저 오는 것(자동·버스·지하철 전환, 기기에 저장), 노선 배지, 분, 4정거장 띠, 걸어서 탈 수 있는지 판정
- 11-18: 시간과 날씨(기상청 실황)를 따라가는 서울 하늘 그림(새벽·낮·저녁·밤, 비·눈), 인사말, 하늘에 걸린 카드
- 즐겨찾기는 이름만 있는 칩(누르면 그 정류장·역으로, 호출 없음), 아래에 바로 가기 칸과 알림 카드
- 홈 버스 카드를 누르면 그 정류장으로 바로 감, 모르는 정류장 링크는 시작 정류장으로 (11-18)
- 앱 아이콘 TA YOU (A3)

### 3-20. 11-18 새 기능 (a9fb3f5)
- **첫차 알림**: 막차 알림의 짝. 방면마다 🌅 버튼 (db/023)
- **날씨 보정**: 비·눈이면 걸음 시간을 늘려서 판정. 정류장 있는 463칸만, 칸마다 30분에 한 번 저장 (db/025)
- **하차 알림**: 열차에서 "탔어요" → 내릴 역 N정거장 전에 푸시 (Worker 위치 확인 때, db/021)
- **급행 정차역 시트**: 급행 열차의 "급행 ›"로 정차역 목록, 확실하지 않은 역 표시. 1호선 급행은 운행별 정차역
- 공유 링크는 만들었다가 같은 날 없앰 (보낸 사람이 링크를 끝낼 수 없어서, db/026)

### 3-21. 지하철 도착 시간 정확도 (2026-11-18)
- "약 N분": API 초가 없을 때 정거장 수 × 2분 대신 시간표의 구간·정차 시간으로 계산, 위치 피드에 열차가 보이면 그 역부터 셈 (`lib/subway-eta.ts`)
- 1~9호선 밖 노선은 TAGO 시간표로 구간 413개
- 지나간 열차는 "곧"으로 안 남음, 시계가 빠른 노선(신분당 +5분)이 다른 노선을 가리지 않음
- 알림은 열차를 30초 일찍 온 것으로 봄(일찍 오는 열차 놓치지 않게), 2호선 API 초 +60
- 정확도 기록 스크립트 `scripts/subway-accuracy.mjs`

### 3-22. 버스·지하철 화면 하늘 헤더 (2026-11-18)
- 지하철: 역 이름이 있는 하늘, 양쪽 방면 열차가 있는 선로(고른 방면이 밝게), "<방면> 상행/하행" 탭으로 한 방면씩(역·노선마다 기억), 위치 피드로 상태 줄
- 버스: 정류장 이름, 걸음·날씨·즐겨찾기 표시, 정류장 칩, 오는 버스가 있는 도로 그림 (A안)
- 지하철 화면 다듬기: 이모지 → 선 아이콘, 글자 굵기·크기·간격 정리, "N번째 전역" → "N정거장 전 · 역"

### 3-23. 출퇴근 루틴 (2026-11-18)
설계: `docs/superpowers/specs/2026-11-18-routine-alerts-design.md`, 계획: `docs/superpowers/plans/2026-11-18-routine-alerts.md`, 시안: `docs/design/alerts-routine.html`
- 처음 버전(a9fb3f5): 즐겨찾기 시트에서 시간대를 정하면 그때 홈 헤더가 그 정류장·역을 먼저 보여 줌, "평일 8시쯤 자주 보시네요" 추천
- **세트 버전(7b7b4aa)으로 바꿈**: 1세트 = 출근 + 퇴근. 다리마다 "걸어서 N분" 알림이 하나씩 붙음(`routine = true`, Worker는 보통 알림처럼 처리)
  - 알림 탭 위 하늘 헤더(A안): 루틴 시간 안이면 "5분 뒤 나가세요"와 오늘 할 일 3줄, 밖이면 다음 루틴
  - 만들기 시트(D안): 언제 → 어디서(즐겨찾기) → 무엇을(노선·방면, 걸음 시간) → "퇴근도 만들까요?"
  - 세트 카드: 오늘만 쉬기(알림의 오늘 보낸 날짜를 오늘로), 삭제(알림도 같이)
  - 지금은 누구나 2세트, 출시 스위치를 켜면 구독자만 2세트, 무료는 잠금 카드
  - 옛 방식 루틴(홈 카드만 바꾸던 것)은 없앰. 운영 DB에 0개였음. 추천 카드는 알림 탭으로 보냄
- 기본 알림 한도: 구독자는 버스·지하철 **합쳐서 4개**(전에는 6개), 루틴 알림은 안 셈. 무료는 그대로 종류마다 1개
- 구독이 끝나면 루틴 알림은 꺼지고(루틴은 남음) 루틴 아닌 알림 하나씩만 남김

### 3-24. 기타 (2026-11-17 ~ 11-18)
- 홈 헤더 클래스가 버스 화면 카드와 겹치던 문제, 먼 버스는 점 띠에 ···
- 쓰지 않는 CSS 정리 (옛 즐겨찾기 칩, 홈 상단 등)

### 3-25. DB 전송량 줄이기와 서울 이전 (2026-11-19)
- Worker가 지금 요일·시간대에 걸린 알림만 DB에서 가져옴 (전엔 켜진 알림 전부). 알림 전송량 약 10분의 1
- DB를 싱가포르(`ap-southeast-1`)에서 서울(`ap-northeast-2`) 새 프로젝트 `tayou-seoul`로 옮김. Vercel(icn1)과 Worker 모두 서울에서 접속
  - 스키마는 `db/schema.sql` + `002`~`027`로 다시 만들고 옛 DB와 열·인덱스·함수·제약 318개가 같음을 확인, 데이터는 COPY로 옮기고 테이블별 행 수 확인
  - Supabase가 `postgres` 비밀번호 변경을 막아 앱 전용 역할 `tayou_app`을 만들어 씀 (`search_path = public, extensions`, PostGIS·pg_trgm은 `extensions` 스키마)
  - 바꾼 곳: Vercel `DATABASE_URL`(Vercel CLI `env update` 후 운영 재배포), Hyperdrive `tayou-supabase` 원본(wrangler), 로컬 `.env`
  - 전환 뒤 확인: 사이트·정류장 근처 조회(PostGIS)·검색 200, Worker 버스·지하철 알림 조회가 새 DB에서 실행, 회원 관련 11개 테이블을 옛 DB와 내용 해시로 비교해 같음
  - 옛 싱가포르 프로젝트 `tayou`는 일시정지(데이터는 남아 있음). 무료 2개 제한 때문에 damoabom도 일시정지했고, 지금 켜진 건 `tayou-seoul` 하나
  - 새 비밀번호는 Vercel·Hyperdrive·로컬 `.env`에만 있음. 잃어버리면 Supabase에서 `tayou_app` 비밀번호를 새로 정하고 세 곳을 함께 바꿀 것
- 같은 알림이 두 번 가지 않는지 확인: Hyperdrive 캐시는 이 쿼리들에 쓰이지 않음(`prepare: false` + `now()`), 한 번 실행 안의 두 번째 라운드는 첫 라운드가 쓴 `last_notified_on`을 봄

---

## 4. 공공데이터 API와 호출량

- 운영계정 승인: 경기 도착정보, 서울 정류소정보, 경기 버스위치, 서울 버스위치, 서울 노선정보 (하루 10,000회씩)
- 막차용 "경기도 버스노선 조회"는 개발계정
- 화면용은 9,000회에서 멈추고 나머지는 알림용으로 남김 (`SCREEN_LIMIT 9000`, `WORKER_LIMIT 9800`, `lib/db.ts`)
- 노선 정류장은 하루 캐시, 버스 위치는 10초 캐시
- 지하철 실시간 도착(서울 열린데이터): 하루 1,000회 키. 역마다 30초 캐시
- 지하철알림정보(data.go.kr): Worker가 2분마다 1회 = 하루 약 720회

---

## 5. 배포

- **웹앱**: `main`에 push → Vercel이 자동 빌드 (보통 20초 안팎)
- **Worker**: `cd worker && npx wrangler deploy` (Worker를 바꿨을 때만)
- **DB 마이그레이션**: `db/` SQL을 Supabase에 직접 적용 (운영 DB)
- 규칙: push, Worker 배포, 운영 DB 변경은 모두 사용자 승인 후에만
- 확인: `npx vercel ls` (목록이 stderr로 나오니 `2>&1`로 볼 것)

### 도메인
- tayou.co.kr이 기본 주소. Google OAuth 리디렉션은 이 주소로만 등록돼 있어서 www를 기본 주소로 두면 로그인이 깨짐
- Worker 알림 링크도 tayou.co.kr로 열림

---

## 6. 주요 결정과 이유

| 결정 | 이유 |
|---|---|
| 앱 대신 PWA + 웹 푸시 | 앱스토어 없이 아이폰 사용자까지 빨리 닿기 위해. Capacitor 앱은 2단계 |
| cron은 Cloudflare Worker | Vercel Hobby cron은 하루 한 번만 됨 |
| Neon → Supabase | 매분 cron이 Neon 컴퓨트를 계속 깨워 무료 한도 초과 (월 100 CU-시간 중 약 180 사용) |
| Supabase 싱가포르 → 서울 | 앱 서버(Vercel icn1)와 사용자가 한국이라 왕복 지연을 줄이려고 (2026-11-19) |
| 카카오톡 전송 → 웹 푸시만 | "나에게 보내기"는 휴대폰 팝업이 안 뜸 |
| 카카오 로그인 → 구글 로그인 | 카카오 앱이 다른 서비스와 공용이라 client secret을 재발급할 수 없음 |
| 걸음 시간은 직접 입력 | GPS 도보 계산보다 단순하고 사용자가 원함 |
| 오차 범위는 고정 규칙 | 실제 도착 기록이 쌓이면 노선별로 측정한 값으로 바꿀 예정 (`lib/eta.ts`의 shortcut 주석) |
| 홈 카드에 나온 버스도 목록에 남김 | 그 버스 카드에만 있는 알림 상태, ★, 🌙 막차 버튼을 지키려고 |
| 지하철 도착 알림은 꺼 둠 | 실시간 도착 키가 하루 1,000회라 알림까지 돌리기엔 부족 |
| 지연 알림은 지하철 cron 안에서, 남은 요청 수로 | Worker 무료 플랜의 한 번 실행당 요청 50개 한도 |
| 빠른 하차·환승은 방면 카드 안에 | 접는 카드를 열어 방면을 찾아 읽는 것보다 바로 보이는 게 낫다는 사용자 의견 |
| 칸-문을 아이콘 대신 글자로 | 🛗 ↗ 🚶 아이콘과 "5-1"만으로는 와닿지 않는다는 의견 (열차 칸 그림 안도 그려 봤지만 글자 안 선택) |
| 지하철 역 찾기 = 지도 검색 | iOS 바텀시트 + 키보드 문제를 피하고 버스와 같은 흐름으로 |

---

## 7. 알아본 것: 유료 사용자 카카오톡 알림

- 방법: 카카오 **알림톡**을 Solapi 같은 공식 딜러를 통해 보냄
- 필요한 것: 사업자등록, 비즈니스 채널, 템플릿 사전 검수
- 주의: 같은 내용을 반복해서 보내는 알림은 알림톡 규정상 위험할 수 있음
- 아직 구현하지 않음

---

## 8. 남은 일

### 사용자가 할 것
- [ ] Vercel에서 www.tayou.co.kr → tayou.co.kr 넘김 설정
- [ ] 아이폰 홈 화면 앱을 새 주소(tayou.co.kr)에서 다시 추가
- [ ] 휴대폰에서 실제 로그인, 푸시, 새 홈 화면 확인

### 개발 쪽
- [ ] 쓰지 않는 Vercel/Worker 비밀값 정리 (`KAKAO_*`, `TOKEN_ENC_KEY`)
- [ ] 도착 기록을 쌓아서 노선별 오차 범위로 바꾸기
- [x] Capacitor 안드로이드 앱 + FCM 알림 소리 → 코드 완성, 출시 스위치로 꺼 둠 (3-14)
- [ ] 안드로이드 홈 화면 위젯: 출시 전에 만들기 (`docs/superpowers/plans/2026-11-18-android-widget.md`, 이 PC엔 JDK·SDK 없음)
- [ ] 출시 할 일 전체는 `docs/launch-todo.md` (버스 푸시, `live/` 배포, 스위치 켜기, `BUS_CDN=1`, 공개 API 요청 제한 검토, 출시 전 보안 점검)
- [ ] 출퇴근 루틴: 로그인한 휴대폰에서 실제로 만들어 나갈 때 알림 확인. 남겨 둔 것: 즐겨찾기한 곳만 고를 수 있음, 고치기 = 지우고 다시 만들기, 오늘만 쉬기를 풀면 오늘 이미 울린 알림이 한 번 더 울릴 수 있음
- [ ] 서울 DB에서 실제 푸시 확인: 지금 켜진 알림이 0개라 아직 못 봄. 알림 하나를 시간대 안으로 만들어 받아 보기
- [ ] 첫 실제 지연·무정차 알림이 왔을 때 DB 저장과 푸시가 잘 되는지 Worker 로그로 확인
- [ ] 빠른 환승: 열차가 없는 방면 카드에 빈 환승 줄이 잘못 들어가면 역 순서로 방면 가리기
- [x] 지하철 도착 알림 켜기: 활용사례 승인됨, 개수 제한은 요금제 한도로 (11-16)
- [ ] 버스 하차 알림(탔어요): 코드 완성, 배포 전 (11-19). DB `028-bus-rides.sql` → main → worker 순서로 배포. 휴대폰에서 실제로 타고 푸시 확인
- [x] 커뮤니티 1단계(길 위 제보 + 실시간 소식 한 줄 + 정류장 버스 탭 "곧 오는 5 / 전체 / 이야기"): 배포 (11-19).
- [ ] 커뮤니티 2단계: 글·댓글(닉네임), 동네 탭(내 장소 × 카테고리, 새 댓글 점), 글 보기, 내가 쓴 글·댓글, 차단, 신고 사유, 운영자 화면(`/admin/community`, env `ADMIN_USER_IDS`), 이용규칙(`/community-rules`), 개인정보처리방침, 홈 "내 길 소식"·맨 위 버스 제보 한 줄, 버스 위치 화면 제보, 알림·하차 뒤 "어땠나요?" 묻기, 지도 정류장 소식 수: 코드 완성, 배포 전 (11-19). DB `030-community-posts.sql` 먼저.
- [ ] 유료 사용자 알림톡 (사업자등록 후)

---

## 9. 문서 목록

| 문서 | 내용 |
|---|---|
| `docs/superpowers/specs/2026-11-14-bus-alert-design.md` | v1 설계 (기준 문서) |
| `docs/superpowers/plans/2026-11-14-bus-alert-v1.md` | v1 구현 계획 |
| `docs/superpowers/plans/2026-11-14-mobile-ux-plan.md` | 모바일 UX 개선 계획 |
| `docs/superpowers/specs/2026-11-14-v2-features-design.md` | v2: 구글 로그인 + 알림 기능 |
| `docs/superpowers/plans/2026-11-15-bus-position-plan.md` | 버스 위치 보기 계획과 구현 결과 |
| `docs/superpowers/specs/2026-11-15-home-my-bus-design.md` | 홈 "내 버스" 설계 |
| `docs/superpowers/plans/2026-11-15-home-my-bus-plan.md` | 홈 "내 버스" 구현 계획 |
| `docs/superpowers/specs/2026-11-15-subway-arrivals-design.md` | 지하철 도착 정보 설계 |
| `docs/superpowers/plans/2026-11-15-subway-arrivals-plan.md` | 지하철 도착 정보 계획 |
| `docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md` | 지하철 막차·도착 알림, 빠른 하차 설계 |
| `docs/superpowers/plans/2026-11-15-subway-last-alert-plan.md` | 막차 알림 계획 |
| `docs/superpowers/plans/2026-11-15-subway-arrival-alert-plan.md` | 지하철 도착 알림 계획 (꺼 둠) |
| `docs/superpowers/plans/2026-11-15-fast-exit-plan.md` | 빠른 하차 계획 |
| `docs/superpowers/plans/2026-11-15-light-mode-plan.md` | 라이트 모드 계획 |
| `docs/superpowers/plans/2026-11-15-subway-train-motion-plan.md` | 방면 카드 열차 위치 띠 계획 |
| `docs/superpowers/plans/2026-11-15-subway-delay-alert-plan.md` | 지연·무정차 알림 계획 |
| `docs/superpowers/plans/2026-11-15-android-app-fcm-sound-plan.md` | Capacitor 앱 + FCM 알림 소리 계획 |
| `docs/worklog-2026-11-16.md` | 11-15 저녁 ~ 11-16 작업 정리 |
| `docs/launch-todo.md` | 정식 출시 때 할 일 (스위치, 배포, 점검) |
| `docs/superpowers/plans/2026-11-16-subscription-limits-ads-plan.md` | 요금제 한도와 광고 |
| `docs/superpowers/specs/2026-11-17-bus-quota-design.md`, `plans/2026-11-17-bus-quota.md` | 버스 API 한도 나누기 |
| `docs/superpowers/plans/2026-11-17-bus-memory-cache-switch.md` | 버스 메모리 캐시와 `BUS_CDN` 스위치 |
| `docs/superpowers/specs/2026-11-17-subway-live-push-design.md`, `plans/2026-11-17-subway-live-push.md` | 지하철 실시간 위치 푸시 (`live/`) |
| `docs/subway-live-status-2026-11-17.md` | `live/` 진행 상태와 위치 키 한도 |
| `docs/superpowers/plans/2026-11-17-subway-moving-trains.md` | 노선 시트 움직이는 열차 |
| `docs/superpowers/plans/2026-11-17-subway-express.md` | 급행 정차역과 급행만 알림 |
| `docs/superpowers/plans/2026-11-17-subway-ride-alert.md` | 하차 알림 |
| `docs/superpowers/plans/2026-11-18-first-train-alert.md` | 첫차 알림 |
| `docs/superpowers/plans/2026-11-18-weather-walk.md` | 날씨 보정 |
| `docs/superpowers/specs/2026-11-18-express-stops-sheet-design.md`, `plans/2026-11-18-express-stops-sheet.md` | 급행 정차역 시트 |
| `docs/superpowers/plans/2026-11-18-crowd-advice.md` | 혼잡도 조언 |
| `docs/superpowers/plans/2026-11-18-share-trip.md` | 공유 링크 (만들었다가 없앰) |
| `docs/superpowers/plans/2026-11-18-subway-scheduled-eta.md` | 시간표로 "약 N분" |
| `docs/superpowers/plans/2026-11-18-commute-routine.md` | 출퇴근 루틴 처음 버전 |
| `docs/superpowers/specs/2026-11-18-routine-alerts-design.md`, `plans/2026-11-18-routine-alerts.md` | 출퇴근 루틴 세트 + 기본 알림 4개 |
| `docs/superpowers/plans/2026-11-18-android-widget.md` | 안드로이드 홈 화면 위젯 (만들기 전) |
| `docs/design/alerts-routine.html` | 알림 탭 루틴 시안 4개 (A+D 채택) |

---

## 10. 커밋 기록

**2026-11-14**
- 버스 도착 알림 앱 (경기 + 서울, 카카오 알림, Cloudflare cron)
- 웹 푸시 추가, 매일 기본값, 오늘 보냄 표시
- 기준 정거장을 건너뛰는 경우 대비
- 지도: 거리 반경, 거리순 검색, 내 위치 주변만
- DB Neon → Supabase
- 다크 청록 디자인, 온보딩, 홈 개편
- "다음 버스 한 번만 알려줘"
- 운영계정 호출량 상향
- v2: 구글 로그인, 걸음 시간·좌석·공휴일·휴가·막차·놓쳤어요
- 모바일 UX: 바텀시트, 로딩, 터치 영역

**2026-11-15**
- 푸시 구독 다시 저장, 푸시 꺼짐 경고
- 버스 위치 보기, 3~10정거장 알림, 동시 요청
- Worker 알림 링크를 tayou.co.kr로
- "Google로 시작하기" 바로 로그인
- 홈 "내 버스": 오차 범위, 나갈 시간 판정, 미니 노선 띠, 걸음 시간, ★ 고정
- 알림 만들기: 정거장 수별 시간 범위와 추천값
- 로그인 애니메이션
- 검토에서 나온 작은 문제 4개 수정 (위치 요청 중복, 버스 매칭, 깜빡임, 처음 정류장)
- 즐겨찾기 계정 저장, 홈 버스/지하철 고르기
- 지하철 도착 정보 화면, 지도 버스/지하철 전환
- 지하철 막차 알림, 지하철 도착 알림(꺼 둠)
- 빠른 하차, 빠른 환승
- 라이트 모드, 방면 카드 열차 위치 띠, iOS 키보드 위 바텀시트
- 지하철 지연·무정차 알림 (배너 + 푸시), 실제 데이터에 맞춰 수정
- 지하철 역 찾기를 지도 검색으로
- 빠른 하차·환승을 방면 카드 안으로, 칸-문을 글자로, 방면 없는 환승 줄 배치

**2026-11-16**
- 지하철 실시간 키 한도 없음 → 도착 알림 1개 제한과 호출 상한 없앰
- 요금제 한도(무료 버스 1 + 지하철 1), 구독 테이블, `trim_to_free`, 놓쳤어요는 구독자만
- 안드로이드 앱: FCM 푸시, Capacitor 껍데기, 앱 감지·알림 탭 주소·구글 로그인·Play 결제·AdMob, 구독 확인과 RTDN
- 구독 카드, 한도 오류에 구독 링크, 개인정보 처리방침, 계정 삭제, 앱 안에서 알림 권한 묻기
- Worker 외부 요청 1,000개(Workers Paid), 3정거장 안이면 30초마다 확인
- 지하철 방면 카드 승강장 그림, 유령 줄 없애고 15초 새로고침

**2026-11-17**
- 지하철 실시간 위치 푸시 `live/` 설계·구현 (배포 안 함)
- 버스 API 한도 나누기: TAGO·서울 노선 전체 도착으로 화면, GBIS는 확인·좌석만, 정류장당 20초, 메모리 호출량
- 버스 노선 정류장 전체(TAGO 도시 코드), 실패 때 마지막 도착 정보 유지
- 출시 스위치(꺼 둠), 출시 때 할 일 문서, `BUS_CDN` 스위치(꺼 둠, 서버 메모리)
- 노선 시트 움직이는 열차, 급행 정차역(9호선, 1호선·수인분당·경의중앙·경춘), 급행만 보기·알림, 특급 안내
- 역 카드 노선 색, 전체 노선도 시트, TA YOU 앱 아이콘
- 홈 "지금 나가면" 헤더 (자동·버스·지하철)

**2026-11-18**
- 첫차 알림, 출퇴근 루틴(처음 버전), 날씨 보정, 하차 알림, 급행 정차역 시트, 혼잡도 조언
- 공유 링크 없앰, 날씨 호출 상한, 지하철 화면 다듬기
- 시간표로 "약 N분", 지나간 열차 숨김, 신분당 시계 보정, 알림 30초 일찍, 2호선 +60초
- 홈·지하철·버스 하늘 헤더, 홈 아래 카드, 위치 피드로 지하철 상태
- 홈 버스 카드 → 그 정류장으로
- 출퇴근 루틴 세트(출근 + 퇴근, 2세트, 알림 탭 A+D), 기본 알림 합쳐서 4개, db/027 운영 적용

**2026-11-19**
- Worker는 지금 시간대 알림만 DB에서 가져옴(전송량), Supabase Pro 출시 조건 문서화
- DB 서울 이전(`tayou-seoul`, 역할 `tayou_app`), 옛 싱가포르 프로젝트 일시정지
