// 지하철 지연·무정차 알림: 서울교통공사 지하철알림정보 (data.go.kr 15144070, 1–8호선). Worker fetches, the station screen reads the DB.
// Plan: docs/superpowers/plans/2026-11-15-subway-delay-alert-plan.md.

export type Notice = {
  id: string; lines: string[]; stnCodes: string[]; updn: string; title: string; body: string;
  kind: string; nonstop: boolean; startsAt: number; endsAt: number | null; // epoch ms; startsAt = situation start, else notice time
};
/** A user who may get notice pushes: lines they ride (alerts + favorites), pushes sent today, notice ids already sent. */
export type NoticeUser = { userId: number; lines: string[]; todayCount: number; sent: string[] };

const API = 'https://apis.data.go.kr/B553766/ntce/getNtceList';
const KST = 9 * 3600_000;
const AFTER_END_MS = 30 * 60_000; // keep showing a notice 30 min after it ends (and a "정상운행" notice for 30 min)
const NO_END_MS = 3 * 3600_000; // most notices have no end time: over 3 h after the (last) posting unless resolved sooner
const MAX_PER_DAY = 3;
const PUSH_FROM_MIN = 5 * 60 + 30; // 05:30 KST; until midnight
const BODY_MAX = 60;
// noftSeCd, read off 1,316 real notices: 1 화재·연기, 2 차량고장, 3 탈선·사고, 4 신호·전력 장애, 5 지연, 6 무정차·혼잡,
// 7 운행계획 조정, 8 명절·행사 특별운행. 1–6 are incidents (pushed); 7–8 are planned (banner only).
const INCIDENT = new Set(['1', '2', '3', '4', '5', '6']);
const URGENT_WORDS = /지연|운행 ?(중단|중지)|사고|고장|장애|무정차|탈선|화재|연기/; // when a notice comes without a code
const RESOLVED = /조치 ?완료|복구 ?완료|점검 ?완료|정상 ?운행|운행 ?재개|종료|해제/;

const ymd = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10).replace(/-/g, '');

/** Notices whose 알림 발생일 is yesterday or today (KST).
 * shortcut: planned notices posted days ahead (kind 7–8) are missed once they start; fine while they're banner-only. */
export function ntceUrl(key: string, now: Date): string {
  const t = now.getTime();
  const q = new URLSearchParams({ dataType: 'JSON', pageNo: '1', numOfRows: '100',
    srchStartNoftOcrnYmd: ymd(t - 86_400_000), srchEndNoftOcrnYmd: ymd(t) });
  return `${API}?serviceKey=${key}&${q}`; // key is already URL-encoded: append raw (like lib/gbis.ts)
}

/** "2026-11-15T08:12:00" (KST, no zone) → epoch ms. */
function kstMs(s: unknown): number | null {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return null;
  const ms = Date.parse(`${s.slice(0, 10)}T${s.slice(11, 16)}:${s.slice(17, 19) || '00'}+09:00`);
  return isNaN(ms) ? null : ms;
}

const list = (s: unknown) => (typeof s === 'string' ? s.split(',').map(x => x.trim()).filter(Boolean) : []);
const lineName = (s: string) => s.replace(/^0?(\d)\s*(호선)?$/, '$1호선');
const clean = (s: unknown) => (typeof s === 'string' ? s : '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
  .replace(/\s*\[서울교통공사\]\s*/g, ' ').replace(/\s*\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, '').trim(); // the API appends "11-01 14:16:20"

/** Same title on the same lines on the same KST day = one notice (the API re-posts updates under the same title). */
async function noticeId(title: string, lines: string[], at: number): Promise<string> {
  const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${title}|${lines.join(',')}|${ymd(at)}`));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** getNtceList JSON → notices (one per id, the latest posting); [] when there are none; null on an error answer. */
export async function noticesFromApi(json: unknown): Promise<Notice[] | null> {
  const res = (json as any)?.response;
  const code = res?.header?.resultCode;
  if (code === '03') return []; // NODATA_ERROR
  if (code !== '00') return null;
  const raw = res?.body?.items?.item;
  const items: any[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const byId = new Map<string, Notice>();
  for (const it of items) {
    const startsAt = kstMs(it.xcseSitnBgngDt) ?? kstMs(it.noftOcrnDt);
    const title = clean(it.noftTtl);
    if (startsAt === null || !title) continue;
    const lines = list(it.lineNmLst).map(lineName);
    const n: Notice = {
      id: await noticeId(title, lines, startsAt), lines, stnCodes: list(it.stnSctnCdLst), updn: list(it.upbdnbSe).join(','),
      title, body: clean(it.noftCn), kind: String(it.noftSeCd ?? ''), nonstop: it.nonstopYn === 'Y', startsAt, endsAt: kstMs(it.xcseSitnEndDt),
    };
    const prev = byId.get(n.id);
    if (!prev || prev.startsAt < n.startsAt) byId.set(n.id, n);
  }
  return [...byId.values()];
}

export const isResolved = (n: Notice) => RESOLVED.test(n.title);

export const isUrgent = (n: Notice) =>
  !isResolved(n) && (n.nonstop || INCIDENT.has(n.kind) || (!n.kind && URGENT_WORDS.test(`${n.title} ${n.body}`)));

export function activeAt(n: Notice, now: number): boolean {
  const end = isResolved(n) ? n.startsAt + AFTER_END_MS : n.endsAt !== null ? n.endsAt + AFTER_END_MS : n.startsAt + NO_END_MS;
  return n.startsAt <= now && now < end;
}

const overlap = (a: string[], b: string[]) => a.some(x => b.includes(x));
const allStations = (n: Notice) => !n.stnCodes.length || n.stnCodes.includes('전구간');

/** An incident is over once a later "조치완료 / 정상운행" notice covers its line and stations. */
const resolvedBy = (n: Notice, all: Notice[]) => !isResolved(n) && all.some(r => isResolved(r) && r.startsAt > n.startsAt
  && overlap(r.lines, n.lines) && (allStations(r) || allStations(n) || overlap(r.stnCodes, n.stnCodes)));

/** Notices in force now (active, not resolved by a later notice). */
export const liveNotices = (all: Notice[], now: number) => all.filter(n => activeAt(n, now) && !resolvedBy(n, all));

/** What the station screen shows: live notices on its lines; a nonstop notice for this very station first, then newest. */
export function forStation(notices: Notice[], lines: string[], codes: string[], now: number): Notice[] {
  const here = (n: Notice) => n.nonstop && n.stnCodes.some(c => codes.includes(c));
  return liveNotices(notices, now).filter(n => overlap(n.lines, lines))
    .sort((a, b) => Number(here(b)) - Number(here(a)) || b.startsAt - a.startsAt);
}

/** Notices worth a push right now. */
export const pushableNotices = (all: Notice[], now: number) => liveNotices(all, now).filter(isUrgent);

/** Who gets which push now (hot = pushableNotices): riders of that line, once per notice, ≤ 3 a day, 05:30–24:00 KST only. */
export function noticeTargets(hot: Notice[], users: NoticeUser[], now: number): { userId: number; notice: Notice }[] {
  const min = Math.floor(((now + KST) % 86_400_000) / 60_000);
  if (min < PUSH_FROM_MIN) return [];
  const out: { userId: number; notice: Notice }[] = [];
  for (const u of users) {
    let left = MAX_PER_DAY - u.todayCount;
    for (const n of hot) {
      if (left <= 0) break;
      if (u.sent.includes(n.id) || !overlap(n.lines, u.lines)) continue;
      out.push({ userId: u.userId, notice: n });
      left--;
    }
  }
  return out;
}

export const kstClock = (ms: number) => new Date(ms + KST).toISOString().slice(11, 16);

/** Push text: first line = notification title. */
export function noticeMessage(n: Notice): string {
  const body = n.body.length > BODY_MAX ? `${n.body.slice(0, BODY_MAX - 1)}…` : n.body;
  return `${n.nonstop ? '⛔' : '⚠️'} ${n.title}\n${kstClock(n.startsAt)}${body ? ` · ${body}` : ''}`;
}
