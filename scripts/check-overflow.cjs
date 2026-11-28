#!/usr/bin/env node
// Phone-width check before a deploy: opens the five tabs at 320/360/390px, light and dark, as a guest, a user with no alerts,
// and a user with many long-named alerts, and fails if any element sticks out past the screen edge (sideways scroll on a phone).
// 11-21: the home "내 알림" empty card grew wider than the screen and only showed up with no alerts — hence the three accounts.
// 11-28: one pass in the widest text (each string in whichever of ko/en/zh/ja is widest: I18N_WIDEST, lib/i18n dictFor) instead of
// four language passes; text cut short by an ellipsis or line clamp is listed too (a warning, not a failure).
//
//   npm run check:overflow                         starts `npm run dev` on port 3123, checks, stops it
//   npm run check:overflow -- --url http://localhost:3000   checks a server that is already running
//   options: --out <dir> (screenshots of failures), --only /alerts (one tab), --jobs 4 (screens checked at the same time),
//            --lang ko (Korean only, as before 11-28; default: wide). With --url, start that server with I18N_WIDEST=1 for wide.
//
// User data (/api/me, alerts, favorites, routines, notifications, community) is faked in the browser; bus/subway arrivals come
// from the real server, so with .env.local they show real stop names. Needs Playwright (npm i -g playwright && npx playwright install chromium).
const { spawn, execSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = 3123;
const OUT = arg('--out', path.join(os.tmpdir(), 'tayou-overflow'));
const TABS = arg('--only') ? [arg('--only')] : ['/', '/subway', '/map', '/town', '/alerts', '/me'];
const LANG = arg('--lang', 'wide'); // wide = the en screen with every string at its widest
const WIDTHS = [320, 360, 390];
const THEMES = ['light', 'dark'];
const STATES = ['guest', 'empty', 'full'];
const JOBS = Math.max(1, Number(arg('--jobs', 4)));

function loadPlaywright() {
  try { return require('playwright'); } catch {}
  try { return require(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch {}
  console.error('Playwright가 없어요: npm i -g playwright && npx playwright install chromium');
  process.exit(2);
}

// ---- fake accounts -------------------------------------------------------------------------------------------------
const LONG_STOP = '고속터미널.신반포역 중앙버스전용차로 (서울성모병원 방면)';
const day = (h, m) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
const busAlert = (id, o) => ({ id, region: 'seoul', station_id: id, route_id: id, threshold: 3, days: 127, start_time: '07:30', end_time: '08:30', active: true,
  last_notified_on: null, once_on: null, lead_min: null, min_seats: null, skip_holidays: false, kind: 'arrival', ...o });
const subAlert = (id, o) => ({ id, updn: '하행', kind: 'arrival', threshold: 3, lead_min: null, days: 127, start_time: '07:30', end_time: '09:00',
  active: true, last_notified_on: null, skip_holidays: false, express_only: false, ...o });
const FULL = {
  me: { nickname: '아주긴닉네임을쓰는사람', email: 'someone.with.a.very.long.address@example.com', pausedUntil: null, handle: '긴닉네임열두글자요', plan: 'max' },
  alerts: [
    busAlert('1', { station_name: LONG_STOP, route_name: 'M6458인천' }),
    busAlert('2', { station_name: '등촌역.강서보건소', route_name: 'N6001', kind: 'last', lead_min: 20, days: 62, start_time: '23:00', end_time: '01:00' }),
    busAlert('3', { station_name: '인천국제공항 제2여객터미널 (3층 출국장)', route_name: '6030-1', active: false }),
  ],
  subway: [
    subAlert('7', { name: '디지털미디어시티', line_id: '1009', heading: '중앙보훈병원', kind: 'last', lead_min: 20 }),
    subAlert('8', { name: '총신대입구(이수)', line_id: '1004', heading: '진접', express_only: true }),
  ],
  legs: [
    { id: '1', setNo: 1, leg: 'go', label: '출근', skipHolidays: true, kind: 'bus', target: 'seoul:1', pausedOn: null, walkMin: 12, region: 'seoul', stationId: '1',
      stationName: LONG_STOP, routeId: '1', routeName: 'M6458인천', lineId: null, updn: null, heading: null, days: 31, startTime: '07:50', endTime: '08:40' },
    { id: '2', setNo: 1, leg: 'back', label: '퇴근', skipHolidays: true, kind: 'subway', target: '디지털미디어시티', pausedOn: null, walkMin: 6, region: null, stationId: null,
      stationName: null, routeId: null, routeName: null, lineId: '1009', updn: '하행', heading: '중앙보훈병원', days: 31, startTime: '18:30', endTime: '19:30' },
  ],
  notifications: (now) => [
    { id: 2, mode: 'subway', kind: 'arrival', routine: false, title: '지하철 9호선 디지털미디어시티역 도착 안내', body: '9호선 중앙보훈병원 방면 급행 열차가 1정거장 전이에요 (1분)', url: '/subway', place: '디지털미디어시티', sentAt: new Date(now - 3 * 60000).toISOString(), readAt: null },
    { id: 1, mode: 'bus', kind: 'arrival', routine: true, title: '출근 루틴 · 버스 M6458인천번', body: `M6458인천번이 곧 3정거장 전이에요 · ${LONG_STOP}`, url: '/bus', place: LONG_STOP, sentAt: new Date(now - 9 * 60000).toISOString(), readAt: null },
  ],
  favBus: [{ region: 'seoul', id: '1', name: LONG_STOP, mobile_no: '22-009', walkMin: 12 }, { region: 'seoul', id: '2', name: '등촌역.강서보건소', mobile_no: '16-145' }],
  favSubway: [{ name: '디지털미디어시티', lines: ['6호선', '공항철도', '경의중앙선'] }],
};

async function mock(page, state) {
  const user = state === 'guest' ? null : (state === 'full' ? FULL.me : { ...FULL.me, nickname: '타유', handle: null, plan: 'free' });
  const full = state === 'full';
  const login = r => r.fulfill({ status: 401, json: { error: 'login' } });
  const json = body => r => (user ? r.fulfill({ json: body }) : login(r));
  await page.route('**/api/me', r => r.request().method() === 'GET' ? r.fulfill({ json: { user } }) : r.fulfill({ json: { ok: true } }));
  await page.route('**/api/alerts', json({ alerts: full ? FULL.alerts : [] }));
  await page.route('**/api/subway/alerts', json({ alerts: full ? FULL.subway : [] }));
  await page.route('**/api/routines/sets', json({ legs: full ? FULL.legs : [], max: full ? 2 : 0 }));
  await page.route('**/api/routines', json({ routines: [] }));
  await page.route('**/api/notifications/read', json({ ok: true }));
  await page.route('**/api/notifications*', json({ items: full ? FULL.notifications(Date.now()) : [], more: false }));
  await page.route('**/api/favorites/bus', json({ favorites: full ? FULL.favBus : [] }));
  await page.route('**/api/favorites/subway', json({ favorites: full ? FULL.favSubway : [] }));
  await page.route('**/api/bus/rides', json({ ride: null }));
  await page.route('**/api/subway/rides', json({ ride: null }));
  await page.route('**/api/community/me', json({ handle: user?.handle ?? null, banned: false, blocked: [], latestReplyAt: null, admin: full, unread: full ? 3 : 0 }));
  await page.route('**/api/community/activity', json({ posts: [], comments: [] }));
  await page.route('**/api/community/feed*', r => r.fulfill({ json: { reports: [], posts: [], more: false } }));
  await page.route('**/api/community/near*', r => r.fulfill({ json: { pins: [], spots: [], reports: [], posts: [], more: false } }));
}

// ---- what counts as sticking out ----------------------------------------------------------------------------------
// An element past the viewport's left/right edge, unless an ancestor below the page scroller clips or scrolls sideways
// (chip rows, carousels): those are meant to be wider than the screen.
function findOverflow() {
  const W = document.documentElement.clientWidth;
  const page = document.querySelector('main.screen');
  const clipped = el => {
    for (let a = el.parentElement; a && a !== page && a !== document.body; a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if (ox !== 'visible') return true;
    }
    return false;
  };
  const name = el => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${[...el.classList].map(c => '.' + c).join('')}`;
  const bad = [];
  for (const el of document.querySelectorAll('main.screen *, body > div:not(.splash) *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const over = Math.max(r.right - W, -r.left);
    if (over <= 1) continue;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.position === 'fixed' || el.closest('[aria-hidden="true"]') || clipped(el)) continue;
    // report the outermost element only: its children stick out because it does
    if (bad.some(b => b.el.contains(el))) continue;
    bad.push({ el, over: Math.round(over), what: `${name(el)} "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"` });
  }
  const scroller = page && page.scrollWidth - page.clientWidth > 1 ? [`main.screen scrollWidth ${page.scrollWidth} > ${page.clientWidth}`] : [];
  // cut short: an ellipsis or line clamp is hiding part of the text (allowed by design, so only listed)
  const cut = [];
  for (const el of document.querySelectorAll('main.screen *')) {
    const st = getComputedStyle(el);
    const clampCut = st.webkitLineClamp !== 'none' && el.scrollHeight - el.clientHeight > 1;
    const dotsCut = st.textOverflow === 'ellipsis' && el.scrollWidth - el.clientWidth > 1;
    if ((clampCut || dotsCut) && el.getClientRects().length) cut.push(`${name(el)} "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`);
  }
  return { over: [...scroller, ...bad.map(b => `${b.what} +${b.over}px`)], cut };
}

// ---- run ----------------------------------------------------------------------------------------------------------
async function waitFor(url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.status < 500) return true; } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

function startDev() {
  console.log(`npm run dev -p ${PORT} 시작…`);
  const win = process.platform === 'win32';
  const child = spawn(win ? 'npm.cmd' : 'npm', ['run', 'dev', '--', '-p', String(PORT)], {
    stdio: 'ignore', detached: !win, shell: win,
    env: { ...process.env, SESSION_SECRET: process.env.SESSION_SECRET || 'overflow-check-only-not-a-real-secret-0000000', ...(LANG === 'wide' && { I18N_WIDEST: '1' }) },
  });
  return () => {
    try { win ? execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' }) : process.kill(-child.pid, 'SIGTERM'); } catch {}
  };
}

(async () => {
  const { chromium } = loadPlaywright();
  const given = arg('--url');
  const base = (given || `http://localhost:${PORT}`).replace(/\/$/, '');
  const stop = given ? () => {} : startDev();
  process.on('exit', stop);
  if (!(await waitFor(base + '/', 180000))) { console.error(`${base} 가 열리지 않아요.`); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch();
  // first visit of each tab makes `next dev` compile it (slow); do that once, then check several screens at a time
  const warm = await browser.newPage();
  for (const tab of TABS) await warm.goto(base + tab, { waitUntil: 'domcontentloaded', timeout: 180000 }).catch(() => {});
  await warm.close();

  const fails = [];
  const cuts = new Map(); // text cut short → where first seen
  let runs = 0;
  const jobs = [];
  for (const state of STATES) for (const theme of THEMES) for (const width of WIDTHS) jobs.push({ state, theme, width });
  const one = async ({ state, theme, width }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: theme, deviceScaleFactor: 1, hasTouch: true, isMobile: true,
      geolocation: { latitude: 37.5048, longitude: 127.0049 }, permissions: ['geolocation'] });
    await ctx.addInitScript(t => { try { localStorage.setItem('tayou.onboarded', '1'); localStorage.setItem('theme', t); } catch {} }, theme);
    await ctx.addCookies([{ name: 'lang', value: LANG === 'wide' ? 'en' : 'ko', url: base }]);
    const page = await ctx.newPage();
    await mock(page, state);
    for (const tab of TABS) {
      runs++;
      const where = `${tab.padEnd(7)} ${width}px ${theme.padEnd(5)} ${state}`;
      try {
        await page.goto(base + tab, { waitUntil: 'domcontentloaded', timeout: 120000 });
        await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);
        const { over: found, cut } = await page.evaluate(findOverflow);
        for (const c of cut) if (!cuts.has(c)) cuts.set(c, where);
        if (found.length) {
          const shot = path.join(OUT, `${tab === '/' ? 'home' : tab.slice(1)}-${width}-${theme}-${state}.png`);
          await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
          fails.push({ where, found, shot });
          console.log(`✗ ${where}\n    ${found.slice(0, 5).join('\n    ')}`);
        } else console.log(`✓ ${where}`);
      } catch (e) {
        fails.push({ where, found: [`열지 못함: ${String(e.message).split('\n')[0]}`] });
        console.log(`✗ ${where}  열지 못함`);
      }
    }
    await ctx.close();
  };
  const workers = Array.from({ length: JOBS }, async () => { while (jobs.length) await one(jobs.shift()); });
  await Promise.all(workers);
  await browser.close();
  if (cuts.size) console.log(`\n잘린 글자 ${cuts.size}곳 (말줄임·줄 수 제한, 실패는 아님):\n  ${[...cuts].map(([c, w]) => `${c}  ← ${w.trim()}`).join('\n  ')}`);
  console.log(`\n${runs}개 화면 중 ${fails.length}개 넘침 (${LANG === 'wide' ? '가장 긴 글자' : '한국어'})${fails.length ? ` · 스크린샷: ${OUT}` : ''}`);
  stop();
  process.exit(fails.length ? 1 : 0);
})();
