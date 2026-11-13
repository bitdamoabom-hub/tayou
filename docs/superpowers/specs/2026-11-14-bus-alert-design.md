# 경기도 버스 도착 알림 (1차) 설계

작성일: 2026-11-14

## 1. 무엇을, 왜

출퇴근할 때 정류장에서 버스를 오래 기다리지 않도록, **내가 고른 정류장에 내가 고른 버스가 3정거장 또는 5정거장 전까지 오면 카카오톡으로 알려주는** 앱이에요.

1차의 목적은 **핵심 로직이 실제로 쓸 만한지 확인하는 것**이에요. 알림이 제때 오는지 확인하는 게 우선이고, 디자인은 "앱처럼 보이는" 수준까지만 만들어요. 실제로 써 본 뒤에 다듬어요.

사용자는 본인과 지인 몇 명이에요. 일반 배포는 1차 범위가 아니에요.

## 2. 목표 / 비목표 / 반목표

**목표**
- 카카오 로그인
- 내 위치 기준 약 2km 안의 경기도 정류장을 지도에 표시하고, 지도를 넓히거나 옮기면 그 영역의 정류장을 더 보여주기
- 정류장을 누르면 실시간 도착 정보를 보여주고, 버스를 골라 알림 만들기 (3 또는 5정거장 전, 요일, 시간대)
- 정해진 시간대에 서버가 도착 정보를 확인하고, 조건에 맞으면 카카오톡 "나에게 보내기"로 알림 보내기
- **알림 하나당 하루 1번만** 보내요. 시간대 안에서 처음 조건에 맞는 버스 하나만 알려요 (사용자 결정)
- 알림 목록 보기, 켜기/끄기, 삭제
- 모바일 브라우저에서 앱처럼 보이기 (하단 탭바, 홈 화면 추가용 PWA manifest)

**비목표 (1차에서 하지 않음)**
- 서울 버스
- Capacitor 앱, FCM 푸시, 노래 알람 (2차)
- 지도에 버스 위치 표시 (2차, 버스위치정보 API는 이미 승인됨)
- 알림톡(비즈메시지), 일반 사용자 배포, 위치기반서비스사업 신고

**반목표 (기술적으로 돌아가도 실패로 보는 것)**
- 알림이 늦게 와서 버스를 놓치는 것 (확인 간격 사이에 버스가 조건을 지나쳐 버리면 안 됨)
- API 하루 한도를 넘겨서 그날 남은 모든 알림이 멈추는 것
- API 키나 카카오 토큰이 브라우저나 로그로 새는 것
- 같은 버스에 대해 알림이 여러 번 오는 것

## 3. 제약

- **공공데이터 한도:** 경기도_버스도착정보 개발계정은 **하루 1,000건**이에요. 운영계정으로 바꾸면 늘릴 수 있어요. 국토교통부(TAGO) API는 하루 1만 건이에요.
- **Vercel 무료 플랜**은 크론이 하루 1번이라 1분마다 확인하는 데 쓸 수 없어요. 그래서 크론은 **Cloudflare Workers 무료 플랜**에서 돌려요 (1분 간격, 실행 1번당 외부 호출 50회).
- **카카오 토큰:** 액세스 토큰은 몇 시간 만에 만료돼요. 리프레시 토큰은 약 2개월이고, 갱신할 때 연장돼요. 서버가 저장해 두고 갱신해야 해요.
- **시간대:** Worker는 UTC로 돌아요. 요일과 시간대 판단은 모두 KST(UTC+9)로 계산해요.

## 4. 확인된 API 사실 (2026-11-14에 실제로 호출해서 확인)

인증키 하나(`DATA_GO_KR_SERVICE_KEY`, Encoding 버전)로 아래 API를 모두 써요. 키는 이미 URL 인코딩돼 있어서 **URL에 그대로 붙이고 다시 인코딩하면 안 돼요.** `format=json`(경기도) 또는 `_type=json`(TAGO)을 붙이면 JSON으로 와요.

**경기도_버스도착정보** `https://apis.data.go.kr/6410000/busarrivalservice/v2/getBusArrivalListv2?serviceKey=…&stationId=…&format=json`
- `response.msgBody.busArrivalList[]`에 정류장을 지나는 **모든 노선**이 들어와요. 지금 오는 버스가 없는 노선도 빈 값으로 포함돼요. 그래서 이 응답 하나를 "이 정류장의 버스 목록"으로도 써요 (경유노선 API를 따로 부르지 않음).
- 쓰는 필드: `routeId`, `routeName`(숫자로 올 수 있어서 문자열로 바꿔 써야 함), `routeDestName`, `staOrder`, `locationNo1/2`(몇 번째 전), `predictTimeSec1/2`, `plateNo1/2`, `vehId1/2`, `remainSeatCnt1/2`, `stationNm1`(버스의 현재 위치)
- **빈 값은 `""`(빈 문자열)로 와요.** 숫자 0과 구분해서 처리해야 해요.
- `msgHeader.resultCode`가 0이면 정상이에요.

**경기도_정류소 조회** `…/6410000/busstationservice/v2/getBusStationListv2?keyword=…` → `stationId`, `stationName`, `mobileNo`, `regionName`, `x`(경도), `y`(위도). 주변정류소 API는 반경 500m라 지도에는 쓰지 않아요.

**국토교통부_버스정류장(TAGO)** `…/1613000/BusSttnInfoInqireService/getSttnNoList?cityCode=…` → `nodeid`가 `"GGB" + 경기도 stationId` 형식이에요 (예: `GGB201000085`). 그래서 **정류장 위치를 DB에 한 번에 넣을 때** 이 API로 경기도 도시코드(31xxx)를 돌면서 받고, 앞의 `GGB`를 떼서 경기도 stationId로 써요.

## 5. 접근 방법 (결정됨)

| 방법 | 내용 | 결과 |
|---|---|---|
| **A. 카톡 먼저, 앱 푸시는 2차** | Next.js 웹앱 + 카카오 로그인 + 나에게 보내기 | **채택.** 핵심 로직을 가장 빨리 검증하고, 첫날부터 아이폰도 써요 |
| B. Capacitor 앱 + FCM + 카톡을 1차에 같이 | | 빌드와 배포 준비 때문에 검증이 늦어져서 뺐어요 |
| 카톡만 쓰고 앱은 안 만듦 | | 나중에 노래 알람을 붙일 길이 막혀서 뺐어요 |

확인 시점에 대한 결정: **시간표 기반 예약 대신, 실시간 도착 정보의 남은 정거장 수로 다음 확인 시점을 정해요** (멀면 드물게, 가까우면 자주). 경기도 시내버스는 정류장별 시간표가 거의 없고, 막히는 시간대에는 시간표가 맞지 않기 때문이에요.

## 6. 정해진 기술 구성

- **웹:** Next.js (App Router, TypeScript), Vercel 배포
- **DB:** Neon Postgres + PostGIS
- **크론:** Cloudflare Worker, 1분마다 실행
- **지도:** 카카오맵 JavaScript SDK (`libraries=clusterer`)
- **알림:** 카카오톡 메시지 API "나에게 보내기" (`POST https://kapi.kakao.com/v2/api/talk/memo/default/send`, 동의항목 `talk_message`)
- **지역:** 경기도만

## 7. 설계

### 7.1 전체 흐름

```
[휴대폰 브라우저] ──▶ Next.js on Vercel ──▶ Neon (users, stations, alerts)
                          │  └─▶ 경기도 도착정보 API (정류장 화면용, 키는 서버에만)
                          └─▶ 카카오 OAuth

[Cloudflare Worker 1분마다] ──▶ Neon: 지금 확인할 정류장 목록
                           ──▶ 경기도 도착정보 API (정류장당 1회)
                           ──▶ 조건 충족 → 카카오 나에게 보내기 (필요하면 토큰 갱신)
```

### 7.2 화면 (모바일 우선, 하단 탭바: 지도 / 내 알림)

```
┌──────────────────────┐      ┌──────────────────────┐
│ [지도 · 정류장 마커] │      │ 내 알림               │
│   ◉ 내 위치          │      │ ─────────────────── │
│                      │      │ 7770  수원역.지하상가 │
│                      │      │ 3정거장 전 · 평일     │
│┌────────────────────┐│      │ 07:30~08:30   [ON]   │
││ 수원역.지하상가13번 ││      │ ─────────────────── │
││ 2007  3분 · 2번째전 ││      │ 1007  ...             │
││ 1007  1분 · 2번째전 ││      │                      │
││   [알림 만들기]     ││      │                      │
│└────────────────────┘│      │                      │
│  [지도]    [내 알림]  │      │  [지도]    [내 알림]  │
└──────────────────────┘      └──────────────────────┘
```

- **지도:** 처음에는 내 위치를 가운데에 두고, 반경 약 2km가 보이는 줌 레벨로 열어요. 지도를 옮기거나 확대·축소가 끝나면(`idle` 이벤트) 화면 영역(bbox) 안의 정류장을 다시 불러와요. 마커가 많으면 클러스터러로 묶어요. 너무 넓게 축소하면 정류장 대신 "확대해 주세요"를 보여줘요.
- 위치 권한을 거부하면 수원역 근처처럼 정해 둔 위치에서 시작하고, 정류장 이름 검색을 쓸 수 있게 해요.
- **정류장 바텀시트:** 도착정보 API 결과를 노선별로 보여줘요 (버스 번호, 몇 분 후, 몇 번째 전, 남은 좌석). 열려 있는 동안 30초마다 새로고침하고, 닫으면 멈춰요.
- **알림 만들기:** 버스를 고르고 → 3정거장 / 5정거장 중 하나 → 요일(기본 월~금) → 시작, 끝 시각 → 저장.
- 처음 로그인할 때 "카카오톡 나와의 채팅 알림을 켜 두세요" 안내를 보여줘요.

### 7.3 우리 서버 API (Next.js Route Handlers)

| 경로 | 설명 |
|---|---|
| `GET /api/auth/kakao` → `GET /api/auth/kakao/callback` | 카카오 로그인, 토큰 저장, 세션 쿠키 발급 |
| `POST /api/auth/logout` | 세션 쿠키 삭제 |
| `GET /api/stations?bbox=minX,minY,maxX,maxY` | DB에서 영역 안의 정류장 (최대 500개) |
| `GET /api/stations/search?q=` | DB에서 정류장 이름 검색 |
| `GET /api/stations/:id/arrivals` | 경기도 도착정보 API 중계 (서버에서 20초 캐시) |
| `GET/POST /api/alerts`, `PATCH/DELETE /api/alerts/:id` | 내 알림 목록, 생성, 켜기/끄기, 삭제 (로그인한 본인 것만) |

- 세션은 사용자 id를 서명한 httpOnly 쿠키예요.
- 정류장 화면에서 도착정보를 부르는 것도 하루 1,000건 한도를 같이 써요. 그래서 서버 캐시를 두고, 한도 계산(7.6)에 포함해요.

### 7.4 DB

```sql
create extension if not exists postgis;

create table users (
  id bigserial primary key,
  kakao_id bigint unique not null,
  nickname text,
  access_token_enc text not null,
  refresh_token_enc text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  kakao_status text not null default 'ok',   -- 'ok' | 'reauth' (토큰 갱신 실패 시)
  created_at timestamptz not null default now()
);

create table stations (
  id bigint primary key,                       -- 경기도 stationId
  name text not null,
  mobile_no text,
  geom geography(point, 4326) not null
);
create index on stations using gist (geom);

create table alerts (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  station_id bigint not null references stations(id),
  station_name text not null,
  route_id bigint not null,
  route_name text not null,
  sta_order int not null,
  threshold smallint not null check (threshold in (3, 5)),
  days smallint not null,                      -- 비트마스크: 월=1, 화=2, ... 일=64
  start_time time not null,
  end_time time not null,                      -- start < end, 자정을 넘는 구간은 1차에서 막음
  active boolean not null default true,
  last_notified_on date                        -- KST 날짜, 하루 1번 보장
);

create table station_polls (                   -- 정류장별 다음 확인 시각
  station_id bigint primary key,
  next_check_at timestamptz not null
);

create table api_usage (                       -- 하루 호출 수 (KST 날짜 기준)
  day date not null,
  api text not null,
  calls int not null default 0,
  primary key (day, api)
);
```

- 카카오 토큰은 **AES-GCM으로 암호화해서** 저장해요 (키는 환경변수 `TOKEN_ENC_KEY`).

### 7.5 핵심 로직: 알림 판단 (Worker)

매분 실행할 때:

1. KST 기준으로 지금 요일과 시각을 구해요.
2. 이번에 확인할 알림을 골라요: `active`이고, 오늘 요일 비트가 켜져 있고, 지금 시각이 `start_time`~`end_time` 안에 있고, 오늘 아직 알림을 보내지 않은 것.
3. 이 알림들을 정류장별로 묶고, `station_polls.next_check_at <= now`인 정류장만 남겨요 (처음 보는 정류장은 바로 확인).
4. 정류장마다 도착정보 API를 **1번** 불러요. 한 번 실행할 때 최대 40개 정류장까지만 처리해요 (외부 호출 50회 한도에서 카카오 발송 몫을 남김).
5. 알림마다 해당 `routeId` 항목을 찾아서 판단해요:
   - `locationNo1`이 숫자이고 **`<= threshold`이면 알림 대상**이에요. `==`로 비교하지 않는 이유는, 확인 간격 사이에 버스가 기준을 지나쳐도 놓치지 않기 위해서예요.
   - 단, `locationNo1`이 1 이하이고 `predictTimeSec1`가 60초 미만이면 이미 늦었으니, 2번째 버스(`locationNo2`)로 같은 판단을 해요.
   - 보낼 메시지 예: `🚌 7770번이 3정거장 전이에요 (약 4분 후 · 남은좌석 12) — 수원역.지하상가13번출구`
   - 보낸 뒤 `last_notified_on = 오늘(KST)`로 저장해요. 카카오 발송이 실패하면 저장하지 않아서 다음 확인 때 다시 시도해요.
6. 정류장의 다음 확인 시각을 정해요. 그 정류장에서 **아직 보내지 않은 알림들** 중 가장 짧은 간격을 써요. 남은 알림이 없으면 행을 지워요:

| 남은 정거장 − 기준 정거장 수 | 다음 확인 |
|---|---|
| 1~3 | 1분 뒤 |
| 4~8 | 2분 뒤 |
| 9 이상 | 4분 뒤 |
| 오는 버스 없음 (`""`) | 5분 뒤 |

이 판단(5)과 간격 계산(6)은 **DB와 네트워크에 의존하지 않는 순수 함수**로 만들어서 `lib/alert-logic.ts`에 두고, 단위 테스트를 붙여요. Worker와 Next.js가 같은 파일을 import해요.

### 7.6 한도 지키기

- API를 부를 때마다 `api_usage`의 오늘 값을 1 올려요.
- 경기도 도착정보 호출이 **900건에 이르면** 정류장 화면의 실시간 조회를 막고("오늘 조회 한도에 거의 다 왔어요"), 남은 100건은 Worker 알림용으로만 써요. **980건에 이르면** Worker도 멈춰요.
- 대략적인 예산: 알림 1개 × 시간대 1시간 × 평균 3분 간격 ≈ 하루 20회. 이 기준이면 알림 30개 정도까지 감당해요. 부족해지면 운영계정을 신청해요.

### 7.7 카카오 연동

- 동의항목: 프로필 닉네임(선택), **카카오톡 메시지 전송 `talk_message`(필수로 요청)**
- 로그인 콜백에서 토큰을 받아 암호화해서 저장해요.
- 메시지를 보내기 전에 액세스 토큰이 10분 안에 만료되면 리프레시해요. 응답에 새 리프레시 토큰이 있으면 그것도 교체해요.
- 리프레시에 실패하면 `kakao_status='reauth'`로 바꾸고, 그 사용자의 알림 처리는 건너뛰어요. 웹에 들어오면 "카카오 다시 로그인" 배너를 보여줘요.
- 메시지 템플릿은 text 타입이고, 링크에는 카카오 앱에 등록한 Vercel 도메인의 `/alerts`를 넣어요.

### 7.8 정류장 데이터 넣기 (한 번만 실행하는 스크립트)

- `scripts/import-stations.ts`: TAGO `getSttnNoList`로 경기도 도시코드(31xxx)를 돌며 페이지 단위로 받아요. `nodeid`에서 `GGB`를 떼서 `id`로, `gpslati/gpslong`을 `geom`으로 넣어요. upsert 방식이라 다시 돌려도 괜찮아요.
- 경기도 도시코드 목록은 TAGO `getCtyCodeList`로 받아요.

### 7.9 환경변수

| 이름 | 쓰는 곳 |
|---|---|
| `DATA_GO_KR_SERVICE_KEY` | Next.js, Worker, 스크립트 (이미 `.env`에 있음) |
| `DATABASE_URL` | Next.js, Worker, 스크립트 (Neon) |
| `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET` | Next.js(로그인), Worker(토큰 갱신) |
| `NEXT_PUBLIC_KAKAO_JS_KEY` | 브라우저 지도 (카카오 앱에 도메인 등록 필요) |
| `SESSION_SECRET`, `TOKEN_ENC_KEY` | 세션 서명, 토큰 암호화 |

### 7.10 폴더 구조

```
/app            Next.js 화면과 API
/lib            alert-logic.ts(순수 함수), gbis.ts(경기도 API 호출), kakao.ts, db.ts, crypto.ts
/worker         Cloudflare Worker (wrangler.toml, cron "* * * * *")
/scripts        import-stations.ts
/db             schema.sql
```

## 8. 사용자가 미리 해야 하는 것

- **카카오 디벨로퍼스 앱 만들기:** 카카오 로그인 켜기, Redirect URI 등록(`http://localhost:3000/api/auth/kakao/callback`과 Vercel 주소), 웹 플랫폼 도메인 등록(지도용), `talk_message` 동의항목 설정, 키를 `.env`에 넣기
- **Neon 프로젝트 만들기**와 `DATABASE_URL`을 `.env`에 넣기
- **Cloudflare 계정**과 `wrangler login` (Worker를 배포할 때)
- **Vercel 계정**과 프로젝트 연결 (배포할 때)

## 9. 확인 순서와 테스트

1. **가장 먼저 카카오 나에게 보내기를 실제 휴대폰으로 테스트해요.** 알림이 뜨지 않으면 이 설계의 알림 방식 자체를 다시 정해야 하기 때문이에요.
2. `lib/alert-logic.ts` 단위 테스트: 기준 이하 판단, 빈 값 `""` 처리, 이미 늦은 버스는 2번째 버스로 넘기기, 이미 보낸 알림 건너뛰기, KST 요일과 시간대 경계, 간격 표
3. 실제 사용 테스트: 알림 하나를 만들어 두고 정류장에서 기다리며, 알림이 온 시점과 실제 버스 도착 시점을 기록해요.

## 10. 설계자(Claude)가 정한 값 (바꿔도 됨)

- 확인 간격 표(1/2/4/5분), 한 번 실행할 때 최대 40개 정류장
- 한도 보호 기준 900건 / 980건
- 정류장 화면 도착정보 서버 캐시 20초, 바텀시트 새로고침 30초
- 위치 권한을 거부하면 수원역 근처에서 시작
- 자정을 넘는 시간대는 1차에서 막음
- 로그인은 카카오만, 세션은 서명 쿠키

## 11. 빌더에게 맡기는 것

- 구체적인 UI 컴포넌트, 스타일링 방법, 아이콘
- 세션 쿠키 구현 방식 (작은 서명 라이브러리 정도면 충분해요)
- DB 접근 방식 (Neon serverless 드라이버로 SQL을 직접 써도 되고, 가벼운 ORM을 써도 돼요)
- 지도에서 정류장 대신 "확대해 주세요"를 보여줄 줌 레벨 기준

## 12. 서울 확장 (2026-11-14 추가, 사용자 승인)

**왜:** 경기도만으로는 서울로 출퇴근하는 사용자가 쓸 수 없어서요.

**확인된 사실 (실제 호출):**
- 서울 도착정보 `http://ws.bus.go.kr/api/rest/stationinfo/getStationByUid?arsId=…&resultType=json` → 정류장의 모든 노선. 서울 버스뿐 아니라 **경기(routeType 8)와 인천(7) 버스도 포함**돼요.
- 남은 정거장은 `arrmsg1`의 `[N번째 전]`(= `staOrd − sectOrd1`). `곧 도착` → 1, `운행종료`/`출발대기`처럼 숫자가 없으면 → 없음. 예상 시간은 `traTime1`(초). 좌석과 차량번호는 없어요.
- `msgHeader.headerCd`가 "0"이면 정상이에요. `repTm` 필드에는 오래된 날짜가 찍혀 있어서 쓰지 않아요.
- 정류장 위치: `getStationByPos`(반경 최대 2,000m)로 서울을 격자로 훑어서 받아요(약 170회, 1회성). TAGO에는 서울이 없어요.
- 같은 정류장이 서울과 경기 데이터에 둘 다 있을 수 있어요. 그래서 정류장 키는 `(region, id)`예요.

**결정:**
- `region`: `'gg' | 'seoul'`. `stations`, `alerts`, `station_polls`의 키에 포함해요.
- 서울 정류장의 `mobile_no` = `arsId`예요(표지판 번호이면서 도착정보 조회 키).
- 서울 정류장과 30m 안에서 겹치는 경기 정류장은 `hidden = true`로 숨겨요. 서울 API가 경기 버스까지 주기 때문이에요.
- `(미정차)` 정류장은 지도와 검색에서 빼요.
- 하루 한도는 API별로 따로 계산해요(`gbis_arrival`, `seoul_arrival`, 각각 900 / 980 기준).
- 알림 판단 로직(`lib/alert-logic.ts`)은 바꾸지 않아요. 서울 응답을 같은 `Arrival` 형식으로 바꿔서 넘겨요.
