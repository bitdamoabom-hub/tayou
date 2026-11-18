# 출퇴근 루틴 알림 (구독) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Subscribers make up to 2 commute sets (출근 + 퇴근); each leg owns a "걸어서 N분" alert and switches the home card in its window. The alerts tab shows a sky header with "N분 뒤 나가세요" and a 3-step builder. Everything stays hidden until the launch switch.

**Architecture:** Legs are rows of the existing `routines` table (new columns `set_no`, `leg`, `alert_id`, `subway_alert_id`, `paused_on`); their alerts are ordinary `alerts` / `subway_alerts` rows flagged `routine`, so the Worker needs no change. A new `/api/routines/sets` creates or deletes a set and its alerts in one transaction. The alerts page renders the new layout only when `plansOn()`.

**Tech Stack:** Next.js app routes, postgres.js, node:test, React client components.

**Spec:** docs/superpowers/specs/2026-11-18-routine-alerts-design.md · design: docs/design/alerts-routine.html (A + D)

## Global Constraints

- Paid: 2 sets; basic (regular) alerts 4 **total** across bus + subway, routine alerts not counted. Free: 0 sets; regular 1 bus + 1 subway (unchanged).
- Switch = existing `plansOn()` (Vercel `NEXT_PUBLIC_PLANS_ON`, Worker `PLANS_ON`). Off: alerts tab and old routines exactly as today; `/api/routines/sets` POST refused.
- Production DB: migration 027 is applied only after the user says so. No deploy without approval.
- Labels only ('출근', '퇴근'); no addresses. Every query filters `user_id`.

## Review Focus

- A set whose 퇴근 window overlaps its own 출근 or the other set → 400, nothing inserted.
- Deleting a set deletes its alerts too (no orphan alert keeps firing).
- 오늘만 쉬기 sets `last_notified_on = today` on the set's alerts, so the Worker skips them today only.
- A lapsed subscription: `trim_to_free` turns routine alerts off and keeps one regular alert per mode that is not a routine alert.
- Leave text when the first bus can't be caught: uses the next one; when none is catchable: "이번 건 어려워요".

---

### Task 1: Limits

**Files:** Modify `lib/plan.ts`, `lib/subscription.ts`, `components/PlanCard.tsx`; Test `tests/plan.test.ts`

**Interfaces:** Produces `ROUTINE_SETS: Record<Plan, number> = { free: 0, paid: 2 }`, `PAID_REGULAR = 4`, `regularCount(plan, modeCount, totalCount): number` (paid → total, free → mode).

- [ ] Test: `regularCount('paid', 1, 4) === 4`, `regularCount('free', 1, 4) === 1`; paid message `기본 알림은 4개까지`.
- [ ] Run `node --test tests/plan.test.ts` → FAIL.
- [ ] Implement; `busLimitError` / `subwayLimitError` count `not routine` rows and, for regular, both tables.
- [ ] Run → PASS.

### Task 2: Migration 027

**Files:** Create `db/027-routine-sets.sql`

- [ ] `routines`: `set_no smallint check (set_no in (1,2))`, `leg text check (leg in ('go','back'))`, `alert_id bigint references alerts(id) on delete set null`, `subway_alert_id bigint references subway_alerts(id) on delete set null`, `paused_on date`; unique (user_id, set_no, leg).
- [ ] `alerts.routine`, `subway_alerts.routine` boolean not null default false.
- [ ] `trim_to_free`: routine alerts off; the kept regular alert per mode is `not routine`.

### Task 3: Pure helpers

**Files:** Create `lib/routine-set.ts`; Test `tests/routine-set.test.ts`

**Interfaces:** Produces
- `parseRoutineSet(b): { ok: true; value: { go: Leg; back: Leg | null } } | { ok: false; error }` where `Leg = { kind: 'bus'; alert: AlertInput } | { kind: 'subway'; alert: SubwayAlertInput }` (alert `kind` must be 'arrival', `leadMin` required). Rejects go/back overlap.
- `legTarget(leg): string` (bus `region:stationId`, subway name).
- `leaveLine(secs: number[], walkSec: number): { big: string; sub: string; leaveIn: number | null }`.
- `nextLeg(legs, now: Date, holiday: (date) => boolean): { leg; date: string; startTime: string } | null` (next 7 days, skips paused today and holidays when skipHolidays).

- [ ] Tests for each (overlap rejected, missing leadMin rejected, leave now / later / missed → next, nextLeg skips a holiday).
- [ ] FAIL → implement → PASS.

### Task 4: API

**Files:** Create `app/api/routines/sets/route.ts` (GET, POST), `app/api/routines/sets/[no]/route.ts` (DELETE, PATCH pause); Modify `app/api/routines/route.ts`, `app/api/alerts/route.ts`, `app/api/subway/alerts/route.ts` (return `routine`)

- [ ] POST: switch off → 400; plan → `ROUTINE_SETS`; lock per user; free set_no; overlap with other legs → 400; insert alerts (`routine = true`) then legs, in one transaction.
- [ ] GET: legs with their alert's route/line, walk, `paused_on`.
- [ ] DELETE: legs of that set + their alerts. PATCH `{ pause: true|false }`: `paused_on` and the alerts' `last_notified_on` (today / null).
- [ ] `/api/routines` GET when switch on: only set legs, none for free; POST refused when on.

### Task 5: Screens

**Files:** Create `components/RoutineHero.tsx`, `components/RoutineSets.tsx`, `components/RoutineBuilder.tsx`; Modify `app/alerts/page.tsx`, `components/FavEditSheet.tsx`, `app/globals.css`

- [ ] Alerts page: `plansOn()` → hero (sky, active leg's leave line + 3-line timeline, else next leg) + set cards (오늘만 쉬기, 삭제) or lock card (free) or empty card; then the existing list without routine alerts.
- [ ] Builder in a `Sheet`: 언제 (days chips, times, 공휴일) → 어디서 (bus + subway favorites) → 무엇을 (routes from that stop's arrivals / line + direction from subway arrivals; walk 1–30) → 출근 then 퇴근 (skip) → POST.
- [ ] FavEditSheet hides the old routine section when the switch is on.

### Task 6: Verify

- [ ] `npm test`, `npx tsc --noEmit`.
- [ ] Temp page renders hero / sets / builder with mocked fetch (light + dark, 375 px); delete it.
