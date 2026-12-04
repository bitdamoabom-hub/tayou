// 길 위 제보 (1단계) and 길 위 이야기 (2단계): kinds, lifetimes, input checks, 닉네임, 내 장소, and the lines the screens show. Pure.
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §2, §9. No pushes: reports are only read on screen.
// Shown words come from lib/i18n/dict/town.ts (t: Tr, Korean by default for callers that don't pass one); API errors take the request's lang.
import { tFor, type Key, type Lang, type Tr } from './i18n/index.ts';
import { stopKeyOf, type Region } from './region.ts';

const KO = tFor('ko');

export type Mode = 'bus' | 'subway';
type Tone = 'bad' | 'warn' | 'ok';
type Kind = { mode: Mode; short: string; emoji: string; ttl: number; tone: Tone; car?: true };

/** Report buttons. ttl in minutes: crowding an hour, delays 90 minutes, closures 3 hours (+30 per 저도요). */
export const KINDS: Record<string, Kind> = {
  // short: the Korean chip word, kept for screens not yet translated (HomePicker, RideAsk); translated text = reportLabel / reportShort.
  full: { mode: 'bus', short: '만차', emoji: '🚫', ttl: 60, tone: 'bad' },
  crowded: { mode: 'bus', short: '붐빔', emoji: '😣', ttl: 60, tone: 'warn' },
  seats: { mode: 'bus', short: '자리', emoji: '💺', ttl: 60, tone: 'ok' },
  late: { mode: 'bus', short: '늦음', emoji: '⏱', ttl: 90, tone: 'warn' },
  detour: { mode: 'bus', short: '우회', emoji: '🚧', ttl: 180, tone: 'warn' },
  closed: { mode: 'bus', short: '이용 불가', emoji: '⛔', ttl: 180, tone: 'bad' },
  packed: { mode: 'subway', short: '붐빔', emoji: '😣', ttl: 60, tone: 'warn', car: true },
  roomy: { mode: 'subway', short: '여유', emoji: '🙂', ttl: 60, tone: 'ok', car: true },
  delay: { mode: 'subway', short: '지연', emoji: '⏱', ttl: 90, tone: 'warn' },
  cold: { mode: 'subway', short: '추워요', emoji: '🥶', ttl: 60, tone: 'warn' },
  hot: { mode: 'subway', short: '더워요', emoji: '🥵', ttl: 60, tone: 'warn' },
  stopped: { mode: 'subway', short: '무정차', emoji: '⛔', ttl: 180, tone: 'bad' },
};
/** A report kind's button text ("만차라 지나갔어요") and chip word ("만차"); unknown kinds read 제보. */
export const reportLabel = (kind: string, t: Tr = KO) => t(KINDS[kind] ? `town.kind.${kind}` as Key : 'town.report');
export const reportShort = (kind: string, t: Tr = KO) => t(KINDS[kind] ? `town.kindShort.${kind}` as Key : 'town.report');
export const kindsOf = (mode: Mode) => Object.entries(KINDS).filter(([, k]) => k.mode === mode);
export const ttlMin = (kind: string) => KINDS[kind]?.ttl ?? 60;
export const VOTE_MIN = 30;
export const HOURLY_LIMIT = 10;

/** bus_stop:<region>:<station id>, subway_station:<station name>, or dong:<법정동 code> (posts only: mode null = no reports). */
/** 타유 운영: the one board for 문의·건의 (내 정보 › 문의·건의하기). Posts there are public like any 동네 글; the operator answers in comments. */
export const BOARD = { key: 'board:tayou', name: '타유 운영' } as const;

export function parsePlace(key: unknown): { kind: 'bus_stop' | 'subway_station' | 'dong' | 'board'; mode: Mode | null } | null {
  if (typeof key !== 'string') return null;
  if (key.startsWith('bus_stop:') && stopKeyOf(key.slice(9))) return { kind: 'bus_stop', mode: 'bus' };
  if (/^subway_station:[가-힣A-Za-z0-9·()]{1,30}$/.test(key)) return { kind: 'subway_station', mode: 'subway' };
  if (/^dong:\d{10}$/.test(key)) return { kind: 'dong', mode: null };
  if (key === BOARD.key) return { kind: 'board', mode: null };
  return null;
}

const SIDO: Record<string, string> = { 서울특별시: '서울', 경기도: '경기', 인천광역시: '인천', 대전광역시: '대전', 경기: '경기', 서울: '서울', 인천: '인천' };
type RegionDoc = { region_type: string; code: string; region_1depth_name: string; region_2depth_name: string; region_3depth_name: string };
/** My 동네 from Kakao's coord2RegionCode (법정동, "서초동"); the area line for the 동네 tab's header. null = no 동 there. */
export function dongPlace(docs: RegionDoc[] | null | undefined): { key: string; name: string; area: string } | null {
  const b = docs?.find(d => d.region_type === 'B');
  if (!b?.region_3depth_name || !/^\d{10}$/.test(b.code)) return null;
  const area = [SIDO[b.region_1depth_name] ?? b.region_1depth_name, b.region_2depth_name, b.region_3depth_name].filter(Boolean).join(' ');
  return { key: `dong:${b.code}`, name: b.region_3depth_name, area };
}

// shortcut: a short swear list, not a real filter; flags (3 = hidden) and the operator screen catch the rest.
const SWEAR = /시발|씨발|ㅅㅂ|병신|ㅄ|좆|개새끼|지랄|존나|씹|느금|니미/;

/** Phone numbers, links, account numbers and swear words are refused (spam, personal data, abuse). */
export function blockedText(s: string): boolean {
  const digits = s.replace(/[\s.-]/g, '');
  return /01[016789]\d{7,8}/.test(digits) || /\d{10,}/.test(digits)
    || /https?:|www\.|[a-z0-9-]+\.(com|net|kr|co|io|me|ly|gl)\b/i.test(s) || SWEAR.test(s.replace(/\s/g, ''));
}

export type ReportInput = { place: string; placeName: string; targetId: string | null; targetName: string | null; kind: string; car: string | null; note: string | null };
const short = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** The POST /api/community/reports body. targetId = bus route id or `<lineId>:<updn>`; null = the whole stop. */
export function parseReportInput(b: any, lang: Lang = 'ko'): { ok: true; value: ReportInput } | { ok: false; error: string } {
  const tr = tFor(lang);
  const bad = { ok: false as const, error: tr('err.bad') };
  const place = b && typeof b === 'object' ? parsePlace(b.place) : null;
  const kind = place && KINDS[b.kind];
  if (!place || !kind || kind.mode !== place.mode || !short(b.placeName, 40)) return bad;
  const target = b.targetId == null && b.targetName == null ? null
    : short(b.targetId, 24) && /^[\w:가-힣]+$/.test(b.targetId) && short(b.targetName, 20) ? { id: b.targetId as string, name: b.targetName as string } : undefined;
  if (target === undefined) return bad;
  if (b.car != null && (!kind.car || typeof b.car !== 'string' || !/^\d{1,2}-\d$/.test(b.car))) return bad;
  const note = typeof b.note === 'string' ? b.note.trim() : '';
  if (b.note != null && typeof b.note !== 'string') return bad;
  if (note.length > 60) return { ok: false, error: tr('err.noteMax') };
  if (note && blockedText(note)) return { ok: false, error: tr('err.noteBlocked') };
  return { ok: true, value: { place: b.place, placeName: b.placeName.trim(), targetId: target?.id ?? null, targetName: target?.name ?? null, kind: b.kind, car: b.car ?? null, note: note || null } };
}

/** A report as GET /api/community/place returns it (active ones only). */
export type ReportRow = { id: number; targetId: string | null; targetName: string | null; kind: string; car: string | null; note: string | null; createdAt: string; votes: number };
/** Reports of one kind about one target: one line. id = the newest (저도요 goes there); ids = all of them; count = reports + 저도요. */
export type ReportGroup = { id: number; ids: number[]; targetId: string | null; targetName: string | null; kind: string; car: string | null; note: string | null; count: number; at: string };

/** 동네 tab and home's 내 길 소식: each place's reports grouped on their own, the place's name leading the note line, newest first. */
export function groupByPlace(rows: (ReportRow & { place: string; placeName: string })[]): ReportGroup[] {
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.place, [...(by.get(r.place) ?? []), r]);
  return [...by.values()].flatMap(rs => groupReports(rs).map(g => ({ ...g, note: [rs[0].placeName, g.note].filter(Boolean).join(' · ') })))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function groupReports(rows: ReportRow[]): ReportGroup[] {
  const by = new Map<string, ReportGroup>();
  for (const r of [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))) {
    const k = `${r.targetId ?? ''}|${r.kind}`, g = by.get(k);
    if (g) { g.ids.push(r.id); g.count += 1 + r.votes; g.car ??= r.car; g.note ??= r.note; }
    else by.set(k, { id: r.id, ids: [r.id], targetId: r.targetId, targetName: r.targetName, kind: r.kind, car: r.car, note: r.note, count: 1 + r.votes, at: r.createdAt });
  }
  return [...by.values()];
}

/** My own active reports (GET /api/community/reports). Asked apart from the place lists: those are shared by everyone on the CDN. */
export type MyReport = ReportInput & { id: number };
/** My report in a line, which may hold other people's too. */
export const myReportIn = <T extends { id: number }>(g: ReportGroup, mine: T[]): T | undefined => mine.find(m => g.ids.includes(m.id));

export function agoText(at: number, now: number, t: Tr = KO): string {
  const m = Math.floor((now - at) / 60_000);
  const d = Math.floor(m / 1440);
  return m < 1 ? t('town.ago.now') : m < 60 ? t('town.ago.min', { n: m }) : m < 1440 ? t('town.ago.hour', { n: Math.floor(m / 60) })
    : d === 1 ? t('town.ago.yesterday') : t('town.ago.day', { n: d });
}

export type TickerItem = { emoji: string; text: string; meta: string };
const POST_TICK_MS = 24 * 3600_000;
/** The live line under the stop's header: active reports and the last day's posts, newest first, at most 6. */
export function tickerItems(groups: ReportGroup[], posts: PostRow[], now: number, t: Tr = KO): TickerItem[] {
  const reps = groups.map(g => {
    const k = KINDS[g.kind];
    return { t: Date.parse(g.at), item: {
      emoji: k?.emoji ?? '📣',
      text: [g.targetName, reportLabel(g.kind, t)].filter(Boolean).join(' ') + (g.car ? ` · ${t('town.car', { car: g.car })}` : ''),
      meta: [g.count > 1 ? t('town.people', { n: g.count }) : null, agoText(Date.parse(g.at), now, t)].filter(Boolean).join(' · '),
    } };
  });
  const ps = posts.filter(p => now - Date.parse(p.createdAt) < POST_TICK_MS)
    .map(p => ({ t: Date.parse(p.createdAt), item: { emoji: kindEmoji(p.category), text: snippet(p.title ?? p.body, 40), meta: agoText(Date.parse(p.createdAt), now, t) } }));
  return [...reps, ...ps].sort((a, b) => b.t - a.t).slice(0, 6).map(x => x.item);
}

/** First line of a text, cut to n characters. */
export const snippet = (s: string, n: number) => { const l = s.trim().split('\n')[0]; return l.length > n ? `${l.slice(0, n)}…` : l; };

/** Chips on a bus card or a subway direction: "만차 3", "자리 1". */
export function chipsFor(groups: ReportGroup[], targetId: string, t: Tr = KO): { text: string; tone: Tone }[] {
  return groups.filter(g => g.targetId === targetId && KINDS[g.kind])
    .map(g => ({ text: `${reportShort(g.kind, t)} ${g.count}`, tone: KINDS[g.kind].tone }));
}

// ── 2단계: 길 위 이야기 ──────────────────────────────────────────────────────────────────────────

/** 동네 이야기 kinds a new post can take, in the write sheet's order (user's design, 11-23). Names: kindLabel (town.cat.<kind>). */
export const CATEGORIES: Record<string, { emoji: string }> = {
  food: { emoji: '🍙' },
  life: { emoji: '🛍️' },
  daily: { emoji: '❤️' },
  question: { emoji: '❓' },
  news: { emoji: '📢' },
};
/** Kinds new posts can no longer take (before 11-23); older posts keep their name. */
const OLD_CATEGORIES: Record<string, { emoji: string }> = { lost: { emoji: '🔎' }, safety: { emoji: '⚠️' } };
/** 지도에서 바로 제보: an event location is required and the pin leaves the map after `hours` (spec 2026-11-20-map-report-design.md).
 *  official = also show the 안전신문고 link (타유 only tells neighbours; it isn't an official report). */
export const SPOTS: Record<string, { emoji: string; hours: number; official?: true }> = {
  parking: { emoji: '🚗', hours: 24, official: true },
  hazard: { emoji: '🚧', hours: 72, official: true },
  animal: { emoji: '🐕', hours: 24 * 7 },
  found: { emoji: '👜', hours: 24 * 14 },
  stop_issue: { emoji: '🚏', hours: 72 },
  boarding: { emoji: '🚗', hours: 72 },
};
/** Any post kind's name and emoji (map reports and the old categories). */
export const kindLabel = (cat: string, t: Tr = KO) => t(SPOTS[cat] || CATEGORIES[cat] || OLD_CATEGORIES[cat] ? `town.cat.${cat}` as Key : 'town.story');
export const kindEmoji = (cat: string) => SPOTS[cat]?.emoji ?? CATEGORIES[cat]?.emoji ?? OLD_CATEGORIES[cat]?.emoji ?? '💬';
/** When a map report's pin leaves the map; null = the old categories, which stay. */
export const spotEnds = (cat: string, now: Date) => (SPOTS[cat] ? new Date(now.getTime() + SPOTS[cat].hours * 3600_000) : null);
/** 서울·경기·인천 (with the islands) and 대전 as boxes: event locations outside them are refused. */
const AREAS = [[36.9, 38.3, 125.9, 127.9], [36.18, 36.51, 127.24, 127.57]];
export const inArea = (p: { lat: number; lng: number }) => AREAS.some(([s, n, w, e]) => p.lat >= s && p.lat <= n && p.lng >= w && p.lng <= e);
export const TITLE_MAX = 40, SPOT_MAX = 60;
export const POST_MAX = 500;
export const COMMENT_MAX = 300;
export const DAILY_POSTS = 5;
export const NEW_USER_POSTS = 1; // first 24 hours after sign-up
export const DAILY_COMMENTS = 30;
export const FEED_PAGE = 20;
/** 동네 tab "내 위치 주변" radius chips (metres); 1km first. */
export const TOWN_RADII = [500, 1000, 2000] as const;
export const TOWN_RADIUS = 1000;
/** A pin on the 동네 map: every station in the radius, and the bus stops with posts (30 days) or live reports. */
export type TownPin = { key: string; name: string; mode: Mode; lng: number; lat: number; dist: number; posts: number; reports: number;
  region: Region | null; id: string | null; mobile_no: string | null };
/** A post photo's public URL (tayou-photos Worker). */
export const photoUrl = (key: string) => `${process.env.NEXT_PUBLIC_PHOTO_URL ?? ''}/p/${key}`;
/** A map report past its time (지난 제보): still listed, off the map. */
export const spotPast = (p: { endsAt: string | null }, now: number) => !!p.endsAt && Date.parse(p.endsAt) <= now;
/** A live map report (지도에서 바로 제보) in the radius: its first photo's key, if any. */
export type SpotPin = { id: number; category: string; title: string; lat: number; lng: number; dist: number; photo: string | null; createdAt: string };

/** A 동네 이야기 post with its exact location (not a map report), as a pin on the 동네 map. title = its title or its body's first line. */
export type StoryPin = { id: number; category: string; title: string; lat: number; lng: number; dist: number; photo: string | null; createdAt: string };
/** Which kinds' story pins the 동네 map shows under a chip: one kind, none for 교통 제보, every kind a new post can take for 전체. */
export const storyKinds = (cat: string): string[] => (cat === 'all' ? Object.keys(CATEGORIES) : CATEGORIES[cat] ? [cat] : []);
/** The 동네 map's layer switches (localStorage town-layers); all on by default. */
export type TownLayers = { story: boolean; spot: boolean; stop: boolean; acc: boolean };
export const TOWN_LAYERS: TownLayers = { story: true, spot: true, stop: true, acc: true };
export function readLayers(raw: string | null): TownLayers {
  let v: any = null;
  try { v = raw ? JSON.parse(raw) : null; } catch { /* broken: defaults */ }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...TOWN_LAYERS };
  const on = (k: keyof TownLayers) => (typeof v[k] === 'boolean' ? v[k] : true);
  return { story: on('story'), spot: on('spot'), stop: on('stop'), acc: on('acc') };
}
/** The sheet title's LIVE n: 교통 제보 lines plus live map reports plus 서울시 live incidents (not long closures; hidden at 0). */
export const liveCount = (reportGroups: number, spots: number, liveIncidents = 0) => reportGroups + spots + liveIncidents;

/** A post as the place, feed and post APIs return it. author = an opaque key for hiding blocked people (never the user id). */
export type PostRow = { id: number; place: string; placeName: string; category: string; body: string; routeName: string | null; happenedAt: string | null;
  walkMin: number | null; helpful: number; comments: number; createdAt: string; handle: string; author: string;
  title: string | null; spot: string | null; at: LatLngT | null; endsAt: string | null; photos: string[] };
type LatLngT = { lat: number; lng: number };
export type PostInput = { place: string; placeName: string; category: string; title: string; body: string; routeName: string | null;
  happenedAt: string | null; walkMin: number | null; at: LatLngT | null; spot: string | null };

const given = (v: unknown) => v != null && v !== '';

/** The POST /api/community/posts body: a title (1–40) and a body (0–500); map reports also an event location inArea and
 *  its address line. 맛집·카페 keeps a walk in minutes. (Route and time were for 분실물, which new posts can't take since 11-23.) */
export function parsePostInput(b: any, lang: Lang = 'ko'): { ok: true; value: PostInput } | { ok: false; error: string } {
  const tr = tFor(lang);
  const bad = { ok: false as const, error: tr('err.bad') };
  if (!b || typeof b !== 'object' || !parsePlace(b.place) || !short(b.placeName, 40) || !(CATEGORIES[b.category] || SPOTS[b.category])
    || typeof b.body !== 'string' || !short(b.title, TITLE_MAX)) return bad;
  const body = b.body.trim(), title = b.title.trim();
  if (body.length > POST_MAX) return { ok: false, error: tr('err.postMax') };
  const at = b.at ?? null;
  if (at !== null && (typeof at !== 'object' || !Number.isFinite(at.lat) || !Number.isFinite(at.lng) || !inArea(at))) return bad;
  if (SPOTS[b.category] && !at) return bad;
  const board = b.place === BOARD.key;
  if (board && (!CATEGORIES[b.category] || at)) return bad; // 문의·건의: no map reports, no location
  const spot = at && given(b.spot) ? b.spot : null;
  if (spot !== null && !short(spot, SPOT_MAX)) return bad;
  const walkMin = b.category === 'food' && given(b.walkMin) ? b.walkMin : null;
  if (walkMin !== null && (!Number.isInteger(walkMin) || walkMin < 0 || walkMin > 60)) return bad;
  if (blockedText(title) || blockedText(body)) return { ok: false, error: tr('err.textBlocked') };
  return { ok: true, value: { place: b.place, placeName: board ? BOARD.name : b.placeName.trim(), category: b.category, title, body, routeName: null,
    happenedAt: null, walkMin, at: at && { lat: at.lat, lng: at.lng }, spot: spot?.trim() ?? null } };
}

export function parseCommentInput(b: any, lang: Lang = 'ko'): { ok: true; value: { body: string } } | { ok: false; error: string } {
  const tr = tFor(lang);
  if (!b || typeof b.body !== 'string' || !b.body.trim()) return { ok: false, error: tr('err.bad') };
  const body = b.body.trim();
  if (body.length > COMMENT_MAX) return { ok: false, error: tr('err.commentMax') };
  if (blockedText(body)) return { ok: false, error: tr('err.textBlocked') };
  return { ok: true, value: { body } };
}

/** 닉네임: 2–12 Korean letters, Latin letters or digits, single spaces inside. null = not allowed. */
export function parseHandle(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const h = v.trim().replace(/\s+/g, ' ');
  return /^[가-힣A-Za-z0-9 ]{2,12}$/.test(h) && !blockedText(h) ? h : null;
}

const COLORS = ['파란', '초록', '노란', '빨간', '하얀', '보라', '주황', '하늘'];
const THINGS = ['버스', '열차', '정류장', '역'];
/** The name a first post gets: "파란버스 4821". The server retries on a clash. */
export const autoHandle = (rand: () => number) =>
  `${COLORS[Math.floor(rand() * COLORS.length)]}${THINGS[Math.floor(rand() * THINGS.length)]} ${1000 + Math.floor(rand() * 9000)}`;

export type MyPlace = { key: string; name: string; mode: Mode | 'dong' };
const MY_PLACES_MAX = 12;
/** 내 장소: favorites, then stops and stations with alerts. Nothing to register; the 동네 tab and home read these. */
export function myPlaces(
  busFavs: { region: string; id: string; name: string; alias?: string }[], subFavs: { name: string; alias?: string }[],
  alerts: { region: string; station_id: string; station_name: string }[], subAlerts: { name: string }[],
): MyPlace[] {
  const out = new Map<string, MyPlace>();
  const stationName = (n: string) => (n.endsWith('역') ? n : `${n}역`);
  const add = (p: MyPlace) => { if (!out.has(p.key) && parsePlace(p.key)) out.set(p.key, p); };
  for (const f of busFavs) add({ key: `bus_stop:${f.region}:${f.id}`, name: f.alias || f.name, mode: 'bus' });
  for (const f of subFavs) add({ key: `subway_station:${f.name}`, name: f.alias || stationName(f.name), mode: 'subway' });
  for (const a of alerts) add({ key: `bus_stop:${a.region}:${a.station_id}`, name: a.station_name, mode: 'bus' });
  for (const a of subAlerts) add({ key: `subway_station:${a.name}`, name: stationName(a.name), mode: 'subway' });
  return [...out.values()].slice(0, MY_PLACES_MAX);
}
