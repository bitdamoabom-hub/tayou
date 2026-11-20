# 알림 탭 새로 만들기: 받은 알림을 한눈에

상태: 1~4단계 구현 (11-20). 운영 DB 033 적용함(외래키 없이, 아래 참고). main 배포. **Worker 배포는 사용자가** (`cd worker && npx wrangler deploy`):
배포 전까지는 기록이 쌓이지 않아 피드가 비어 있다. 결정 4가지 모두 사용자가 정함(11-20).
- DB 033: Supabase 커넥터 역할(postgres)은 tayou_app 소유의 users를 참조할 수 없어 외래키 없이 만들고, tayou_app에 정책·권한을 줌.
  탈퇴 시 app/api/me DELETE가 직접 지움.

참고 디자인: 사용자가 보낸 시안 (밤하늘 헤더 + "출근길을 알아서 챙겨 드려요", "모든 알림을 한눈에" 카드와 [알림 설정],
전체·지하철·버스·즐겨찾기 필터, 받은 알림 카드 목록 "지하철 4호선 도착 안내 / 당고개행 열차가 2분 후 도착합니다 / 서울역 · 21:20 / 지금").

## 지금 상태

- `/alerts`는 **등록한 알림 설정 목록**이다: 출퇴근 루틴(RoutineHero, RoutineSets), 휴대폰 알림 켜기(PushButton), 휴가 모드,
  버스 알림 카드, 지하철 알림 카드(켜기 스위치·삭제). 받은 알림을 보는 곳은 없다.
- 시안은 **받은 알림 피드**다("지금", "2분 전"). 이걸 만들려면 보낸 알림 기록이 있어야 하는데, **DB에 기록이 없다**
  (`subway_notice_sends`만 공지 중복 방지용으로 있음).
- 알림을 보내는 곳은 Worker의 `pushAll` 호출 5곳이다.

| 파일 | 보내는 알림 | 분류 |
|---|---|---|
| `worker/src/index.ts:197` | 버스 도착(정기·한 번만), 막차, 놓쳤어요(again) | 버스 · 루틴이면 출퇴근 |
| `worker/src/subway.ts:107` | 지하철 도착·막차·첫차 | 지하철 · 루틴이면 출퇴근 |
| `worker/src/subway.ts:160` | 지하철 하차 알림(탔어요) | 지하철 · 하차 |
| `worker/src/bus-ride.ts:50` | 버스 하차 알림(탔어요) | 버스 · 하차 |
| `worker/src/notice.ts:85` | 지하철 운행 공지(지연·운행 중단) | 지하철 · 공지 |

출퇴근 루틴 알림은 `alerts.routine` / `subway_alerts.routine`이 true인 보통 알림이라, 보낼 때 이 값만 같이 남기면 분류된다.

## 만들 것

### 화면 구조

```
/alerts            받은 알림 (새로 만듦, 시안 화면)
/alerts/settings   알림 설정 (지금 /alerts 내용을 옮김 + 정리)
```

**/alerts (받은 알림)**
1. 헤더: 홈·지하철에 이미 있는 밤하늘 헤더(`lib/sky-scene.ts`, 시간·날씨 따라 바뀜)를 다시 쓴다. 시안의 남산타워·스카이라인과 같은 계열이라
   새 그림을 만들지 않는다. 문구 "알림 / 출근길을 알아서 챙겨 드려요 / 타유가 전하는 모든 대중교통 알림을 확인해 보세요".
2. **다음 출퇴근 알림 카드** (사용자 결정 11-20: A안 + C안 출퇴근 카드, 목업 `docs/design/alerts-feed.html` 아래쪽):
   헤더에 걸친 보라 카드. "다음 출퇴근 알림 · 퇴근 / 버스 6716번 21:23 / 정류장 · N분 전에 알려 드려요", 출근·퇴근 두 칸,
   [알림 설정 ›], 맨 아래 "켜진 알림 · 버스 2 · 지하철 1 · 출퇴근 2". 루틴이 없으면 이 자리에 아래 요약 카드.
   헤더 문구: **"기다리지 말고, 알림 받고 나가요" / "도착할 때쯤 딱 맞춰 알려 드릴게요"** (목업 문구 2, 사용자 결정 11-20).
   "모든 알림을 한눈에" 카드 (루틴이 없을 때): 켜진 알림 수 요약(예: "버스 2 · 지하철 1 · 출퇴근 1개 켜져 있어요") + [알림 설정 ›] → `/alerts/settings`.
   휴대폰 알림이 꺼져 있으면 이 카드가 "휴대폰 알림을 켜 주세요"로 바뀐다(PushButton). 휴가 중이면 "○월 ○일까지 쉬는 중".
3. 필터 칩: 전체 · 지하철 · 버스 · 출퇴근 (즐겨찾기 필터는 안 만듦). 출퇴근 = 루틴처럼 규칙적인 알림.
4. 받은 알림 카드 목록 (아직 안 봤거나 본 지 30분 안 된 것, 최신순):
   - 왼쪽 아이콘: 지하철(파랑)·버스(초록)·출퇴근·하차·공지 아이콘, 안 읽었으면 점.
   - 제목: "지하철 4호선 도착 안내", "버스 146번 도착 안내", "출근 루틴 · 버스 146번", "하차 알림", "4호선 운행 공지".
   - 본문: 보낸 푸시 본문 그대로.
   - 아래 줄: 장소 · 보낸 시각(21:20).
   - 오른쪽: "지금"(1분 안) / "N분 전" / "N시간 전" 알약, ›. 누르면 푸시와 같은 화면(url)으로 간다.
   - 안 읽은 카드는 시안 첫 카드처럼 배경을 살짝 칠한다.
   - 색: 앱 강조색(청록 `--accent`)은 그대로. 분류 색만 더한다: 지하철 파랑, 버스 초록, 출퇴근 보라(시안 느낌), 하차 주황, 공지 빨강.
     다크·라이트 둘 다 토큰으로(`--cat-subway` 등).
5. 빈 상태: "새로 받은 알림이 없어요" + 켜진 알림 요약 + [알림 만들기] → 설정.
6. 로그인 전: 지금처럼 로그인 안내(디자인만 새로).

**/alerts/settings (알림 설정)**: 지금 화면의 기능을 그대로 옮기고 분류만 정리한다.
- 출퇴근 루틴 (RoutineHero, RoutineSets, 루틴 만들기)
- 버스 알림 / 지하철 알림 (켜기 스위치, 삭제 + 되돌리기)
- 휴대폰 알림 켜기, 휴가 모드
- 하차 알림(탔어요)은 진행 중일 때만 맨 위 배너로 (지금 BusRideBanner·지하철 ride 배너 재사용)

### 데이터: 보낸 알림 기록

`db/033-notifications.sql`
```sql
create table if not exists notifications (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,  -- 탈퇴하면 같이 지워짐
  sent_at timestamptz not null default now(),
  mode text not null check (mode in ('bus', 'subway')),
  kind text not null check (kind in ('arrival', 'once', 'last', 'first', 'missed', 'ride', 'notice')),
  routine boolean not null default false,
  title text not null, body text not null, url text not null,
  place text,                       -- 정류장·역 이름 (카드 아래 줄)
  read_at timestamptz
);
create index if not exists notifications_user_idx on notifications (user_id, sent_at desc);
alter table notifications enable row level security;   -- 다른 테이블처럼 서버(service)만 읽고 씀
```
- 보관: **본 뒤 30분** (사용자 결정 11-20). 설정한 알림(alerts, subway_alerts, routines)은 지금처럼 사용자가 지울 때까지 그대로다.
  - "본 시각" = `read_at`: 피드를 열어 그 알림이 목록에 보이면 기록(`POST /api/notifications/read`).
  - 안 본 알림은 볼 때까지 남는다. 안전장치: 안 봤어도 **24시간** 지나면 지움(앱을 오래 안 여는 사람의 기록이 쌓이지 않게. 사용자에게 알림, 바꿀 수 있음).
  - API는 `(read_at is null and sent_at > now() - interval '24 hours') or read_at > now() - interval '30 minutes'`만 돌려준다
    (실제 삭제가 늦어도 화면엔 안 보임).
  - Worker가 10분에 한 번 `delete from notifications where read_at < now() - interval '30 minutes' or sent_at < now() - interval '24 hours'` (쿼리 1번).
  - 탈퇴하면 같이 지워짐. 지우기 버튼은 만들지 않는다.
- 기록은 **보내기에 성공한 것(pushAll이 true)만**.

### Worker: 보낼 때 같이 남기기

- `lib/notifications.ts`에 `NotificationLog` 타입과 `logRows(sql, logs)`를 둔다: 한 번의 실행에서 보낸 것을 모아 **insert 한 번**
  (`unnest` 배열로 여러 줄). Worker는 실행당 subrequest 한도(SUBREQUESTS)가 있어서 알림마다 insert하면 안 된다.
- 5곳 각각: 보낸 뒤 `logs.push({ userId, mode, kind, routine, title, body, url, place })`, 실행 끝에 `logRows` 한 번.
  예산 계산(`b.used`, `used`)에 +1을 더한다. 기록 insert가 실패해도 알림 발송·"보냄" 기록에는 영향이 없게 try/catch.

### API

- `GET /api/notifications?mode=bus|subway|routine&before=<id>` → 최신 30개씩, `{ items, more }`.
- `POST /api/notifications/read` → 내 안 읽은 알림을 모두 읽음으로(피드를 열어 목록이 보이면 호출). 여기서부터 30분.
- 안 읽은 개수는 **새 API를 만들지 않고** 페이지마다 한 번 부르는 `/api/community/me` 응답에 `unread`를 더한다(동네 탭 점과 같은 방식).
  탭바 "알림" 점을 위해 요청이 늘지 않게.

### 코드 구조 (기능 단위 폴더, 작은 컴포넌트)

```
lib/notifications.ts          순수 로직: 분류(category), 제목 만들기, "지금/N분 전/N시간 전", 필터
lib/notifications-server.ts   목록·읽음·안읽음 개수 SQL, logRows
app/api/notifications/…       위 API 3개
app/alerts/page.tsx           받은 알림 (페이지: 데이터 불러오기만)
app/alerts/settings/page.tsx  알림 설정 (지금 page.tsx 내용을 옮김)
components/alerts/
  AlertsHero.tsx              헤더 (밤하늘 장면 재사용)
  AlertsSummaryCard.tsx       "모든 알림을 한눈에" + 알림 설정 버튼
  FilterChips.tsx             전체·지하철·버스·출퇴근 (다른 화면에서도 쓸 수 있게 일반 칩)
  NotificationItem.tsx        카드 한 장 (아이콘·제목·본문·장소·시각·알약)
  NotificationFeed.tsx        목록 + 더 보기 + 빈 상태
  AlertRow.tsx                설정 화면의 버스·지하철 알림 카드 한 장 (지금 두 번 반복되는 마크업을 하나로)
```

## 단계

1. **기록 쌓기** (화면 변화 없음): DB 033 → Worker 5곳 기록 → API. 테스트: `logRows`가 insert 1번, 분류 표,
   읽음 처리, 본 지 30분·안 본 지 24시간 지난 기록이 안 보이고 지워지는지, 다른 사람 알림이 안 보이는지. **운영 DB 적용과 Worker 배포는 사용자 승인 후.**
2. **설정 화면 옮기기**: `/alerts/settings`로 지금 기능을 그대로 옮기고 `AlertRow`로 중복 정리. 동작은 바꾸지 않는다.
3. **받은 알림 화면**: 헤더·요약 카드·필터·피드. 폰 크기·다크/라이트 스크린샷 확인.
4. **안 읽은 점**: 탭바 점, 피드 열면 읽음.

1단계를 먼저 배포해 두면 3단계 배포 때 아직 안 본 알림이 이미 보인다.

## 결정 (11-20)

1. 화면: 시안대로. `/alerts` = 받은 알림 피드, 설정은 [알림 설정] → `/alerts/settings`.
2. 필터: 즐겨찾기 없음. 전체 · 지하철 · 버스 · 출퇴근.
3. 색: 앱 청록 유지 + 분류 색(위 "받은 알림 카드").
4. 보관: 받은 알림은 본 뒤 30분이 지나면 삭제(안 봤으면 24시간 뒤). 설정한 알림은 지금처럼 사용자가 지울 때까지.

## 사용량·비용 (11-20 확인)

- 푸시 발송 수는 그대로(새 알림을 보내지 않음). 공공 API 호출도 그대로.
- Vercel 함수: 알림 탭을 열 때 +2회(목록, 읽음). 출퇴근 카드는 이미 부르는 `/api/routines/sets`로 계산, 점은 기존 요청에 붙임.
- Worker → DB(Hyperdrive): 알림을 보낸 실행마다 insert 1회 + 10분마다 정리 1회(하루 144회). 무료 플랜 한도 하루 100,000 쿼리.
- DB 용량: 기록이 30분~24시간이면 지워져서 거의 0.

## 주의

- 개인정보: 언제 어디 정류장 알림을 받았는지가 잠깐 남는다. 처리방침에 "받은 알림 기록은 확인 후 30분(확인하지 않으면 24시간) 뒤 자동 삭제" 문구 추가, 탈퇴 시 삭제(cascade).
- 시안의 "당고개행"은 지금 역 이름이 "불암산"이다. 문구는 실제 푸시 본문을 쓰므로 그대로 맞게 나온다.
- 공지(notice)는 한 번에 여러 사람에게 가므로 기록 줄이 그만큼 생긴다. 하루 최대량은 지금 공지 발송 수와 같다.
