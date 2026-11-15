# 지하철 지연·무정차 알림 계획

**목표:** 서울교통공사 1~8호선에 지연·사고·무정차가 생기면 ① 지하철 역 화면에 배너로 보여 주고 ② 그 노선을 쓰는 사람에게 푸시를 한 번 보낸다. "오늘은 일찍 나가세요"를 알려 주는 기능이라 tayou의 취지("기다리지 말고 알림 오면 나가기")와 맞다.

## 1. 데이터: 서울교통공사_지하철알림정보 (data.go.kr 15144070)
- `GET https://apis.data.go.kr/B553766/ntce/getNtceList?serviceKey=…&dataType=JSON&pageNo=1&numOfRows=100`
- 거르기 인자: `srchStartNoftOcrnYmd` / `srchEndNoftOcrnYmd`(알림 발생일), `lineNm`(호선명), `stnCd`(역코드), `noftSeCd`(알림구분코드).
- 응답 `response.body.items.item[]`:

| 필드 | 뜻 | 쓰임 |
|---|---|---|
| `noftTtl` / `noftCn` | 알림 제목 / 내용 | 배너·푸시 문구 |
| `noftOcrnDt` | 알림 발생 일시 | 중복 판단, 정렬 |
| `lineNmLst` | 대상 호선, 쉼표로 구분 ("2호선,4호선") | 노선 매칭 (`LINES[id].name`과 같은 꼴로 예상) |
| `stnSctnCdLst` | 대상 역 코드, 쉼표로 구분 | 역 매칭 (`subway_lines.station_cd`, 빠른하차 `stnCd` "0222"와 같은 코드로 예상) |
| `upbdnbSe` | 상하행, 쉼표로 구분 | 방면 표시 |
| `xcseSitnBgngDt` / `xcseSitnEndDt` | 이례 상황 시작 / 끝 (`YYYY-MM-DDThh:mm:ss`) | 지금 진행 중인지 판단 |
| `noftSeCd` | 알림구분코드 | 급한 알림만 푸시 (코드 표는 실제 응답으로 확정) |
| `nonstopYn` | 무정차 여부 | 무정차 배너 |

- 1분마다 갱신된다. 트래픽 한도는 활용신청할 때 확인(보통 개발계정 하루 10,000회. 2분마다 부르면 720회).
- **막힌 것:** 지금 키로 부르면 `SERVICE_KEY_IS_NOT_REGISTERED_ERROR`(403)가 난다. **사용자가 data.go.kr에서 이 API를 활용신청해야 한다.** 같은 계정이면 키(`DATA_GO_KR_SERVICE_KEY`)는 그대로고, Worker에도 이미 등록돼 있다.

## 2. 화면
**지하철 역 화면 (`components/Subway.tsx`)**, 역 이름 아래, 도착 카드 위:
```
⚠️ 2호선 지연 · 08:12부터                      ⌄
   신도림~사당 구간 열차 운행이 지연되고 있어요… (펼치면 noftCn 전문)
⛔ 이 역 무정차 통과 중 · 4호선 상행            (이 역 코드가 대상이고 nonstopYn=Y일 때, 빨간 배너)
```
- 이 역이 지나는 노선의 진행 중인 알림만 보여 준다. 끝난 지 30분이 넘은 알림은 숨긴다.
- 노선 탭이 여럿이면 지금 탭의 노선을 먼저 보여 준다.

**내 정보:** `지하철 운행 알림 받기` 켜기/끄기(기본 켜짐). 휴가 모드에도 쉰다.

## 3. 푸시 (누구에게, 언제, 몇 번)
- **대상:** 알림이 걸린 노선에 지하철 알림(막차·도착)이나 지하철 즐겨찾기가 있고, 푸시 구독이 있고, `subway_notice`가 켜져 있고, 휴가 모드가 아닌 사람.
- **급한 것만:** `nonstopYn = 'Y'`이거나, 제목·내용에 `지연|운행 중단|운행 중지|사고|무정차`가 있는 알림. 시간표 변경 같은 공지는 화면 배너에만 띄운다. 실제 데이터를 하루 모은 뒤 `noftSeCd` 코드 표로 바꾼다(5번 0단계).
- **시간:** 05:30~24:00 KST에만. 새벽 공지는 화면에만 나온다.
- **한 번만:** 알림 하나에 사용자당 1회(`subway_notice_sends`). 같은 상황이 고쳐 다시 올라와도(제목·시작 시각이 같으면) 다시 보내지 않는다.
- **하루 최대 3건**(사용자당). `subway_notice_sends`에 `sent_at`을 두고 오늘 보낸 수를 센다.
- 문구: `⚠️ 2호선 지연 · 08:12부터\n{noftCn 앞 60자}`. 누르면 즐겨찾기 역의 지하철 화면이 열린다.

## 4. 구조
```
Worker 지하철 크론 (1분, 이미 있음)
  └ 짝수 분마다 noticeRound: getNtceList(어제~오늘) 1회 → subway_notices upsert → 새로 급해진 알림의 대상 찾기 → 푸시
화면 /api/subway/notices?name=강남 → subway_notices에서 그 역 노선의 진행 중 알림 (Cache 60초)
```
- 화면이 공공 API를 직접 부르지 않는다. 한도는 Worker만 쓰고, 화면은 DB만 읽는다.
- Worker 하위 요청 예산(무료 50): 호출 1 + upsert 1 + 대상 조회 1 + 발송 기록 1 + 기기 수만큼 푸시. 기존 `Budget`을 그대로 쓰고, 남은 예산만큼만 보내고, 못 보낸 사람은 다음 분에 보낸다(발송 기록이 없으니 자동으로 다시 대상이 됨).
- 막차·도착 알림 라운드보다 **뒤에** 돈다. 개인 알림이 먼저다.

## 5. 할 일
0. **(사용자)** data.go.kr에서 `서울교통공사_지하철알림정보` 활용신청. 승인되면 `scripts/sample-subway-notices.ts`로 응답을 한 번 받아 스크래치패드에 저장하고, 필드 꼴(`lineNmLst` 표기, 역 코드, 끝 시각이 빈 값인지, `noftSeCd` 값들)을 이 문서 1번 표에 적는다. 출근 시간대에 한 번 더 받아 실제 지연 알림 모양을 확인한다.
1. **`db/013-subway-notices.sql`**
   - `subway_notices(id text pk, lines text[], stn_codes text[], updn text, title text, body text, kind text, nonstop boolean, starts_at timestamptz, ends_at timestamptz null, noticed_at timestamptz, seen_at timestamptz)`. `id` = `sha1(noftTtl|xcseSitnBgngDt|lineNmLst)` 앞 16자.
   - `subway_notice_sends(notice_id text, user_id bigint, sent_at timestamptz default now(), primary key (notice_id, user_id))`.
   - `alter table users add column if not exists subway_notice boolean not null default true`.
   - RLS on. 7일 지난 알림은 noticeRound가 지운다.
2. **`lib/subway-notice.ts` (테스트 먼저, `tests/subway-notice.test.ts`)**
   - `ntceUrl(key, today, yesterday)`.
   - `noticesFromApi(json): Notice[] | null`: 정상 → 배열, `items`가 비어 있음 → `[]`, 오류 헤더 → `null`. 쉼표 목록은 배열로, 호선명은 `LINES` 이름으로 맞추고 1~8호선 밖은 그대로 둔다.
   - `isUrgent(n)`: 무정차 → true; "지연" 제목 → true; "시간표 변경" → false.
   - `activeAt(n, now)`: 시작 ≤ 지금이고, 지금 < 끝 + 30분. 끝이 없으면 시작 + 3시간을 끝으로 본다.
   - `forStation(notices, stationLines, stationCodes, now)`: 노선이 겹치는 진행 중 알림만, 이 역 무정차를 맨 앞에.
   - `noticeMessage(n)`: 푸시 첫 줄과 본문(60자 자름).
   - 픽스처는 0단계에서 받은 실제 응답으로 만든다.
3. **Worker `worker/src/subway.ts`의 `noticeRound(env, sql, b: Budget)`**: 짝수 분, `DATA_GO_KR_SERVICE_KEY` 있을 때만. 대상 조회는 SQL 한 번:
   `users u` ∩ (`subway_alerts.line_id` ∪ `subway_favorites` 역의 노선) ∩ `push_subscriptions` − `subway_notice_sends`, `u.subway_notice and (paused_until is null or < today)`. 보낸 사람은 `subway_notice_sends`에 한 번에 insert. `scripts/run-worker-once.ts --subway`로 로컬에서 확인.
4. **`app/api/subway/notices/route.ts`**: `GET ?name=` → 그 역의 `subway_lines`(노선·역코드)로 `forStation`. `Cache-Control: public, s-maxage=60`.
5. **화면**: `Subway.tsx`에 `useNotices(name)` + `<NoticeBanner>`(`<details>`, 무정차는 `--danger`, 지연은 `--warn` 토큰. 라이트·다크 둘 다).
6. **내 정보 토글**: `PATCH /api/me`에 `subwayNotice: boolean` 추가(지금은 `pausedUntil`만 받음), 내 정보에 스위치(기존 `.switch`).
7. **확인**: 진행 중인 실제 알림이 있을 때 화면 배너를 캡처한다. 없으면 0단계 픽스처를 DB에 넣고 로컬에서 본 뒤 지운다. 푸시는 내 계정으로, 내 즐겨찾기 노선에 픽스처 알림을 넣어 1회 수신을 확인한다.
8. **배포 (사용자 확인 후)**: db/013 적용 → Worker 배포 → main 푸시.

## 6. 안 하는 것
- 코레일·공항철도·9호선·신분당 등 다른 운영사 노선. 이 API는 서울교통공사 1~8호선만 준다.
- 버스 우회·통제(TOPIS 공지): 따로 계획.
- 알림 구간과 내 역 사이 거리로 거르기: 처음엔 노선 단위로 보낸다. 너무 자주 온다는 말이 나오면 `stn_codes`와 내 역 코드로 좁힌다.
- 지연증명서: 서울교통공사 홈페이지 기능이고 API가 없다.

## 7. 위험
- **너무 많이 오면 꺼 버린다.** 그래서 급한 것만 보내고, 하루 최대 3건(사용자당)으로 제한한다(`subway_notice_sends`를 오늘 날짜로 세서 확인).
- 응답 필드 꼴(호선명 표기, 역 코드 체계)이 예상과 다를 수 있다 → 0단계 실제 응답을 보고 매칭 함수만 고친다.
- 공지가 늦게 올라오거나 끝 시각을 안 채울 수 있다 → 끝 시각이 없으면 시작 후 3시간 지나면 진행 중에서 뺀다.

**크기:** 하루 정도(0단계 승인 대기 제외). 새 의존성 없음. DB 표 2개 + 열 1개, Worker 단계 1개, API 1개, 화면 배너 1개, 토글 1개.
