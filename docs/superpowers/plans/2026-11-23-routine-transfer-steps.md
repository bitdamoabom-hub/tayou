# 루틴 갈아타기: 한 화면씩 넘기기 + 갈아탄 차의 목적지 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

상태: **구현 완료, 배포 전** (11-23).

**Goal:** 루틴 만들기 ④ "갈아타요?"를 카드 여러 개를 쌓은 한 페이지에서 **질문 하나씩 넘어가는 페이지**로 바꾸고, 갈아탈 버스·방면을 고른 다음 **어디서 내릴지(목적지)**까지 정하게 한다. 정한 목적지는 그 차에서 탔어요를 누를 때 내릴 곳으로 미리 골라 둔다.

**Architecture:** ④단계 안에 작은 단계(`XferStep`)를 두고, 단계 순서·이동·"다음 가능?"은 `lib/routine-transfer.ts`의 순수 함수가 정한다(테스트). `RoutineBuilder`는 지금 단계 하나만 그리고, 항목을 누르면 다음 단계로 넘어간다. 목적지는 `Transfer.dest`(jsonb라 DB 마이그레이션 없음, 예전 행은 dest 없음 = 그대로 유효)로 저장한다. 탔어요 시트는 `/api/routines`에 붙인 첫 차 정보 + 새 순수 함수 `rideDests`로 내릴 곳 후보를 얻어, 사용자가 아직 안 골랐으면 미리 골라 둔다.

**Tech Stack:** Next.js(app router) + React 클라이언트 컴포넌트, postgres.js, `node --test`(TS 직접 실행), tsc.

**Spec:** 사용자 요청(11-23): "단계별로 하나하나 보여주는 식으로 해서 선택하면 다음 페이지로 넘어가는 식", "갈아탈 버스 선택하면 목적지까지 선택할 수 있게". 지금 화면은 `docs/design/routine-transfer-off.html` B안(갈아타기 좋은 곳 → 검색 → 번호 목록)이고, 이 목록 디자인은 그대로 쓴다.

## Global Constraints

- 문구·답장은 한국어. 해요체, 기존 화면 말투("~골라 주세요", "~해요").
- 커밋 금지 파일: `next-env.d.ts`, `.claude/`, `docs/brand/*.png`, `docs/superpowers/specs/2026-11-23-transfer-routing-design.md`.
- push = 운영 배포. 커밋까지만 하고 push·`wrangler deploy`는 사용자 허락 뒤.
- 도착 정보 신선도는 비용과 바꾸지 않음 (이번 작업은 도착 API를 건드리지 않음).
- DB 스키마 변경 없음. `transfer` jsonb에 `dest` 필드만 추가.
- 새 의존성 없음.
- 한국어가 들어간 파일 수정은 Edit/Write 도구 또는 스크래치패드의 python 스크립트로 (Bash heredoc + sed는 한글이 깨짐).

## Review Focus

1. **편집 모드로 연 루틴**: 저장된 transfer(목적지 없는 예전 것 포함)가 각 작은 단계에 골라진 채로 보여야 하고, 아무것도 안 바꾸고 끝까지 넘기면 그대로 저장돼야 함 → Task 2 `xferStart`/`canNext` 테스트, Task 3 브라우저 확인.
2. **앞 단계를 다시 고름**: 내릴 곳을 바꾸면 갈아탈 곳·차·목적지가, 갈아탈 차를 바꾸면 목적지가 비워져야 함(다른 노선의 정류장이 남으면 안 됨) → Task 3 Step 4 (`pickOff`/`pickNear`/`pickWhat`가 뒤를 비움).
3. **같은 노선을 출근·퇴근 모두 탐**(버스는 왕복이 같은 routeId): 탔어요 시트가 반대 방향 루틴의 내릴 곳을 고르면 안 됨 → Task 4 `rideDests`는 후보 여러 개를 주고, 시트는 **내 앞에 있는 정류장**만 고름(테스트).
4. **목적지를 안 정함**: 목적지 단계는 건너뛸 수 있고, 건너뛰면 `dest` 없이 저장, 탔어요 시트는 아무것도 미리 고르지 않음 → Task 1 parse 테스트, Task 2 `canNext('dest')` 테스트.
5. **뒤로 가기 경계**: ④의 첫 작은 단계에서 이전 → ③, 퇴근 ①에서 이전 → 출근 ④의 **마지막** 작은 단계 → Task 2 `xferPrev`/`xferStart` 테스트.

---

## 화면 흐름 (④ 안)

| 작은 단계 | 제목 (hero) | 내용 | 누르면 |
|---|---|---|---|
| `ask` | **갈아타요**? | 칩 2개: "아니요, 바로 가요" / "네, 갈아타요" | 아니요 → ④ 끝(다음 구간 또는 저장, 지금 `next()`와 같음). 네 → `off` |
| `off` | **어디서** 내려요? | 지금 B안 그대로: 갈아타기 좋은 곳 카드 → 검색 → 번호 목록 | → `place` |
| `place` | **어디서** 갈아타요? | `{off} 근처` 정류장·역 목록 (지금 `rb-opts`) | → `what` |
| `what` | **갈아탈 버스**요? / **어느 방면**이요? | 지금 칩 목록 | → `dest` |
| `dest` | **어디까지** 가요? | 그 차가 갈아탄 곳 다음부터 가는 정류장·역: 검색 + 번호 목록(`off`와 같은 목록 컴포넌트), 위에 "정하지 않을래요" 버튼 | 항목 또는 "정하지 않을래요" → `walk` |
| `walk` | 걸어서 **몇 분**이에요? | 한 줄 요약(`{off}에서 내려 → {place}에서 {차} → {dest}까지`) + 걷는 시간 스테퍼(지금 `rb-walk`) | 하단 "다음"/"설정 완료"로 ④ 끝 |

- 위 진행 점(`rb-steps`) 4개는 그대로. 리드 문구 앞에 `갈아타기 2/5 ·`처럼 작은 단계 번호(ask 제외 5개 중 몇 번째).
- 하단 "이전"은 작은 단계 하나 뒤로. "다음"은 그 단계에서 이미 골라져 있을 때만 켜짐(편집하거나 뒤로 왔을 때 다시 안 눌러도 넘어가게).
- 버스→지하철처럼 **다른 종류로** 갈아타도 같은 흐름(목적지 목록만 역 목록).

## 파일

- `lib/routine-transfer.ts` — `Transfer.dest`, `parseTransfer` 검사, 작은 단계 함수, `rideDests`
- `components/RoutineBuilder.tsx` — ④ 작은 단계 화면, 목적지 목록, 목록 컴포넌트 공유
- `app/globals.css` — `.rb-xsum`(요약 줄), `.rb-xskip`(정하지 않을래요) 두 개만
- `app/api/routines/route.ts` — 각 루틴의 첫 차(`routeId` 또는 `lineId`+`updn`)
- `lib/routine.ts` — `Routine` 타입에 그 세 필드
- `components/BusRideSheet.tsx`, `components/RideSheet.tsx` — 내릴 곳 미리 고르기
- `tests/routine-transfer.test.ts` — 새 테스트
- `docs/PROJECT_SUMMARY.md` — 3-40 갈아타기 항목에 한 단락

---

### Task 1: 목적지 저장 (`Transfer.dest`)

**Files:**
- Modify: `lib/routine-transfer.ts` (타입 `Transfer`, `parseTransfer`)
- Test: `tests/routine-transfer.test.ts`

**Interfaces:**
- Produces: `Transfer = { off; walk; next; dest?: { name: string; seq: number | null } }` — 버스면 seq = 갈아탄 노선에서의 순번(정수), 지하철이면 seq = null.
- `parseTransfer`는 `b.dest`가 없거나 null이면 dest 없이 통과(예전 루틴·건너뛴 경우).

- [ ] **Step 1: 실패하는 테스트 쓰기** (`tests/routine-transfer.test.ts`, 파일 위쪽 `sub`/`bus`/`off` 픽스처 재사용)

```ts
test('parseTransfer keeps the next ride destination', () => {
  const b = parseTransfer({ off, walk: 4, next: bus, dest: { name: '목동역', seq: 31 } }, { kind: 'bus', staOrder: 3 });
  assert.deepEqual(b.ok && b.value?.dest, { name: '목동역', seq: 31 });
  const s = parseTransfer({ off: { ...off, seq: null }, walk: 4, next: sub, dest: { name: '시청', seq: null } }, { kind: 'subway', name: '신도림' });
  assert.deepEqual(s.ok && s.value?.dest, { name: '시청', seq: null });
});
test('parseTransfer without dest stays valid (older routines, skipped)', () => {
  const r = parseTransfer({ off, walk: 4, next: bus }, { kind: 'bus', staOrder: 3 });
  assert.equal(r.ok && r.value?.dest, undefined);
  assert.ok(parseTransfer({ off, walk: 4, next: bus, dest: null }, { kind: 'bus', staOrder: 3 }).ok);
});
test('parseTransfer rejects a bad destination', () => {
  const first = { kind: 'bus', staOrder: 3 } as const;
  for (const dest of [{ name: '', seq: 3 }, { name: '목동역', seq: 0 }, { name: '목동역', seq: 1000 }, { name: '목동역', seq: 2.5 }, { name: '목동역', seq: null }])
    assert.equal(parseTransfer({ off, walk: 4, next: bus, dest }, first).ok, false, JSON.stringify(dest));
  const subFirst = { kind: 'subway', name: '신도림' } as const, so = { ...off, seq: null };
  assert.equal(parseTransfer({ off: so, walk: 4, next: sub, dest: { name: '당산', seq: null } }, subFirst).ok, false); // = where I board it
  assert.equal(parseTransfer({ off: so, walk: 4, next: sub, dest: { name: '시청', seq: 5 } }, subFirst).ok, false);
});
```

- [ ] **Step 2: 실패 확인** — `npm test -- --test-name-pattern="destination|without dest"` → FAIL (`dest`가 결과에 없음)

- [ ] **Step 3: 구현** — `parseTransfer`에서 `next` 검사 뒤 `dest` 검사: 이름 `text(name, 40)`, 버스면 `intIn(seq, 1, 999)`, 지하철이면 `seq == null && name !== next.name`. 틀리면 `{ ok: false, error: '내릴 곳을 다시 골라 주세요.' }`. 결과 객체는 지금처럼 필드 하나씩 새로 만들고, dest가 있을 때만 `dest: { name, seq }`를 붙임.
  (버스 dest seq가 갈아탄 정류장보다 뒤인지는 서버가 노선 정류장을 안 읽으므로 검사하지 않음 — 화면이 그 뒤 정류장만 보여 줌. 틀려도 탔어요 시트가 "내 앞 정류장"만 미리 고르므로 해가 없음.)

- [ ] **Step 4: 통과 확인** — `npm test` → 전부 PASS, `npx tsc --noEmit` → 에러 없음

- [ ] **Step 5: 커밋** — `git add lib/routine-transfer.ts tests/routine-transfer.test.ts` → "루틴 갈아타기: 갈아탄 차의 목적지(transfer.dest) 저장·검사"

---

### Task 2: 작은 단계 순서 (순수 함수)

**Files:**
- Modify: `lib/routine-transfer.ts` (파일 끝에 섹션 추가)
- Test: `tests/routine-transfer.test.ts`

**Interfaces:**
- Produces:
  - `export type XferStep = 'ask' | 'off' | 'place' | 'what' | 'dest' | 'walk'`
  - `export const XFER_STEPS: XferStep[]` — 위 순서
  - `export type XferPicks = { on: boolean; off: boolean; place: boolean; what: boolean }` — 빌더의 Xfer 초안에서 "골라졌나"만 (dest는 선택이라 없음)
  - `export function xferNext(s: XferStep, on: boolean): XferStep | null` — null = ④ 끝(ask에서 on=false, 또는 walk 다음)
  - `export function xferPrev(s: XferStep): XferStep | null` — null = ③으로
  - `export function xferStart(on: boolean, fromEnd: boolean): XferStep` — ④에 들어올 때: 앞에서 오면 `'ask'`, 뒤(퇴근 ①의 이전)에서 오면 on이면 `'walk'`, 아니면 `'ask'`
  - `export function canNext(s: XferStep, p: XferPicks): boolean` — ask: 항상(아니요/네 둘 다 답), off: p.off, place: p.place, what: p.what, dest: 항상(건너뛰기 가능), walk: 항상
  - `export const xferNo = (s: XferStep) => XFER_STEPS.indexOf(s)` — 리드의 "갈아타기 n/5" (ask=0이면 표시 안 함)

- [ ] **Step 1: 실패하는 테스트**

```ts
test('transfer sub-steps go forward in order and end after walk', () => {
  assert.equal(xferNext('ask', true), 'off');
  assert.equal(xferNext('ask', false), null);
  assert.deepEqual(['off', 'place', 'what', 'dest'].map(s => xferNext(s as XferStep, true)), ['place', 'what', 'dest', 'walk']);
  assert.equal(xferNext('walk', true), null);
});
test('transfer sub-steps go back one at a time, ask leaves to step 3', () => {
  assert.equal(xferPrev('walk'), 'dest');
  assert.equal(xferPrev('off'), 'ask');
  assert.equal(xferPrev('ask'), null);
});
test('coming back from the return leg lands on the last sub-step', () => {
  assert.equal(xferStart(true, true), 'walk');
  assert.equal(xferStart(false, true), 'ask');
  assert.equal(xferStart(true, false), 'ask');
});
test('next is on only once the sub-step has its pick; dest can be skipped', () => {
  const none = { on: true, off: false, place: false, what: false };
  assert.equal(canNext('off', none), false);
  assert.equal(canNext('off', { ...none, off: true }), true);
  assert.equal(canNext('what', { ...none, off: true, place: true }), false);
  assert.equal(canNext('dest', none), true);
  assert.equal(canNext('ask', { ...none, on: false }), true);
});
```

- [ ] **Step 2: 실패 확인** — `npm test -- --test-name-pattern="sub-step|return leg|next is on"` → FAIL (import 없음)
- [ ] **Step 3: 구현** — 위 시그니처대로 `XFER_STEPS` 인덱스로 계산.
- [ ] **Step 4: 통과 확인** — `npm test` PASS, `npx tsc --noEmit` 에러 없음
- [ ] **Step 5: 커밋** — "루틴 갈아타기: ④ 작은 단계 순서 함수"

---

### Task 3: 빌더 ④를 한 화면씩 + 목적지 단계

**Files:**
- Modify: `components/RoutineBuilder.tsx` (Xfer 타입 25~26줄, `transferBody` 39줄, `xferOf` 64줄, 상태·`back`/`next`/`ok`/`title`/`lead` 152~210줄, ④ JSX 305~395줄)
- Modify: `app/globals.css` (루틴 ④ 블록 끝에 2줄)

**Interfaces:**
- Consumes: Task 1 `Transfer.dest`, Task 2 `XferStep`, `xferNext`, `xferPrev`, `xferStart`, `canNext`, `xferNo`; 기존 `OffItem`, `offMatches`, `offMinutes`, `transferPicks`, `findMySeq`(`lib/bus-position.ts`).
- Produces: POST/PUT 본문 `transfer.dest` (Task 1 모양). 다른 태스크는 이 컴포넌트 내부를 쓰지 않음.

- [ ] **Step 1: 초안·저장 모양** — `Xfer`에 `dest: { name: string; seq: number | null } | null` 추가(`NO_XFER.dest = null`). `transferBody`는 `x.dest`가 있으면 `dest`를 붙임. `xferOf`는 `t.dest ?? null`을 넣음.

- [ ] **Step 2: 작은 단계 상태** — `const [sub, setSub] = useState<XferStep>('ask')`. ③→④로 갈 때 `setSub(xferStart(x.on, false))`, 퇴근 ①에서 이전으로 출근 ④에 올 때 `setSub(xferStart(goLeg.xfer.on, true))`(그 구간의 초안 기준).
  - `back`: `step === 3`이고 `xferPrev(sub)`가 있으면 그걸로, 없으면 지금처럼 `setStep(2)`.
  - `next`: `step === 3`이면 `const n = xferNext(sub, x.on)`; n이 있으면 `setSub(n)`, 없으면 지금 ④ 다음 동작(퇴근으로 또는 `save(true)`).
  - `ok`(step 3): `canNext(sub, { on: x.on, off: !!x.off, place: !!x.place, what: !!x.what })`이고, `sub === 'walk'`(또는 ask에서 아니요)일 때는 지금 조건 `!x.on || !!transferBody(x)`도.
  - 하단 오른쪽 버튼 글씨: 퇴근 구간이고 `step === 3 && (sub === 'walk' || !x.on)`일 때만 "설정 완료", 아니면 "다음".
  - `title`/`lead`: 위 "화면 흐름" 표의 제목. 리드는 `xferNo(sub) > 0`이면 `갈아타기 ${xferNo(sub)}/5 · ` + 그 단계 설명(off: "갈아탈 곳에서 가까운 곳을 골라 주세요", place: "{off.name}에서 걸어갈 수 있는 곳이에요", what: "{place.f.name}에서 타는 차예요", dest: "정해 두면 그 차에서 탔어요를 누를 때 내릴 곳을 미리 골라 둬요", walk: "내린 뒤 이만큼 걸어서 탈 수 있는 차를 알려 드려요"). ask는 지금 ④ 리드 그대로.

- [ ] **Step 3: 고르면 넘어감** — `ask`의 "네, 갈아타요" → `setX({ on: true }); setSub('off')`. "아니요, 바로 가요" → `setX({ on: false })` 후 `next()`와 같은 ④ 끝 동작. `pickOff` 끝(장소 조회 뒤) → `setSub('place')`. `pickNear` → `setSub('what')`. 차 칩 → `pickWhat(w)` → `setSub('dest')`. 목적지 항목 또는 "정하지 않을래요" → `setX({ dest })` / `setX({ dest: null })` 후 `setSub('walk')`.
  - 이미 골라진 항목을 다시 눌러도 넘어감(편집 때 확인용).

- [ ] **Step 4: 앞을 바꾸면 뒤를 비움** — `pickOff`: `{ off, place: null, what: null, dest: null }`(지금은 dest 없음 → 추가). `pickNear`: `{ place, what: null, dest: null, walk: walkGuess(...) }`. 새 `pickWhat(w)`: 같은 차면 그대로, 다르면 `{ what: w, dest: null }`. "네, 갈아타요"를 다시 눌러도 기존 선택은 유지.

- [ ] **Step 5: 목적지 목록 훅** — `useDests(x: Xfer, on: boolean): OffItem[] | null` (`useOffs` 옆):
  - 버스(`x.place.kind === 'bus' && x.what.kind === 'bus'`): `/api/routes/{routeId}/stops` → `findMySeq(stops, x.place.f.id, x.what.a.staOrder ?? null)`로 갈아탄 곳 순번 → 그 뒤 정류장을 `{ name, seq, lng: s.x, lat: s.y, n: seq - mySeq, lines: [], routes: null }`. 순번을 못 찾으면 `[]`.
  - 지하철: `/api/subway/ride-stops?line&updn&board=place.f.name` → `stops.map((name, i) => ({ name, seq: null, lng: 0, lat: 0, n: i + 1, lines: j.lines?.[name] ?? [], routes: null }))`.
  - `on`은 `step === 3 && sub === 'dest'`. 실패하면 `[]`.

- [ ] **Step 6: 목록 컴포넌트 공유** — 지금 `off` 카드 안의 검색 입력 + `rb-xlist`를 `function PlaceList({ items, kind, picked, onPick, label }: { items: OffItem[]; kind: 'bus' | 'subway'; picked: (o: OffItem) => boolean; onPick: (o: OffItem) => void; label: string })`로 빼고(검색어 상태는 컴포넌트 안), `off`와 `dest` 단계가 같이 씀. `off`는 위에 갈아타기 좋은 곳 카드(`rb-xpicks`)를 그대로 둠. `dest`는 목록 위에 `<button className="rb-xskip">정하지 않을래요</button>`.

- [ ] **Step 7: 한 화면에 한 단계** — ④ JSX를 `sub`로 나눔: 각 단계는 카드 하나(`rb-card`)만. 지금 `rb-yes` 접힌 줄은 없앰(질문이 자기 페이지라서). `walk` 단계는 `.rb-xsum` 요약 한 줄 + 기존 `rb-walk` 스테퍼. CSS 두 줄 추가:
  - `.rb-xsum { font-size: 13.5px; color: var(--sub); line-height: 1.5; margin-top: 4px; } .rb-xsum b { color: var(--text); }`
  - `.rb-xskip { width: 100%; margin-top: 12px; height: 44px; border: 1px dashed var(--line); border-radius: 14px; background: none; color: var(--sub); font-weight: 700; }`
  - `.rb-yes`는 다른 곳에서 안 쓰면 CSS에서도 삭제(`grep -n "rb-yes" -r components app`).

- [ ] **Step 8: 확인** — `npx tsc --noEmit` 에러 없음, `npm test` PASS. 브라우저(로컬 3000, 기존 가짜 fetch 방식으로 `/me` → `/alerts` 루틴 만들기)에서:
  1. ③에서 다음 → "갈아타요?" 페이지만 보임. "네" → "어디서 내려요?" 페이지로 바뀜(위 카드 쌓임 없음).
  2. 내릴 곳 누름 → 갈아탈 곳 페이지 → 정류장 누름 → 차 페이지 → 차 누름 → "어디까지 가요?"에 그 노선의 다음 정류장 목록, 검색 동작.
  3. 목적지 누름 → 걷는 시간 페이지, 요약 줄에 고른 것 셋이 다 보임.
  4. 이전을 눌러 내릴 곳까지 돌아가 다른 곳을 고르면 갈아탈 곳·차·목적지가 비워짐.
  5. 퇴근 구간 ①에서 이전 → 출근 걷는 시간 페이지.
  6. 저장 요청 본문(`read_network_requests` 또는 가짜 fetch 로그)에 `transfer.dest`가 있음. "정하지 않을래요"로 저장하면 없음.
  7. 휴대폰 폭(375px)에서 가로 스크롤 없음.

- [ ] **Step 9: 커밋** — `git add components/RoutineBuilder.tsx app/globals.css` → "루틴 갈아타기: ④를 한 화면씩 넘기기, 갈아탄 차의 목적지 고르기"

---

### Task 4: 탔어요 시트가 루틴의 내릴 곳을 미리 고름

**Files:**
- Modify: `app/api/routines/route.ts` (GET에 첫 차 정보)
- Modify: `lib/routine.ts` (`Routine` 타입)
- Modify: `lib/routine-transfer.ts` (`rideDests`)
- Modify: `components/BusRideSheet.tsx`, `components/RideSheet.tsx`
- Test: `tests/routine-transfer.test.ts`

**Interfaces:**
- Consumes: Task 1 `Transfer.dest`.
- Produces:
  - `Routine`에 `routeId?: string | null; lineId?: string | null; updn?: string | null` (그 루틴 구간에서 처음 타는 차).
  - `export type RideKey = { kind: 'bus'; routeId: string } | { kind: 'subway'; lineId: string; updn: string }`
  - `export function rideDests(routines: Pick<Routine, 'transfer' | 'routeId' | 'lineId' | 'updn'>[], ride: RideKey): { name: string; seq: number | null }[]` — 순서: (1) 이 차가 어떤 루틴의 **갈아탄 차**(`transfer.next`가 같은 routeId, 또는 같은 lineId+updn)이고 `transfer.dest`가 있으면 그 dest, (2) 이 차가 어떤 루틴의 **첫 차**(`routeId` 또는 `lineId`+`updn`가 같음)이고 transfer가 있으면 `transfer.off`. 중복은 하나만. 매칭 없으면 `[]`.
  - (`lib/routine-transfer.ts`가 `lib/routine.ts`를 import하면 순환이 생기면 매개변수 타입을 `{ transfer?: Transfer | null; routeId?: string | null; lineId?: string | null; updn?: string | null }[]`로 직접 적음.)

- [ ] **Step 1: 실패하는 테스트**

```ts
test('rideDests: the changed-to ride gets its destination, the first ride its get-off', () => {
  const t: Transfer = { off, walk: 4, next: bus as any, dest: { name: '목동역', seq: 31 } };
  const rs = [{ transfer: t, routeId: '500', lineId: null, updn: null }];
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '200' }), [{ name: '목동역', seq: 31 }]);
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '500' }), [{ name: '당산역', seq: 12 }]);
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '999' }), []);
});
test('rideDests: subway matches line and direction, no dest gives nothing for the second ride', () => {
  const t: Transfer = { off: { ...off, seq: null }, walk: 4, next: sub as any };
  const rs = [{ transfer: t, routeId: null, lineId: '1001', updn: '상행' }];
  assert.deepEqual(rideDests(rs, { kind: 'subway', lineId: '1002', updn: '외선' }), []);
  assert.deepEqual(rideDests(rs, { kind: 'subway', lineId: '1001', updn: '하행' }), []);
  assert.deepEqual(rideDests(rs, { kind: 'subway', lineId: '1001', updn: '상행' }), [{ name: '당산역', seq: null }]);
});
test('rideDests: the same bus route both ways gives both candidates', () => {
  const go: Transfer = { off: { ...off, seq: 12 }, walk: 4, next: bus as any };
  const back: Transfer = { off: { ...off, name: '집앞', seq: 40 }, walk: 4, next: bus as any };
  const rs = [{ transfer: go, routeId: '500', lineId: null, updn: null }, { transfer: back, routeId: '500', lineId: null, updn: null }];
  assert.deepEqual(rideDests(rs, { kind: 'bus', routeId: '500' }).map(d => d.seq), [12, 40]);
});
```

- [ ] **Step 2: 실패 확인** — `npm test -- --test-name-pattern=rideDests` → FAIL
- [ ] **Step 3: `rideDests` 구현** (위 시그니처·순서)
- [ ] **Step 4: 통과 확인** — `npm test` PASS
- [ ] **Step 5: API** — `app/api/routines/route.ts` GET 쿼리를 `from routines r left join alerts a on a.id = r.alert_id left join subway_alerts s on s.id = r.subway_alert_id`로 바꾸고 `a.route_id::text as "routeId", s.line_id as "lineId", s.updn` 추가(기존 컬럼은 `r.` 접두). 권한·개수 제한(`limit ${max}`, `user_id`, `set_no is not null`) 그대로. `lib/routine.ts` `Routine` 타입에 세 필드.
  확인: `npm run dev` 상태에서 로그인 없이 `curl -s localhost:3000/api/routines` → 401 그대로. 운영 DB 읽기 전용 `node --env-file=.env` 스크립트로 같은 select를 user 9에 돌려 `routeId`/`lineId` 값이 나오는지.
- [ ] **Step 6: 버스 시트** — `BusRideSheet`: 로그인 상태에서만 열리므로 `fetch('/api/routines')`(실패하면 무시) → `rideDests(j.routines ?? [], { kind: 'bus', routeId: bus.routeId })`. `stops`와 후보가 다 있고 **`dest === null`일 때 한 번만**, 후보 중 `ahead`에 있는 첫 seq로 `setDest` (스크롤 포함 `pick(seq, true)`). 사용자가 이미 골랐으면 건드리지 않음. 빠른 선택 줄 표시(`mark`)에 루틴 후보면 `'루틴'` 표시(★ 다음 우선순위).
- [ ] **Step 7: 지하철 시트** — `RideSheet`: 같은 방식, `{ kind: 'subway', lineId: line.id, updn: dir.updn }`, 후보 중 `stops`(그 열차가 가는 역 목록)에 있는 첫 이름을 `dest === ''`일 때만 `setDest`.
- [ ] **Step 8: 확인** — `npx tsc --noEmit`, `npm test` PASS. 브라우저에서 `/api/routines`를 가짜로(첫 차 routeId + transfer.dest) 넣고 그 노선 버스 탔어요 시트를 열면 목적지가 골라져 있고, 다른 노선은 안 골라짐. 반대 방향(내 뒤 정류장) 후보는 안 골라짐.
- [ ] **Step 9: 커밋** — `git add app/api/routines/route.ts lib/routine.ts lib/routine-transfer.ts components/BusRideSheet.tsx components/RideSheet.tsx tests/routine-transfer.test.ts` → "탔어요: 루틴이 정한 내릴 곳(첫 차는 갈아탈 곳, 갈아탄 차는 목적지)을 미리 골라 둠"

---

### Task 5: 문서

**Files:**
- Modify: `docs/PROJECT_SUMMARY.md` (3-40 갈아타기)

- [ ] **Step 1:** 3-40에 단락 추가: ④가 작은 단계 6개(갈아타요? → 내릴 곳 → 갈아탈 곳 → 갈아탈 차 → 목적지 → 걷는 시간), 고르면 넘어감, 목적지는 `transfer.dest`(선택, 마이그레이션 없음), 탔어요 시트가 루틴의 내릴 곳을 미리 고름(`rideDests`, `/api/routines`의 첫 차). 기존 한계 줄 "탔어요 시트가 루틴의 내릴 곳을 미리 골라 두지 않음" 삭제.
- [ ] **Step 2: 커밋** — "문서: 루틴 갈아타기 한 화면씩 + 목적지"

---

## 하지 않는 것

- Worker 하차 알림 링크를 갈아탈 차 화면으로 바꾸기, 알림에 목적지 문구 넣기 — Worker 배포가 따로 필요해서 이번엔 안 함(원하면 다음 작업).
- 홈 타임라인(`lib/alerts-summary.ts`)에 목적지 표시.
- 목적지 목록의 "갈아타기 좋은 곳" 카드(두 번 갈아타기는 범위 밖).
- 버스 목적지 seq가 갈아탄 정류장 뒤인지 서버 검사(노선 읽기 비용, 해 없음).
