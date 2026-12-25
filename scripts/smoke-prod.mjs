// Read-only smoke test of the running site: pages, public APIs, login walls, input checks, and (with --db) the DB the Worker writes.
// Never writes: GETs, plus POSTs sent without a login that must stop at 401 before touching the DB.
// Run: node scripts/smoke-prod.mjs            (site only)
//      node --env-file=.env scripts/smoke-prod.mjs --db   (also read-only DB checks; .env DATABASE_URL = production)
// Variables: override any with an env var of the same name (SMOKE_BASE=http://localhost:3000 …). Plan: docs/PROJECT_SUMMARY.md 10장
const env = process.env;
export const V = {
  SMOKE_BASE: env.SMOKE_BASE ?? 'https://tayou.co.kr',
  STOP_SEOUL: env.STOP_SEOUL ?? '100000385',      // 서울 정류장 (광화문)
  STOP_GG: env.STOP_GG ?? '200000078',            // 경기 정류장
  ROUTE_SEOUL: env.ROUTE_SEOUL ?? '100100118',    // 721
  STATION: env.STATION ?? '시청',
  LINE: env.LINE ?? '1002',                       // 2호선
  UPDN: env.UPDN ?? '내선',
  NEAR: env.NEAR ?? '126.9779,37.5663',           // lng,lat (시청 앞)
  WX_NX: env.WX_NX ?? '60', WX_NY: env.WX_NY ?? '127',
  SEARCH_BUS: env.SEARCH_BUS ?? '광화문',
  SEARCH_SUB: env.SEARCH_SUB ?? '시청',
};
const B = V.SMOKE_BASE, enc = encodeURIComponent;
const PLACE_BUS = `bus_stop:seoul:${V.STOP_SEOUL}`, PLACE_SUB = `subway_station:${V.STATION}`;

const isArr = k => d => Array.isArray(d?.[k]) || `${k} is not a list`;
const has = (...ks) => d => ks.every(k => d && k in d) || `missing ${ks.filter(k => !(d && k in d)).join(',')}`;
const nonEmpty = k => d => (Array.isArray(d?.[k]) && d[k].length > 0) || `${k} empty`;
const page = text => ({ text });

// [id, area, what, method, path, expected status, check(json) | {text} | null, body?]
const CASES = [
  // pages
  ['P1', '화면', '홈', 'GET', '/', 200, page('tayou')],
  ['P2', '화면', '버스', 'GET', '/buses', 200, null],
  ['P3', '화면', '지하철', 'GET', '/subway', 200, null],
  ['P4', '화면', '지도', 'GET', '/map', 200, null],
  ['P5', '화면', '알림', 'GET', '/alerts', 200, null],
  ['P6', '화면', '내 정보', 'GET', '/me', 200, null],
  ['P7', '화면', '동네 탭', 'GET', '/town', 200, null],
  ['P8', '화면', '내가 쓴 글', 'GET', '/town/mine', 200, null],
  ['P9', '화면', '글 보기 (없는 글)', 'GET', '/town/999999999', 200, null],
  ['P10', '화면', '이용규칙', 'GET', '/community-rules', 200, page('동네 이용규칙')],
  ['P11', '화면', '개인정보처리방침', 'GET', '/privacy', 200, page('동네(길 위 이야기)')],
  ['P12', '화면', '운영자', 'GET', '/admin/community', 200, null],
  ['P13', '화면', '버스 위치 (알림 링크)', 'GET', `/bus?route=${V.ROUTE_SEOUL}&name=721&s=${V.STOP_SEOUL}&o=1&rg=seoul&ride=1`, 200, null],
  ['P14', '화면', '로그인', 'GET', '/login', 200, null],
  // bus
  ['B1', '버스', '주변 정류장', 'GET', `/api/stations?near=${V.NEAR}&r=1000`, 200, null],
  ['B2', '버스', '정류장 검색', 'GET', `/api/stations/search?q=${enc(V.SEARCH_BUS)}`, 200, null],
  ['B3', '버스', '서울 정류장 도착', 'GET', `/api/stations/seoul/${V.STOP_SEOUL}/arrivals`, 200, isArr('arrivals')],
  ['B4', '버스', '경기 정류장 도착', 'GET', `/api/stations/gg/${V.STOP_GG}/arrivals`, 200, isArr('arrivals')],
  ['B5', '버스', '노선 정류장 목록', 'GET', `/api/routes/${V.ROUTE_SEOUL}/stops`, 200, null],
  ['B6', '버스', '노선 버스 위치', 'GET', `/api/routes/${V.ROUTE_SEOUL}/positions`, 200, isArr('data')],
  ['B7', '버스', '없는 지역 도착 (입력 검사)', 'GET', `/api/stations/xx/${V.STOP_SEOUL}/arrivals`, 400, null],
  // subway
  ['S1', '지하철', '주변 역', 'GET', `/api/subway/stations?near=${V.NEAR}`, 200, null],
  ['S2', '지하철', '역 검색', 'GET', `/api/subway/stations/search?q=${enc(V.SEARCH_SUB)}`, 200, null],
  ['S3', '지하철', '역 도착', 'GET', `/api/subway/arrivals?name=${enc(V.STATION)}`, 200, nonEmpty('lines')],
  ['S4', '지하철', '빠른 하차·환승', 'GET', `/api/subway/fast?name=${enc(V.STATION)}`, 200, null],
  ['S5', '지하철', '막차', 'GET', `/api/subway/last?name=${enc(V.STATION)}&line=${V.LINE}&updn=${enc(V.UPDN)}`, 200, null],
  ['S6', '지하철', '노선 열차 위치', 'GET', `/api/subway/line?line=${V.LINE}&station=${enc(V.STATION)}&updn=${enc(V.UPDN)}`, 200, null],
  ['S7', '지하철', '지연·무정차 배너', 'GET', `/api/subway/notices?name=${enc(V.STATION)}`, 200, null],
  ['S8', '지하철', '막차 입력 검사 (없는 노선)', 'GET', `/api/subway/last?name=${enc(V.STATION)}&line=9999&updn=${enc(V.UPDN)}`, 400, null],
  // weather
  ['W1', '날씨', '기상청 칸', 'GET', `/api/weather?nx=${V.WX_NX}&ny=${V.WX_NY}`, 200, null],
  ['W2', '날씨', '입력 검사 (범위 밖)', 'GET', '/api/weather?nx=0&ny=0', 400, null],
  // community (read)
  ['C1', '동네', '정류장 소식', 'GET', `/api/community/place?key=${enc(PLACE_BUS)}`, 200, has('reports', 'posts'), { header: ['x-vercel-cache', /HIT|MISS|STALE/] }], // Vercel strips s-maxage from what browsers see; the CDN header shows it's cacheable
  ['C2', '동네', '역 소식', 'GET', `/api/community/place?key=${enc(PLACE_SUB)}`, 200, has('reports', 'posts')],
  ['C3', '동네', '동네 피드', 'GET', `/api/community/feed?keys=${enc(`${PLACE_BUS},${PLACE_SUB}`)}&cat=all`, 200, has('reports', 'posts', 'more')],
  ['C4', '동네', '한 종류만 (질문·답변)', 'GET', `/api/community/feed?keys=${enc(PLACE_SUB)}&cat=question`, 200, has('posts')],
  ['C5', '동네', '피드 입력 검사 (없는 카테고리)', 'GET', `/api/community/feed?keys=${enc(PLACE_BUS)}&cat=nope`, 400, null],
  ['C6', '동네', '소식 입력 검사 (잘못된 장소)', 'GET', '/api/community/place?key=post:1', 400, null],
  ['C7', '동네', '없는 글', 'GET', '/api/community/posts/999999999', 404, null],
  ['C8', '동네', '내 주변 지도 (이야기 핀)', 'GET', `/api/community/near?near=${V.NEAR}&r=1000&cat=all`, 200, d => Array.isArray(d?.stories) || 'stories is not a list'],
  ['C9', '도시데이터', '역 혼잡·근처 사고', 'GET', `/api/city?subway=${encodeURIComponent('강남')}`, 200, d => (Array.isArray(d?.near) && 'place' in d) || 'no place/near'],
  ['C10', '도시데이터', '나쁜 요청', 'GET', '/api/city?bus=x', 400, null],
  // login walls (no cookie → must refuse, nothing written)
  ['A1', '로그인 벽', '내 알림', 'GET', '/api/alerts', 401, null],
  ['A2', '로그인 벽', '지하철 알림', 'GET', '/api/subway/alerts', 401, null],
  ['A3', '로그인 벽', '버스 탔어요', 'GET', '/api/bus/rides', 401, null],
  ['A4', '로그인 벽', '지하철 탔어요', 'GET', '/api/subway/rides', 401, null],
  ['A5', '로그인 벽', '알림 기기 저장', 'POST', '/api/push/subscribe', 401, null, { body: {} }],
  ['A6', '로그인 벽', '동네 내 정보', 'GET', '/api/community/me', 401, null],
  ['A7', '로그인 벽', '내가 쓴 글', 'GET', '/api/community/activity', 401, null],
  ['A8', '로그인 벽', '운영자 API', 'GET', '/api/admin/community', 403, null],
  ['A9', '로그인 벽', '루틴 세트', 'GET', '/api/routines/sets', 401, null],
  ['A10', '로그인 벽', '버스 즐겨찾기', 'GET', '/api/favorites/bus', 401, null],
  ['A11', '로그인 벽', '제보 쓰기', 'POST', '/api/community/reports', 401, null, { body: { place: PLACE_BUS, placeName: 'x', targetId: null, targetName: null, kind: 'full' } }],
  ['A12', '로그인 벽', '글쓰기', 'POST', '/api/community/posts', 401, null, { body: { place: PLACE_BUS, placeName: 'x', category: 'question', body: 'smoke' } }],
  ['A13', '로그인 벽', '신고', 'POST', '/api/community/flag', 401, null, { body: { type: 'post', id: 1, reason: 'spam' } }],
  ['A14', '로그인 벽', '알림 만들기', 'POST', '/api/alerts', 401, null, { body: {} }],
  ['A15', '로그인 벽', '운영자 숨기기', 'PATCH', '/api/admin/community', 403, null, { body: { type: 'post', id: 1, action: 'hide' } }],
  ['A16', '로그인 벽', 'Play 결제 알림 (비밀값 없음)', 'POST', '/api/billing/rtdn', [401, 403], null, { body: {} }],
  ['A17', '로그인 벽', '로그인 상태 (로그아웃)', 'GET', '/api/me', 200, d => d?.user === null || 'user is not null'],
];

async function runCase([id, area, what, method, path, status, check, opt = {}]) {
  const t0 = Date.now();
  try {
    const r = await fetch(B + path, {
      method, redirect: 'manual',
      headers: opt.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    const ms = Date.now() - t0, text = await r.text();
    const want = Array.isArray(status) ? status : [status];
    let ok = want.includes(r.status), note = `${r.status}`;
    if (ok && check?.text) { ok = text.includes(check.text); if (!ok) note += ` · "${check.text}" 없음`; }
    else if (ok && typeof check === 'function') {
      let d = null; try { d = JSON.parse(text); } catch { /* not json */ }
      const res = check(d); if (res !== true) { ok = false; note += ` · ${res}`; }
    }
    if (ok && opt.header) { const h = r.headers.get(opt.header[0]) ?? ''; if (!opt.header[1].test(h)) { ok = false; note += ` · ${opt.header[0]}=${h || '없음'}`; } }
    if (!want.includes(r.status)) note += ` (기대 ${want.join('/')})`;
    return { id, area, what, ok, note, ms };
  } catch (e) { return { id, area, what, ok: false, note: `요청 실패: ${e.message}`, ms: Date.now() - t0 }; }
}

async function dbChecks() {
  const { default: postgres } = await import('postgres');
  const sql = postgres(env.DATABASE_URL, { max: 1, prepare: false });
  const out = [];
  const add = (id, what, ok, note) => out.push({ id, area: 'DB·Worker', what, ok, note, ms: 0 });
  try {
    const tables = (await sql`select table_name from information_schema.tables where table_schema = 'public'`).map(r => r.table_name);
    const need = ['alerts', 'subway_alerts', 'bus_rides', 'subway_rides', 'reports', 'report_votes', 'flags', 'posts', 'comments', 'helpful', 'blocks', 'push_subscriptions', 'api_usage', 'weather_cache'];
    const miss = need.filter(t => !tables.includes(t));
    add('D1', '필요한 테이블', !miss.length, miss.length ? `없음: ${miss.join(',')}` : `${need.length}개 있음`);
    const [cols] = await sql`select count(*)::int n from information_schema.columns where table_name = 'users' and column_name in ('handle', 'banned_at')`;
    add('D2', 'users 닉네임·쓰기 정지 열', cols.n === 2, `${cols.n}/2`);
    const usage = await sql`select api, calls from api_usage where day = (now() at time zone 'Asia/Seoul')::date order by calls desc`;
    add('D3', '오늘 공공데이터 호출 기록 (음수 없어야 함)', usage.length > 0 && usage.every(u => u.calls >= 0), usage.map(u => `${u.api} ${u.calls}`).join(', ') || '오늘 기록 없음');
    const [wx] = await sql`select max(fetched_at) at, count(*)::int n from weather_cache`;
    const wxMin = wx.at ? Math.round((Date.now() - new Date(wx.at).getTime()) / 60000) : null;
    add('D4', '날씨 캐시 최근 갱신', wxMin !== null && wxMin < 180, wxMin === null ? '없음' : `${wx.n}칸, 마지막 ${wxMin}분 전`);
    const [n] = await sql`select (select count(*)::int from alerts where active) a, (select count(*)::int from subway_alerts where active) s,
      (select count(*)::int from bus_rides) br, (select count(*)::int from subway_rides) sr, (select count(*)::int from push_subscriptions) ps,
      (select count(*)::int from reports where expires_at > now() and not hidden) rp, (select count(*)::int from posts) po, (select count(*)::int from users) u`;
    add('D5', '현재 데이터 수 (참고)', true, `사용자 ${n.u}, 켜진 버스 알림 ${n.a}, 지하철 알림 ${n.s}, 탔어요 ${n.br}+${n.sr}, 푸시 기기 ${n.ps}, 살아 있는 제보 ${n.rp}, 글 ${n.po}`);
    const dup = await sql`select user_id::int, count(*)::int n from push_subscriptions group by 1 having count(*) > 1 order by 2 desc`;
    add('D6', '알림 기기 2곳 이상인 사용자 (중복 알림 후보)', true, dup.length ? dup.map(d => `#${d.user_id}: ${d.n}곳`).join(', ') : '없음');
    const [stale] = await sql`select count(*)::int n from reports where expires_at < now() - interval '1 day'`;
    add('D7', '만료 제보 정리 (하루 넘게 남은 것)', true, `${stale.n}개 (제보를 쓸 때 지워져요)`);
    const [city] = await sql`select count(*)::int n, count(*) filter (where updated_at < (select max(updated_at) from city_places) - interval '15 minutes')::int old,
      max(updated_at) > now() - interval '10 hours' alive from city_places`; // asked at 07~09 and 17~22 only
    add('D8', '혼잡도 장소 갱신 (혼자 15분 넘게 뒤처진 곳이 없어야 함)', !!city.alive && !city.old, city.alive ? `${city.n}곳 중 ${city.old}곳 멈춤` : '모두 멈춤');
  } finally { await sql.end(); }
  return out;
}

const results = await Promise.all(CASES.map(runCase));
if (process.argv.includes('--db')) results.push(...await dbChecks());
const pass = results.filter(r => r.ok).length;
console.log(`| ID | 영역 | 확인 | 결과 | 응답 | ms |\n|---|---|---|---|---|---|`);
for (const r of results) console.log(`| ${r.id} | ${r.area} | ${r.what} | ${r.ok ? '✅' : '❌'} | ${r.note} | ${r.ms || ''} |`);
console.log(`\n${pass}/${results.length} 통과 · ${B} · ${new Date().toISOString()}`);
process.exitCode = pass === results.length ? 0 : 1;
