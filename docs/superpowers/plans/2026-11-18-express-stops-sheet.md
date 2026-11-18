# 급행 정차역 시트 Implementation Plan

상태: 만듦(2026-11-18, 배포 전). DB 변경 없음.

만들면서 정한 것: worktree 없이 android-app에서 바로 작업(커밋 안 된 하차 알림 작업 위에 얹음). 접힌 구간에 "열차마다 다름" 역이 숨을 수 있음(안내 문구는 항상 보임). 오래된 캐시 응답에 `unsure`가 없어도 깨지지 않게 처리. 확인: 영등포 하행 천안행 급행(신도림·구로·가산디지털단지·금정 "열차마다 다름"), 신도림 동인천행 특급(구로·부천·송내·부평·주안·동인천), 경의중앙 가좌 상행 문산행(수색 등 8개 "열차마다 다름"), 실제 영등포 상행 용산행 급행(신길·대방·노량진·용산), 모바일 폭·다크 모드.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 역 화면의 급행·특급 열차 칸에서 "급행 ›"를 누르면, 그 열차가 이 역부터 종착역까지 서는 역이 시트로 나오고 거기서 하차 알림을 켤 수 있다.

**Architecture:** 하차 알림의 `stopsAhead`(lib/subway-ride.ts)가 역마다 "확실히 선다/열차마다 다름"을 함께 돌려주게 바꾸고, `/api/subway/ride-stops`가 그걸 내보낸다. 새 `ExpressStopsSheet`가 그 API를 읽어 시안대로 그린다. 경의중앙도 노선별 정차역(`lib/subway-express-services.json`)에 넣는다.

**Tech Stack:** Next.js route + React client component, node:test, 기존 `Sheet`·`RideSheet`.

**Spec:** docs/superpowers/specs/2026-11-18-express-stops-sheet-design.md

## Global Constraints

- 무료 기능, 로그인 없이 보기. "이 열차로 하차 알림"만 로그인 필요(기존 `onRide`), `POSITION_LINES`에 없는 노선은 그 버튼 숨김.
- 버튼은 급행 목록이 있는 노선(`isExpressStop(expressJson, lineId, name) !== null`)의 `isExpressKind(t.kind)` 열차에만. ITX·일반은 지금처럼 글자만.
- 확실하지 않은 역은 "열차마다 다름"으로 표시. 지나칠 수도 있는 역을 확실하다고 보여 주지 않는다.
- 10개 역 이하면 다 보이고, 넘으면 앞 5개 · "⋮ N개 역 더 보기"(누르면 펼침) · 마지막 2개.
- 운영 DB 변경 없음. 배포는 사용자가 "배포해줘" 할 때만.

## Review Focus

1. 타는 역이 어느 노선 목록에도 없을 때(1호선 소요산 등): 같은 종류 노선 전체를 후보로 보고, 모두가 서지 않는 역은 "열차마다 다름". — Task 1 테스트.
2. 노선이 둘 다 맞을 때(영등포 → 신창행 급행: 청량리-신창·서울역-신창): 한쪽만 서는 역은 "열차마다 다름", 둘 다 서는 역은 확실. — Task 1 테스트.
3. 그래프가 길을 모를 때(행선지 이름이 그래프에 없음): 시트는 "이 열차가 서는 역을 찾지 못했어요." — Task 3 화면 확인.
4. 특급 열차: `special=1`로 물어서 특급 정차역만 나와야 함(신도림 → 동인천행 특급: 구로·부천·송내·부평·주안·동인천). — Task 3 확인.
5. 경의중앙 갈래(문산-용문 / 문산-서울역): 행선지로 갈래가 갈리고, 공통 구간에서 두 노선이 다르게 서는 역은 "열차마다 다름". — Task 2 데이터 출력 확인.

---

### Task 1: `stopsAhead`가 역마다 확실한지 알려 주기

**Files:**
- Modify: `lib/subway-ride.ts` (`stopsAhead`, `fitting` 폴백)
- Modify: `app/api/subway/ride-stops/route.ts` (응답 `{ stops, unsure }`)
- Test: `tests/subway-ride.test.ts`

**Interfaces:**
- Produces: `stopsAhead(g, w, svc?): { name: string; sure: boolean }[] | null`
- Produces: `GET /api/subway/ride-stops` → `{ stops: string[]; unsure: string[] }` (`stops`는 지금과 같아서 RideSheet는 그대로)

- [ ] **Step 1: 실패하는 테스트**

기존 `stopsAhead` 단언은 `.map(s => s.name)`으로 바꾸고, 아래를 추가:

```ts
test('stopsAhead: stops only some fitting services make are marked unsure', () => {
  const two = { '1001': [...svc['1001'], { name: 'W', special: false, stops: ['A', 'D', 'E'] }] };
  assert.deepEqual(stopsAhead(g1, ex1, two), [{ name: 'C', sure: false }, { name: 'D', sure: false }, { name: 'E', sure: true }]);
  assert.ok(stopsAhead(g, base)!.every(s => s.sure)); // a local train stops everywhere
});

test('stopsAhead: a boarding stop no service lists falls back to every service of that kind', () => {
  const xw = { '1001': [svc['1001'][0], { name: 'W', special: false, stops: ['A', 'D', 'E'] }] };
  assert.deepEqual(stopsAhead(g1, { ...ex1, board: 'B' }, xw), [{ name: 'C', sure: false }, { name: 'D', sure: false }, { name: 'E', sure: true }]);
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test tests/subway-ride.test.ts`
Expected: 새 두 테스트 FAIL (stopsAhead가 문자열 배열을 돌려줌)

- [ ] **Step 3: 구현**

`stopsAhead`: 후보 노선이 비면 `servicesFor(svc, lineId, special, [])`(같은 종류 전체)로. 보여 줄 역 = 후보 중 하나라도 서는 역(`some`), `sure` = 모든 후보가 서는 역(`every`)이거나 일반 열차·목록 없는 노선(union)일 때 true. 종착역은 항상 sure.
ride-stops route: `const s = stopsAhead(...)`; `{ stops: s?.map(x => x.name) ?? null, unsure: s?.filter(x => !x.sure).map(x => x.name) ?? [] }`.

- [ ] **Step 4: 통과 확인**

Run: `node --test "tests/**/*.test.ts"` 와 `npx tsc --noEmit -p .`
Expected: 전부 PASS, 타입 오류 없음

### Task 2: 경의중앙 노선별 정차역

**Files:**
- Modify: `scripts/import-subway-express.ts` (services를 1001만이 아니라 노선이 2개 이상인 줄 전부로)
- Regenerate: `lib/subway-express-services.json`
- Test: `tests/subway-express.test.ts`

**Interfaces:**
- Produces: `subway-express-services.json`에 `"1063": [{ name: '문산-용문', ... }, { name: '문산-서울역', ... }]`

- [ ] **Step 1: 실패하는 데이터 테스트**

```ts
test('express services: every stop is a station on its line, and 경의중앙 has both branches', () => {
  const svc = JSON.parse(readFileSync(new URL('../lib/subway-express-services.json', import.meta.url), 'utf8'));
  assert.deepEqual(svc['1063'].map((s: any) => s.name).sort(), ['문산-서울역', '문산-용문']);
  for (const [line, ss] of Object.entries<any[]>(svc)) for (const s of ss) for (const n of s.stops)
    assert.ok(Object.values(g.stations).some(x => x.line === line && x.name === n), `${s.name} ${n}`);
});
```

- [ ] **Step 2: 실패 확인** — Run: `node --test tests/subway-express.test.ts` / Expected: FAIL (`svc['1063']` undefined)

- [ ] **Step 3: 스크립트** — `services` = `SERVICES`에서 노선별로 묶어 2개 이상인 줄만. 출력 줄에 노선 이름 붙이기. 실행: `npm run import-subway-express` (DB 읽기 전용, 공공데이터 API·9호선 시간표 읽기). `lib/subway-express.json`이 바뀌지 않았는지 `git diff`로 확인.

- [ ] **Step 4: 통과 확인** — Run: `node --test "tests/**/*.test.ts"` / Expected: PASS. 출력의 경의중앙 두 노선 정차역 수를 Review Focus 5와 대조.

### Task 3: 시트와 버튼

**Files:**
- Create: `components/ExpressStopsSheet.tsx`
- Modify: `components/Subway.tsx` (열차 칸의 급행 pill → 버튼, 시트 상태)
- Modify: `app/globals.css` (`.xs-*`)

**Interfaces:**
- Consumes: `GET /api/subway/ride-stops?line&updn&board&term&express=1&special` → `{ stops, unsure }`
- Produces: `ExpressStopsSheet({ name, line, dir, train, onClose, onRide?: () => void })` — `onRide` 없으면 하차 알림 버튼 숨김

- [ ] **Step 1: 시트** — 제목 "{dest}행 {kind} · 서는 역", 부제 "{name}부터 {n}개 역". 첫 줄은 타는 역(채운 점, "여기"), 마지막은 종착(채운 점, "종착"), 확실하지 않은 역은 점선 점 + "열차마다 다름". 접기 규칙은 Global Constraints. 로딩은 `skeleton`, `stops` 없으면 "이 열차가 서는 역을 찾지 못했어요." 아래 "이 열차로 하차 알림"(`btn ghost`).
- [ ] **Step 2: 버튼** — `Subway.tsx` 191줄 `{t.kind && t.kind !== '일반' && <span className="pill on">…}`을, 조건(Global Constraints)에 맞으면 `<button className="pill on tap-pill" aria-label="{dest}행 {kind}이 서는 역">{t.kind} ›</button>`로. 시트의 `onRide` = `POSITION_LINES[line.id] && t.no ? () => { 닫고 onRide(d, t) } : undefined`. 파일이 CRLF·NUL 섞여 있어서 node로 줄바꿈 맞춰 편집(하차 알림 때와 같은 방법).
- [ ] **Step 3: 확인** — `npx tsc --noEmit -p .`, 개발 서버에서 `/subway`를 fetch 스텁으로 열어 1호선 영등포 하행 천안행 급행 → 시트(금천구청·금정 "열차마다 다름"), 신도림 동인천행 특급 → 특급 정차역만, 11개 넘는 목록 접기/펼치기, 하차 알림 버튼 → RideSheet. 모바일 폭(375)과 다크 모드 스크린샷.

### Task 4: 마무리

- [ ] `node --test "tests/**/*.test.ts"`, `npx tsc --noEmit -p .`, `npx next typegen` 통과
- [ ] 이 계획 맨 위에 상태 줄("상태: 만듦(날짜), 배포 전")과 만들면서 정한 것 추가
- [ ] 커밋·배포는 사용자가 요청할 때
