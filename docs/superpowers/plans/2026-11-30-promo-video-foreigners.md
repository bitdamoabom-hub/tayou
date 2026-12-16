# 외국인 대상 타유 홍보영상 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 운영 사이트 `tayou.co.kr`를 자동 조작해 녹화한 화면과 모션그래픽을 합쳐 30초 세로 영어 홍보영상 `out/tayou-promo-en.mp4`를 만든다.

**Architecture:** 별도 폴더 `C:\workspace\tayou-promo`에서 작업한다. `record/`는 Playwright 스크립트로, 장면마다 휴대폰 크기 창을 조작해 `public/rec/<lang>/<scene>.webm`을 남긴다. `src/`는 Remotion 컴포지션 `Promo`로, 모션 장면과 휴대폰 프레임 속 녹화 영상, 자막을 7개 구간 타임라인에 맞춰 1080×1920 mp4로 출력한다. 언어판은 `lang` prop 하나로 바뀐다.

**Tech Stack:** Node 24 (TS 타입 지우기로 `.ts` 직접 실행), Remotion 4 (`remotion`, `@remotion/cli`, `react`, `react-dom`), Playwright + Chromium, FFmpeg 9 (`ffprobe` 검사용), `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-promo-video-foreigners-design.md` (tayou 저장소)

## Global Constraints
- 작업 폴더는 `C:\workspace\tayou-promo`. tayou 저장소에는 아무것도 설치하거나 바꾸지 않는다.
- push·vercel·wrangler 금지. `tayou-promo`는 원격 없는 로컬 git 저장소로, 커밋은 로컬에만 한다.
- 녹화 대상은 운영 사이트 `https://tayou.co.kr`. 로컬 개발 서버는 쓰지 않는다.
- Claude는 비밀번호를 입력하지 않는다. 로그인은 사용자가 녹화용 창에서 직접 한다. 프로필 폴더 `.auth/`는 `.gitignore`에 넣는다.
- 출력: 1080×1920, 30fps, H.264 mp4, 900프레임(30초), `out/tayou-promo-en.mp4`.
- 나레이션 없음. 자막을 화면에 굽는다. 음악은 사용자가 `public/music.mp3`를 줄 때만 넣는다. 음악·효과음·글꼴 파일을 내려받으려면 먼저 허락을 받는다.
- 앱 테마 다크 (`colorScheme: 'dark'`), 강조색 `#3ddcff`, 라이트 강조색 `#007a96`.
- 글꼴: 설치된 것만. 영어·한글 `'Malgun Gothic'`, 일본어 `'Yu Gothic'`, 중국어 `'Microsoft YaHei'`.
- 로고는 tayou 저장소 `docs/brand/`의 `tayou-icon-a3.svg`·`tayou-logo-140.png`를 `public/brand/`로 복사해 쓴다.
- 경쟁 앱 이름 금지. 앱에 없는 동작은 보여 주지 않는다.
- 앱 코드는 바꾸지 않는다. 녹화하다 앱 버그를 찾으면 `out/app-bugs.md`에 적고 사용자에게 알린다.
- 앱 화면 문구 그대로: `I'm on board`, `I'm on · tell me before my stop`, `Least walking`, `Fastest`, 알림 `🚌 Get off at the next stop, {dest} · {route}`.
- Remotion은 개인·직원 3명 이하 회사는 무료다. 그보다 크면 회사 라이선스가 필요하다 (Task 1에서 사용자에게 한 줄로 알린다).

## Review Focus
1. **녹화에 개인 정보가 보임** (즐겨찾기·루틴·닉네임·이메일): 장면 영상마다 1초 간격 프레임을 뽑아 사람이 본다 → Task 3 Step 5.
2. **실시간 데이터가 비어 있음** (밤, 경로 없음, `No live arrivals now`·`No bus or subway gets there…`): 장면 스크립트가 그 문구를 보면 에러로 멈춘다 → Task 3 Step 1.
3. **녹화 중 스크립트가 죽어서 탑승이 켜진 채 남음**: 실제 푸시가 계속 간다. `finally`에서 `Stop`을 누르고, 끝난 뒤 `GET /api/bus/rides`가 비어 있는지 확인한다 → Task 3 Step 3.
4. **녹화가 흐림** (업스케일된 영상): 녹화 파일 폭이 1080 미만이면 실패로 본다 → Task 2 Step 4.
5. **자막이 안전 영역을 넘거나 줄바꿈이 깨짐** (일본어·중국어판에서 특히): `copy.test.ts`의 글자 수 제한 + 구간별 스틸 확인 → Task 4 Step 1, Step 5.

---

### Task 1: 작업 폴더와 빈 컴포지션

**Files:**
- Create: `C:\workspace\tayou-promo\package.json`, `.gitignore`, `src/index.ts`, `src/Root.tsx`, `src/Promo.tsx`, `public/brand/*`

**Interfaces:**
- Produces: Remotion 진입점 `src/index.ts`. 컴포지션 id `Promo`, 1080×1920, 30fps, `durationInFrames: 900`, `defaultProps: { lang: 'en' }`.

- [ ] **Step 1:** 폴더를 만들고 `git init`. `package.json`에 `"type": "module"`, scripts `"studio": "remotion studio src/index.ts"`, `"test": "node --test"`을 넣는다.
- [ ] **Step 2:** `npm i remotion @remotion/cli react react-dom playwright`, 이어서 `npx playwright install chromium`. 설치 전에 사용자에게 Remotion 라이선스 조건을 한 줄로 알린다.
- [ ] **Step 3:** `.gitignore`: `node_modules/`, `.auth/`, `out/`, `public/rec/`.
- [ ] **Step 4:** `docs/brand/`의 로고 두 파일을 `public/brand/`로 복사한다. `Promo.tsx`는 일단 배경색 `#0b0f14`에 로고만 둔다.
- [ ] **Step 5: 확인** `npx remotion compositions src/index.ts` → `Promo  30  1080x1920  900 (30.00 sec)`가 나온다.
- [ ] **Step 6:** 커밋 `chore: scaffold promo video project`.

### Task 2: 녹화 도구와 로그인

**Files:**
- Create: `record/browser.ts`, `record/login.ts`, `record/record.ts`, `record/scenes/smoke.ts`, `record/probe.ts`

**Interfaces:**
- Produces:
  - `type Lang = 'en' | 'ja' | 'zh'` (`record/browser.ts`에서 export)
  - `openBrowser(o: { lang: Lang; headed?: boolean; video?: boolean; geo?: { latitude: number; longitude: number } }): Promise<{ page: Page; context: BrowserContext; close(): Promise<string | null> }>`. `close()`는 녹화 파일 경로를 돌려준다.
    - 공통 설정: `chromium.launchPersistentContext('.auth/profile', …)`, viewport 390×844, `deviceScaleFactor: 3`, `colorScheme: 'dark'`, `locale`은 lang에 맞춘다(`en-US`/`ja-JP`/`zh-CN`), `timezoneId: 'Asia/Seoul'`, geo를 주면 `permissions: ['geolocation']`.
    - video를 켜면 `recordVideo: { dir: 'public/rec/tmp', size: { width: 1170, height: 2532 } }`.
  - 장면 모듈 규약: `record/scenes/<name>.ts`가 `export default async function (page: Page, lang: Lang): Promise<Record<string, string> | void>`를 내보낸다. 돌려준 값은 `public/rec/<lang>/<name>.json`에 저장된다.
  - CLI: `node record/record.ts <scene> <lang>` → `public/rec/<lang>/<scene>.webm` (+ json)

- [ ] **Step 1:** `record/login.ts`: `openBrowser({ lang: 'en', headed: true })`로 `https://tayou.co.kr/en/login`을 열고, 터미널에 "로그인을 마치면 창을 닫으세요"를 찍은 뒤 창이 닫힐 때까지 기다린다. 사용자에게 운영자(유료) 계정으로 로그인해 달라고 요청한다.
- [ ] **Step 2:** `record/scenes/smoke.ts`: `/<lang>`를 열고 3초 기다린다.
- [ ] **Step 3:** `record/record.ts`를 구현한다. 장면을 동적 import해서 실행하고, `close()`로 받은 파일을 `public/rec/<lang>/<scene>.webm`으로 옮긴다. 장면이 throw하면 녹화 파일을 지우고 0이 아닌 코드로 끝낸다.
- [ ] **Step 4: 확인** `node record/record.ts smoke en`을 실행한 뒤 `ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 public/rec/en/smoke.webm` → 폭 ≥ 1080이어야 한다. 1080 미만이면 `recordVideo` 대신 CDP `Page.startScreencast`(`format: 'png'`, 프레임마다 저장 후 `ffmpeg -framerate 30`으로 합치기)로 바꾸고 다시 확인한다. 프레임 하나를 `ffmpeg -ss 2 -frames:v 1`로 뽑아서 열어 글자가 선명한지 본다.
- [ ] **Step 5:** `record/probe.ts`: 녹화 없이 명동역(37.5609, 126.9863) 위치로 `/en/route`에서 목적지 `Gyeongbokgung`를 검색하고, 나온 경로들의 구간(버스·지하철·걷기)과 `Least walking` 경로의 구간을 터미널에 찍는다. 버스 구간이 없으면 같은 방식으로 `Seoul Station → Gyeongbokgung`, `Myeongdong → Gwanghwamun`을 시도하고, 버스 구간이 있는 첫 조합을 `record/route-pick.json`(`{ from: {latitude, longitude, label}, to: string }`)에 저장한다.
- [ ] **Step 6:** 커밋 `feat: recording harness and route probe`.

### Task 3: 장면 녹화 (영어)

**Files:**
- Create: `record/scenes/open.ts`, `record/scenes/route.ts`, `record/scenes/ride.ts`, `record/scenes/pick.ts`, `record/frames.ts`

**Interfaces:**
- Consumes: Task 2의 `openBrowser`, 장면 규약, `record/route-pick.json`
- Produces: `public/rec/en/{open,route,ride,pick}.webm`, `public/rec/en/ride.json` = `{ signKo: string; dest: string; route: string}`, `public/rec/en/route.json` = `{ elevatorDoor: string | '' }`

- [ ] **Step 1:** 모든 장면 공통 가드 `assertLive(page)`를 `record/browser.ts`에 둔다. 화면에 `No live arrivals now`, `No bus or subway gets there with two transfers or fewer.`(일본어·중국어판은 그 언어 문구)가 보이면 throw한다. 현재 서울 시각이 10~17시 밖이면 경고를 찍는다.
- [ ] **Step 2:** 장면 스크립트를 쓴다. 클릭은 화면 문구로 찾는다(`getByRole`/`getByText`). 동작 사이에 0.8~1.2초를 쉬어서 영상에서 따라갈 수 있게 한다.
  - `open`: `/<lang>`이 열리고 홈이 다 그려질 때까지. 주소창은 녹화에 안 잡히므로 Remotion에서 그린다.
  - `route`: `record/route-pick.json`의 위치로 `/<lang>/route`. 목적지 검색 → `Least walking` 선택 → 지하철 구간이 있으면 그 단계를 열어 엘리베이터 가까운 칸을 보여 주고, 칸·문 번호 글자를 `elevatorDoor`로 돌려준다(없으면 `''`).
  - `ride`: 같은 경로의 버스 단계에서 `I'm on · tell me before my stop`(또는 버스 화면의 `I'm on board`)을 누른다 → 하차 시트에서 큰 한글 이름이 보이게 3초 → `signKo`(큰 한글 칩 글자), `dest`(영어 정류장 이름), `route`(노선 번호)를 DOM에서 읽어 돌려준다. `finally`에서 `Stop`을 눌러 탑승을 취소한다.
  - `pick`: 위치를 명동역으로 두고 `/<lang>/map`에서 주황 `Tayou Pick` 마커를 하나 눌러 상세 시트를 연 뒤, `Menu` 목록까지 천천히 스크롤한다.
- [ ] **Step 3: 탑승 취소 확인** `ride`를 실행한 뒤 같은 프로필로 `page.request.get('https://tayou.co.kr/api/bus/rides')` → 탑승 목록이 비어 있어야 한다. 남아 있으면 `DELETE`로 지우고 사용자에게 알린다.
- [ ] **Step 4:** 네 장면을 녹화한다: `node record/record.ts <scene> en`.
- [ ] **Step 5: 개인 정보 확인** `record/frames.ts <lang>`: 장면 영상마다 `ffmpeg -vf fps=1`로 `out/frames/<lang>/<scene>/%02d.png`를 뽑는다. 사람이 전부 본다. 개인 정보가 보이면 그 장면의 동선을 고쳐 다시 녹화한다. 장면마다 대표 프레임 두 장을 사용자에게 보여 주고 확인을 받는다. **(확인 지점 1)**
- [ ] **Step 6:** 커밋 `feat: scene recordings scripts` (녹화 파일은 gitignore).

### Task 4: 모션 장면과 타임라인

**Files:**
- Create: `src/copy.ts`, `src/timeline.ts`, `src/theme.ts`, `src/parts/PhoneFrame.tsx`, `src/parts/Caption.tsx`, `src/parts/AddressBar.tsx`, `src/parts/Notification.tsx`, `src/parts/StreetSign.tsx`, `src/scenes/Hook.tsx`, `src/scenes/Problem.tsx`, `src/scenes/Open.tsx`, `src/scenes/Route.tsx`, `src/scenes/Ride.tsx`, `src/scenes/Pick.tsx`, `src/scenes/Cta.tsx`
- Modify: `src/Promo.tsx`, `src/Root.tsx`
- Test: `src/copy.test.ts`

**Interfaces:**
- Consumes: Task 3의 `public/rec/en/*.webm`, `ride.json`, `route.json` (`staticFile`로 읽는다)
- Produces:
  - `src/copy.ts`: `type Lang = 'en' | 'ja' | 'zh'`, `type CaptionKey = 'hook' | 'problem' | 'open' | 'route' | 'routeNoDoor' | 'ride' | 'pick' | 'cta'`, `COPY: Record<Lang, Record<CaptionKey, string>>`, `FONT: Record<Lang, string>`
  - `src/timeline.ts`: `SCENES: { key: 'hook' | 'problem' | 'open' | 'route' | 'ride' | 'pick' | 'cta'; from: number; frames: number }[]`
  - `Promo({ lang }: { lang: Lang })`

- [ ] **Step 1: 실패하는 테스트** `src/copy.test.ts`:
  - `copy has the same keys in every language`: en·ja·zh의 키 집합이 같다
  - `english copy matches the spec`: `COPY.en.hook === 'Missed your stop in Seoul again?'`, `problem === 'Announcements and stop names are all in Korean.'`, `open === 'No app. No Korean number. Just open this.'`, `route === 'Fewer stairs. The exact door for the elevator.'`, `routeNoDoor === 'Less walking, fewer transfers.'`, `ride === 'Match the sign outside. Get pinged before your stop.'`, `pick === 'Bonus: local food picks, menus translated.'`, `cta === 'Save this for your Seoul trip. tayou.co.kr'`
  - `timeline covers 30 s with no gaps`: `SCENES` 순서대로 `from`이 앞 구간의 끝과 같고, 마지막 끝 = 900. 구간은 hook 0/90, problem 90/120, open 210/120, route 330/150, ride 480/180, pick 660/120, cta 780/120 (from/frames)
  - `captions fit`: 영어 자막은 56자 이하. ja·zh는 영어판 승인 전까지 영어 문장을 그대로 둔다 (Task 6에서 바꾼다)
- [ ] **Step 2:** `npm test` → 모듈이 없어서 FAIL.
- [ ] **Step 3:** `copy.ts`, `timeline.ts`를 구현한다 → `npm test` PASS.
- [ ] **Step 4:** 부품과 장면을 만든다. 정해진 값:
  - `PhoneFrame`: 화면 폭 760px, 1080×1920 안에서 가운데 정렬, 둥근 모서리. 안에 `OffthreadVideo`(`muted`)를 두고, 녹화가 구간보다 길면 `playbackRate`로 맞춘다.
  - `Caption`: 위쪽 안전 영역 안(위에서 220px, 좌우 90px 여백, 아래 380px은 비운다). `FONT[lang]`, 흰 글자에 반투명 검은 띠, 64px 굵게. 구간 시작 6프레임 동안 아래에서 올라온다.
  - `Hook`: 버스 창문 테두리 안에서 한글 표지판(`명동`, `을지로입구`, `시청`, `광화문`)이 오른쪽에서 왼쪽으로 빠르게 지나가고, 아래에 안내방송 파형이 움직인다.
  - `Problem`: 표지판들이 떨어져 쌓이다가 `?` 모양으로 모인다.
  - `Open`: 처음 30프레임 동안 `AddressBar`에 `tayou.co.kr/en`이 한 글자씩 찍히고, 다음 90프레임에 `open.webm`.
  - `Route`: `route.webm`. `route.json`의 `elevatorDoor`가 비어 있으면 자막 키 `routeNoDoor`를 쓴다.
  - `Ride`: 앞 100프레임은 `ride.webm`. 뒤 80프레임은 화면을 둘로 나눠 위에 `StreetSign`(`ride.json`의 `signKo`, 파란 바탕 흰 글자), 아래에 휴대폰을 두고, 두 글자 사이에 체크 표시를 그린다. 마지막 40프레임에 `Notification`이 위에서 내려온다. 문구는 `🚌 Get off at the next stop, {dest} · {route}`이고 `ride.json` 값으로 채운다.
  - `Pick`: `pick.webm`.
  - `Cta`: `tayou-icon-a3.svg` 로고가 커지면서 나타나고, `tayou.co.kr`과 언어 칩 `EN · 日本語 · 中文`.
  - 색은 `theme.ts`: 배경 `#0b0f14`, 강조 `#3ddcff`, 글자 `#ffffff`.
- [ ] **Step 5: 확인** 구간마다 가운데 프레임을 스틸로 뽑는다: `npx remotion still src/index.ts Promo out/stills/<frame>.png --frame=<frame>` (45, 150, 270, 405, 570, 640, 720, 840). 자막이 안전 영역 안에 있는지, 글자가 잘리지 않는지 본다.
- [ ] **Step 6:** 커밋 `feat: motion scenes and timeline`.

### Task 5: 러프컷 → 최종 출력

**Files:**
- Modify: `src/Promo.tsx` (음악이 있을 때만 `<Audio src={staticFile('music.mp3')} volume={0.6} />`, 마지막 30프레임 동안 줄어든다)

- [ ] **Step 1:** 러프컷: `npx remotion render src/index.ts Promo out/rough-en.mp4 --scale=0.5 --props='{"lang":"en"}'`. 사용자에게 보여 주고 고칠 점을 받는다. **(확인 지점 2)** 고친 뒤 다시 러프컷.
- [ ] **Step 2:** 승인되면 최종 출력: `npx remotion render src/index.ts Promo out/tayou-promo-en.mp4 --codec=h264 --props='{"lang":"en"}'`.
- [ ] **Step 3: 확인** `ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate:format=duration -of default=nw=1 out/tayou-promo-en.mp4` → `codec_name=h264`, `width=1080`, `height=1920`, `r_frame_rate=30/1`, `duration`이 29.9~30.1.
- [ ] **Step 4:** 커밋 `feat: english promo render`. 사용자에게 파일을 보낸다.

### Task 6: 일본어·중국어판 (영어판 승인 뒤에만)

**Files:**
- Modify: `src/copy.ts`, `src/copy.test.ts`

- [ ] **Step 1:** `copy.test.ts`의 `captions fit`에 ja·zh 기준을 넣는다: 각 28자 이하, 영어 문장과 달라야 한다.
- [ ] **Step 2:** `COPY.ja`·`COPY.zh`(간체)를 쓴다. tayou 저장소 `lib/i18n/dict/*.ts`의 같은 기능 번역 말투에 맞추고, 앱 문구는 사전 값 그대로(`乗りました`/`已上车`, `徒歩が最短`/`步行最少`) 쓴다. CTA 끝은 `tayou.co.kr`. → `npm test` PASS.
- [ ] **Step 3:** 장면 녹화를 `ja`, `zh`로 다시 한다 (Task 3 Step 3~5와 같은 확인, 확인 지점 1 포함).
- [ ] **Step 4:** Task 5를 `lang`만 바꿔 반복한다 → `out/tayou-promo-ja.mp4`, `out/tayou-promo-zh.mp4`. 확인 기준은 같다.
- [ ] **Step 5:** 커밋 `feat: japanese and chinese promo renders`.
