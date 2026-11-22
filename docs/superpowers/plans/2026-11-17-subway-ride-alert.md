# 하차 알림 (탄 열차가 목적지 1정거장 전에 오면 알림) — 계획

Status: built 2026-11-18 (db/021 applied to prod, not deployed).

Built as: one ride per user (`subway_rides` keyed by user, row deleted when it fires/cancels/loses/expires). The trigger stop is fixed at creation (`lib/subway-ride.ts` planRide). The "push 탔어요" entry is the arrival push opening `/subway?station=…&ride=<train no>`, which opens the picker (works on iOS too; no notification action buttons). Lines without a position feed refuse rides. 1호선 express (11-18): stops come per service (`lib/subway-express-services.json`), picked by 급행/특급, boarding stop, destination and terminal; when two services still fit (청량리-신창 vs 서울역-신창 between 영등포 and 수원), only stops both make count, so the push comes early rather than late and its text says "곧 …에 도착해요" instead of a count.

## What the user gets

1. Tap **"탔어요"** on a train tile in the station card, **or** on an arrival-alert push (both, user decision 2026-11-17).
2. Pick a destination from the stations ahead on that train's route (only up to where the train ends), and **when to be told** (below).
3. At that point a push says e.g. "다음 역 ○○에서 내리세요". Then the alert ends by itself.
4. While riding, the subway screen shows a banner with the train's progress (the card track / 노선 보기 already draw it) and a cancel button.

v1 scope: one line, no transfers. Login required (push needs a subscription).

## How it works

- **Which train:** the arrival rows carry the train number (`btrainNo`), and it matches the position feed's `trainNo` (checked 2026-11-17 on 4호선: the card minutes come from this match). The ride stores `line, updn, train_no, dest`.
- **Tracking:** the Worker's subway round (every 30 s, `worker/src/subway.ts`) fetches the **position feed once per line that has an active ride**, not once per ride. Every rider on 4호선 shares one call.
- **When to be told (user picks, default 1정거장 전):**
  - **2정거장 전**: the train is at the stop two before the destination.
  - **1정거장 전**: the train is at the stop before the destination.
  - **도착할 때 (당역)**: the train enters or arrives at the destination. The picker says it can be a little late: 30 s rounds plus feed lag.
- **Trigger:** the train is at (진입/도착/출발) the chosen stop, or anything later. "Stop before" means the previous stop *this train* makes. For express trains that's the previous express stop (`lib/subway-express.json`).
  - For 1·2정거장 전: if the run from the chosen stop to the destination is under 90 s (`lib/subway-segments.json`), fire one stop earlier. Otherwise a 30 s round plus the feed's lag could land the push as the doors open.
- **End:** the alert ends when it's sent; when the train is gone from the feed for 5 min (gives "열차 위치를 놓쳤어요, 직접 확인해 주세요" once); or after 3 h. Train numbers repeat daily, so the cap matters.
- **Setup checks:** the destination must be ahead in this direction and at or before the train's terminal. If not: "이 열차는 ○○까지만 가요".

## Usage

| | Today | With ride alerts |
|---|---|---|
| Seoul position API | screens only (counter `seoul_subway_position`, guard 90,000) | + up to 2 calls/min **per line with ≥1 active ride** |
| Push sends | arrival / last-train alerts | + 1 per ride (+1 rare "놓쳤어요") |
| Worker subrequests / round | arrival calls + pushes (budget 1,000) | + lines with rides + pushes: well inside |
| DB | one alert select per round | + one ride select per round, one update per send |
| Vercel | — | create/cancel ride only |

Position calls scale with **lines × time someone is riding**, not with users:

- One ride of 25 min alone on its line: about 50 calls.
- Upper bound: 19 lines × 2 calls/min × 19.5 h of service = **about 44,500/day**, reached only if every line always has a rider.
- 20 rides/day (testing): under 1,000/day.
- 300 rides/day: main lines busy during commutes, about 5,000–10,000/day.
- 3,000 rides/day: close to the upper bound, 35,000–45,000/day.

Use a separate counter, `seoul_subway_position_alert` with its own guard (e.g. 60,000), so people browsing 노선 보기 can't use up the riders' quota. The key (7855…) is approved for positions. Re-check its real daily limit before building.

Push is free (web push / FCM). The Android app sends through FCM at launch.

**At launch:** `live/` already polls every line every 5 s. Ride checks move there: 0 extra API calls, and the trigger lag drops from 30 s to about 5 s (docs/PROJECT_SUMMARY.md 8장).

## Worst-case lag

feed lag (Korail stretches can stay on 도착 without 출발) + up to 30 s Worker round + push delivery (a few seconds). That's why the trigger fires one stop earlier on short runs.

## Build pieces

1. `db/021-subway-rides.sql`: `subway_rides(id, user_id, line_id, updn, train_no, dest, board, before smallint /* 2, 1, 0 = 당역 */, created_at, notified_at, expires_at)`.
2. `lib/subway-ride.ts` (pure, tested): stops ahead for a train (graph + express), `triggerStop(...)`, `rideDecision(row, train | undefined, now)` → notify / wait / lost / expire.
3. `app/api/subway/rides` (POST create with the setup checks, DELETE cancel, GET mine) + input validation like `lib/subway-alert-input.ts`.
4. Worker: `rideRound` inside `subwayRound`. Group rides by line, one position fetch per line (`parsePositions` from `lib/subway-live.ts`), decide, send, mark.
5. UI: a "탔어요" button on the arrival tiles, a sheet to pick the destination and when (2정거장 전 / 1정거장 전 / 도착할 때), a riding banner with cancel.
   Push: arrival-alert pushes carry the train number and get a "탔어요" action (everyone, unlike paid-only 놓쳤어요). It opens `/subway?station=…&ride=<train_no>` with the picker open. iOS web push has no action buttons, so tapping the notification itself opens the same screen.
6. Limits: `lib/plan.ts` gets a class `ride`: free 1, paid 1. You can only ride one train at a time, so a free user gets 2 subway alerts: one for boarding (regular arrival) and one for getting off.
7. Security review before shipping (ownership on DELETE, train_no/dest validation, rate limit on create).

## Decisions (user, 2026-11-17)

- Starts from both the "탔어요" tile button and a "탔어요" action on arrival-alert pushes.
- Free subway alerts go from 1 to 2: one arrival alert for boarding plus one 하차 alert.
- The user picks when to be told: 2정거장 전, 1정거장 전 or 도착할 때 (당역).

## Still to check before building

- The position key's real daily limit (memory says Seoul keys are unlimited since 2026-11-16; confirm on 열린데이터광장).
