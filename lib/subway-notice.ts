// 지하철 지연·무정차 알림: 서울교통공사 지하철알림정보 (data.go.kr 15144070, 1–8호선). Worker fetches, the station screen reads the DB.
// Plan: docs/superpowers/plans/2026-11-15-subway-delay-alert-plan.md.

export type Notice = {
  id: string; lines: string[]; stnCodes: string[]; updn: string; title: string; body: string;
  kind: string; nonstop: boolean; startsAt: number; endsAt: number | null; // epoch ms
};
/** A user who may get notice pushes: lines they ride (alerts + favorites), pushes sent today, notice ids already sent. */
export type NoticeUser = { userId: number; lines: string[]; todayCount: number; sent: string[] };

const API = 'https://apis.data.go.kr/B553766/ntce/getNtceList';
const KST = 9 * 3600_000;
const AFTER_END_MS = 30 * 60_000; // keep showing a notice 30 min after it ends
const NO_END_MS = 3 * 3600_000; // notices without an end time count as over 3 h after they start
const MAX_PER_DAY = 3;
const PUSH_FROM_MIN = 5 * 60 + 30; // 05:30 KST; until midnight
const BODY_MAX = 60;
// shortcut: guessed from titles until real noftSeCd values are known (plan §5 step 0), then switch to the code table.
const URGENT = /지연|운행 ?(중단|중지|조정)|사고|고장|장애|무정차|운행 ?불가/;

const ymd = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10).replace(/-/g, '');

/** Notices whose 알림 발생일 is yesterday or today (KST). */
export function ntceUrl(key: string, now: Date): string {
  const t = now.getTime();
  const q = new URLSearchParams({ serviceKey: key, dataType: 'JSON', pageNo: '1', numOfRows: '100',
    srchStartNoftOcrnYmd: ymd(t - 86_400_000), srchEndNoftOcrnYmd: ymd(t) });
  return `${API}?${q}`;
}

/** "2026-11-15T08:12:00" or "2026-11-15 08:12:00" (KST, no zone) → epoch ms. */
function kstMs(s: unknown): number | null {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return null;
  const ms = Date.parse(`${s.slice(0, 10)}T${s.slice(11, 19).padEnd(8, ':00').slice(0, 8)}+09:00`);
  return isNaN(ms) ? null : ms;
}

const list = (s: unknown) => (typeof s === 'string' ? s.split(',').map(x => x.trim()).filter(Boolean) : []);
const lineName = (s: string) => s.replace(/^0?(\d)\s*(호선)?$/, '$1호선').replace(/^0(\d)호선$/, '$1호선');
const clean = (s: unknown) => (typeof s === 'string' ? s : '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

async function noticeId(title: string, startsAt: number, lines: string[]): Promise<string> {
  const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${title}|${startsAt}|${lines.join(',')}`));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** getNtceList JSON → notices; [] when there are none; null on an error answer (bad key, quota, garbage). */
export async function noticesFromApi(json: unknown): Promise<Notice[] | null> {
  const res = (json as any)?.response;
  const code = res?.header?.resultCode;
  if (code === '03') return []; // NODATA_ERROR
  if (code !== '00') return null;
  const raw = res?.body?.items?.item;
  const items: any[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const out: Notice[] = [];
  for (const it of items) {
    const startsAt = kstMs(it.xcseSitnBgngDt) ?? kstMs(it.noftOcrnDt);
    const title = clean(it.noftTtl);
    if (startsAt === null || !title) continue;
    const lines = list(it.lineNmLst).map(lineName);
    out.push({
      id: await noticeId(title, startsAt, lines), lines, stnCodes: list(it.stnSctnCdLst), updn: list(it.upbdnbSe).join(','),
      title, body: clean(it.noftCn), kind: String(it.noftSeCd ?? ''), nonstop: it.nonstopYn === 'Y', startsAt, endsAt: kstMs(it.xcseSitnEndDt),
    });
  }
  return out;
}

export const isUrgent = (n: Notice) => n.nonstop || URGENT.test(`${n.title} ${n.body}`);

export const activeAt = (n: Notice, now: number) =>
  n.startsAt <= now && now < (n.endsAt === null ? n.startsAt + NO_END_MS : n.endsAt + AFTER_END_MS);

/** What the station screen shows: active notices on its lines; a nonstop notice for this very station first, then newest. */
export function forStation(notices: Notice[], lines: string[], codes: string[], now: number): Notice[] {
  const here = (n: Notice) => n.nonstop && n.stnCodes.some(c => codes.includes(c));
  return notices.filter(n => activeAt(n, now) && n.lines.some(l => lines.includes(l)))
    .sort((a, b) => Number(here(b)) - Number(here(a)) || b.startsAt - a.startsAt);
}

/** Who gets which push now: urgent active notices, users riding that line, once per notice, ≤ 3 a day, 05:30–24:00 KST only. */
export function noticeTargets(notices: Notice[], users: NoticeUser[], now: number): { userId: number; notice: Notice }[] {
  const min = Math.floor(((now + KST) % 86_400_000) / 60_000);
  if (min < PUSH_FROM_MIN) return [];
  const hot = notices.filter(n => isUrgent(n) && activeAt(n, now));
  const out: { userId: number; notice: Notice }[] = [];
  for (const u of users) {
    let left = MAX_PER_DAY - u.todayCount;
    for (const n of hot) {
      if (left <= 0) break;
      if (u.sent.includes(n.id) || !n.lines.some(l => u.lines.includes(l))) continue;
      out.push({ userId: u.userId, notice: n });
      left--;
    }
  }
  return out;
}

const hhmm = (ms: number) => new Date(ms + KST).toISOString().slice(11, 16);

/** Push text: first line = notification title. */
export function noticeMessage(n: Notice): string {
  const body = n.body.length > BODY_MAX ? `${n.body.slice(0, BODY_MAX - 1)}…` : n.body;
  return `${n.nonstop ? '⛔' : '⚠️'} ${n.title}\n${hhmm(n.startsAt)}부터${body ? ` · ${body}` : ''}`;
}
