# 빠른 하차·환승 칸 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 지하철 역 화면에 "🚪 빠른 하차·환승" 접이식 카드를 띄워, 내릴 역의 출구·환승 통로에 가장 가까운 칸·문 번호를 보여 준다.

**Architecture:** 데이터는 바뀌는 일이 드물어 실시간 호출 없이 DB에 넣어 둔다. 서울교통공사 빠른하차정보(API)와 국토부 빠른 환승 정보(CSV, 연 1회 갱신)를 가져오기 스크립트로 `fast_exits`·`fast_transfers`에 넣고, 역 화면은 `/api/subway/fast?name=`만 부른다.

**Tech Stack:** 막차 계획과 같음. CSV 파싱은 직접(쉼표·따옴표 처리 20줄 이내), 새 의존성 없음.

**Spec:** docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md (§3, §6, §7)

**Independent of:** 막차·도착 알림 계획. 따로 배포 가능.

## Global Constraints
- 빠른하차 API는 승인됨(2026-11-15 확인, 필드는 spec §6-2 표). **남은 막힘:** 국토부 환승 CSV 내려받기는 사용자 허락 후 — 허락 전에는 환승 부분을 빼고 하차만 먼저 출시할 수 있다(`transfers`는 빈 배열).
- 카드는 데이터가 있는 역에서만 보인다. 없으면 아무것도 안 그린다.
- 화면 표기: `{n}-{m}` (칸-문), 예 `3-2`.
- 커밋 메시지 끝: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. 역 이름 불일치: 공공데이터 역명("서울역" vs "서울", 괄호 부역명)이 `subway_stations.name`에 붙는지. 못 붙은 것은 스크립트가 출력.
2. 방향: 같은 역이라도 방면별로 칸이 다르다. 하차는 `drtnInfo`(= 우리 heading), 환승은 CSV 종착역명이라 묶음 기준이 다르다.
3. 2호선: API가 내선/외선 대신 상행/하행을 쓴다. updn으로 맞추지 말고 방면 이름으로만 맞추는지.
4. 재가져오기: 테이블을 통째로 비우고 다시 넣는다(트랜잭션). 도중 실패하면 예전 데이터가 남는다.
5. 데이터 없는 노선(코레일 일부, 경전철): 카드 숨김.

---

### Task 1: 데이터 확인 (사용자 작업 + 기록)
- [x] 빠른하차 활용신청 승인, 실제 필드 확인 → spec §6-2 표 (2026-11-15).
- [ ] 사용자 허락 후: 국토부 `철도역 빠른 환승 정보` CSV(fileData 15151816)를 스크래치패드에 받아 첫 20줄 확인, spec §6-2에 기록.

### Task 2: 파서와 테이블

**Files:**
- Create: `lib/fast-info.ts`, `db/011-fast-info.sql`
- Test: `tests/fast-info.test.ts`

**Interfaces:**
- Produces:
  - 테이블 `fast_exits(name text FK subway_stations on delete cascade, line text, toward text, facility text check in ('엘리베이터','에스컬레이터','계단'), car smallint, door smallint)`, `fast_transfers(name, line, toward, to_line, car, door)`; 둘 다 `(name)` 인덱스, RLS on.
  - `parseCsv(text: string): string[][]` — 따옴표·쉼표·CRLF·BOM 처리.
  - `transfersFromCsv(rows: string[][]): FastTransfer[]` — 헤더 이름(철도운영기관명, 노선명, 역명, 종착역명, 환승선, 차량순서, 차량출입문번호)으로 열을 찾는다.
  - `exitsFromApi(items: unknown[]): FastExit[]` — `stnNm`, `lineNm`, `drtnInfo`→toward, `plfmCmgFac`→facility, `qckgffVhclDoorNo` `"8-1"`→car 8·door 1. `NA-NA`나 숫자 아닌 칸은 버리고, 같은 (역, 노선, 방면, 시설, 칸, 문) 중복도 버린다.
  - `type FastExit = { stn: string; line: string; toward: string; facility: '엘리베이터' | '에스컬레이터' | '계단'; car: number; door: number }`, `type FastTransfer = { stn: string; line: string; toward: string; toLine: string; car: number; door: number }`.

- [ ] **Step 1: 실패하는 테스트**: `parseCsv('﻿a,"b,c"\r\n1,2\r\n')` → `[['a','b,c'],['1','2']]`; `exitsFromApi`에 실제 응답 3건(강남 2호선 `역삼`·`8-1`·엘리베이터, `교대`·`3-4`·엘리베이터, 창동 `NA-NA`) → 2건, 첫 건 `{ stn:'강남', line:'2호선', toward:'역삼', facility:'엘리베이터', car:8, door:1 }`. 환승 CSV 픽스처 테스트는 CSV를 받은 뒤 추가.
- [ ] **Step 2:** FAIL 확인. **Step 3:** 구현. **Step 4:** `npm test` PASS.
- [ ] **Step 5: 커밋** `subway: fast exit and transfer parsers`

### Task 3: 가져오기 스크립트

**Files:**
- Create: `scripts/import-fast-info.ts`; Modify: `package.json` (`"import-fast-info": "node --env-file=.env scripts/import-fast-info.ts"`)

- [ ] **Step 1:** CSV 경로 인자는 선택(없으면 환승 테이블은 건드리지 않음). API는 `numOfRows=1000`으로 `totalCount`까지 페이지를 돈다(지금 3페이지). 역 이름은 `matchKey`로 `subway_stations`에 붙이고 `fixMaster`와 같은 별칭(서울→서울역) 적용. 못 붙은 역명 목록 출력. 트랜잭션 안에서 두 테이블 비우고 넣기.
- [ ] **Step 2:** `npx tsc --noEmit -p .`.
- [ ] **Step 3 (사용자 확인 후):** db/011 적용, `npm run import-fast-info -- <csv경로>`. Expected: "하차 N줄, 환승 M줄, 못 붙은 역 K개" — K가 크면 별칭 추가 후 다시.
- [ ] **Step 4: 커밋** `subway: fast exit/transfer import`

### Task 4: API와 카드

**Files:**
- Create: `app/api/subway/fast/route.ts`
- Modify: `components/Subway.tsx`, `app/globals.css`

**Interfaces:**
- Produces: `GET /api/subway/fast?name=` → `{ exits: FastExit[]; transfers: FastTransfer[] }` (stn 제외), `Cache-Control: public, max-age=86400`.

- [ ] **Step 1:** 라우트 작성. 이름 없으면 400.
- [ ] **Step 2:** 역이 바뀔 때 한 번 조회. 둘 다 비면 카드 없음. 있으면 도착 카드들 아래 `<details>` "🚪 빠른 하차·환승": 현재 노선 탭의 노선만, 방면(`toward`)별 묶음, 줄마다 `🛗 엘리베이터 8-1 · ↗ 에스컬레이터 5-3 · 🚶 계단 2-4, 4-3` / `{toLine} 환승 · {car}-{door}`. 묶음 제목 `{toward} 방면으로 가다 이 역에서 내릴 때`.
- [ ] **Step 3:** `npm run build`; 브라우저에서 강남(데이터 있음) 카드가 열리고, 가평(없음)은 카드가 없다. 모바일 375px에서 줄바꿈 확인.
- [ ] **Step 4: 커밋** `subway: fast exit and transfer card`

### Task 5: 갱신 메모
- [ ] memory `bus-alert-project.md`에 "국토부 환승 CSV는 매년 11월 갱신, `npm run import-fast-info` 다시 실행" 한 줄.
