// Hidden Gems 5-tier engine (0 · 100 · 1,000 · 10,000 · 100,000), keywords, situation/value voting, and shared types.
// Pure TS (no React / DB imports) so both server APIs and client screens use the exact same rules.
import type { Lang } from './i18n/index.ts';
import type { PickText } from './food-picks.ts';

export type TierLevel = 1 | 2 | 3 | 4 | 5;

export type TierDef = {
  level: TierLevel;
  id: string;
  emoji: string;
  label: string;
  min: number;
  next: number | null;
  color: string;
};

export type TierState = TierDef & {
  score: number;
  /** 0..1 progress within the current tier toward `next` (1 at max tier). */
  progress: number;
  /** Remaining points to reach the next tier, or null at max tier. */
  toNext: number | null;
};

/** 5-tier scale for restaurants by cumulative +1 recommendations: 0 / 100 / 1,000 / 10,000 / 100,000. */
export const SHOP_TIERS: readonly TierDef[] = [
  { level: 1, id: 'gem',    emoji: '🌱', label: '숨은 보석',       min: 0,      next: 100,    color: '#16a34a' },
  { level: 2, id: 'hot',    emoji: '🔥', label: '입소문 찐맛집',   min: 100,    next: 1000,   color: '#ea580c' },
  { level: 3, id: 'legend', emoji: '🏅', label: '동네 레전드',     min: 1000,   next: 10000,  color: '#2563eb' },
  { level: 4, id: 'master', emoji: '💎', label: '지역 대표 맛집',  min: 10000,  next: 100000, color: '#7c3aed' },
  { level: 5, id: 'hall',   emoji: '👑', label: '타유 명예의 전당', min: 100000, next: null,   color: '#d97706' },
] as const;

/** 5-tier scale for submitters (scouts) by approved picks + received +1 votes: 0 / 100 / 1,000 / 10,000 / 100,000. */
export const SCOUT_TIERS: readonly TierDef[] = [
  { level: 1, id: 'explorer',     emoji: '🔍', label: '맛집 탐험가',   min: 0,      next: 100,    color: '#64748b' },
  { level: 2, id: 'foodie',       emoji: '🧭', label: '동네 미식가',   min: 100,    next: 1000,   color: '#16a34a' },
  { level: 3, id: 'hunter',       emoji: '🏆', label: '찐맛집 헌터',   min: 1000,   next: 10000,  color: '#2563eb' },
  { level: 4, id: 'local_master', emoji: '💎', label: '로컬 마스터',   min: 10000,  next: 100000, color: '#7c3aed' },
  { level: 5, id: 'curator',      emoji: '👑', label: '전설의 큐레이터', min: 100000, next: null,   color: '#d97706' },
] as const;

export const SCOUT_APPROVAL_BONUS = 20;

function resolveTier(tiers: readonly TierDef[], rawScore: number): TierState {
  const score = Math.max(0, Math.floor(Number.isFinite(rawScore) ? rawScore : 0));
  let cur = tiers[0];
  for (const t of tiers) {
    if (score >= t.min) cur = t;
  }
  if (cur.next === null) {
    return { ...cur, score, progress: 1, toNext: null };
  }
  const span = Math.max(1, cur.next - cur.min);
  const progress = Math.min(1, Math.max(0, (score - cur.min) / span));
  return { ...cur, score, progress, toNext: Math.max(0, cur.next - score) };
}

export const shopTierOf = (votes: number): TierState => resolveTier(SHOP_TIERS, votes);
export const scoutTierOf = (score: number): TierState => resolveTier(SCOUT_TIERS, score);
export const scoutScore = (approvedCount: number, receivedVotes: number): number =>
  Math.max(0, Math.floor(approvedCount)) * SCOUT_APPROVAL_BONUS + Math.max(0, Math.floor(receivedVotes));

export const MAX_NOTE_LEN = 160;

/** Shared API shape for a published Hidden Gem pick (usable across Home, Map, Detail, and Admin). */
export type HiddenGemPick = {
  id: number;
  slug: string | null;
  name: string;
  category: string;
  area: string;
  lat: number;
  lng: number;
  address: string;
  phone: string;
  hours: string;
  rating: number;
  reviews: number;
  ownerBelief: string | null;
  story: string;
  menus: string[];
  i18n: Partial<Record<Exclude<Lang, 'ko'>, PickText>> | null;
  submitterHandle: string | null;
  votesCount: number;
  tier: TierState;
  bookmarked: boolean;
  createdAt: string;
  // 맛집 1단계
  kakaoId: string | null;
  verified: boolean;
  /** I registered this shop. */
  mine: boolean;
  /** Distinct people who recommended or agreed (same value as votesCount). */
  trust: number;
  needs: NeedId[];
  againRate: number | null;
  topMenu: string | null;
  myRec: RecInput | null;
  myJudgment: Judgment | null;
};

export type PickNoteRow = {
  id: string;
  handle: string;
  note: string;
  updatedAt: string;
};

export type ScoutLeaderRow = {
  handle: string;
  approvedCount: number;
  receivedVotes: number;
  score: number;
  tier: TierState;
  latestPickName: string | null;
};

// ── 맛집 1단계: 니즈·추천·판정·신뢰도 규칙 (spec docs/superpowers/specs/2026-12-02-hidden-gems-pivot-design.md §5) ──

export type NeedId = 'value' | 'worth' | 'lunch' | 'local' | 'hidden' | 'owner';

export type MapVisibility = 'private' | 'link' | 'public';
export const MAP_VISIBILITIES: readonly MapVisibility[] = ['private', 'link', 'public'];
export const MAX_MAP_TITLE = 30;
export type MyMap = { title: string; visibility: MapVisibility; shareToken: string; count: number };
/** 6 needs in screen order; labels live in the i18n dictionary as need.<id> / need.<id>.sub. */
export const NEEDS: readonly { id: NeedId; color: string }[] = [
  { id: 'value', color: '#C2361C' },
  { id: 'worth', color: '#3B3A7A' },
  { id: 'lunch', color: '#2F7A3E' },
  { id: 'local', color: '#B8641B' },
  { id: 'hidden', color: '#5A4A36' },
  { id: 'owner', color: '#9A2A6B' },
];
/** Needs people vote for; 'hidden' is computed from trust. */
export const VOTED_NEEDS: readonly NeedId[] = ['value', 'worth', 'lunch', 'local', 'owner'];
export const NEED_SET: ReadonlySet<string> = new Set(NEEDS.map(n => n.id));
const VOTED_SET: ReadonlySet<string> = new Set(VOTED_NEEDS);

export const MAX_REC_NEEDS = 3;
export const NEED_BADGE_RATIO = 0.3;
export const HIDDEN_MAX_TRUST = 30;
export const VERIFY_MIN_OTHERS = 2;
export const DAILY_NEW_SHOPS = 5;
export const JUDGE_PER_DAY = 3;
export const JUDGE_RADIUS_M = 1500;
export const SIMILAR_RADIUS_M = 50;
export const MAX_MENU_LEN = 60;

export type Verdict = 'again' | 'once' | 'no';
export type Judgment = 'agree' | 'nope';
const VERDICTS: ReadonlySet<string> = new Set(['again', 'once', 'no']);
const JUDGMENTS: ReadonlySet<string> = new Set(['agree', 'nope']);

export type RecInput = { needs: NeedId[]; verdict: Verdict; menu: string | null; note: string | null };

const clean = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

/** A recommendation (내 지도에 담기): up to 3 voted needs, a verdict, optional menu and note. null on malformed input. */
export function parseRecInput(raw: unknown): RecInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.verdict !== 'string' || !VERDICTS.has(o.verdict)) return null;
  const needs: NeedId[] = [];
  for (const n of Array.isArray(o.needs) ? o.needs : []) {
    if (typeof n === 'string' && VOTED_SET.has(n) && !needs.includes(n as NeedId)) needs.push(n as NeedId);
    if (needs.length >= MAX_REC_NEEDS) break;
  }
  const menu = clean(o.menu), note = clean(o.note);
  if (menu.length > MAX_MENU_LEN || note.length > MAX_NOTE_LEN) return null;
  return { needs, verdict: o.verdict as Verdict, menu: menu || null, note: note || null };
}

export function parseJudgment(raw: unknown): Judgment | null {
  const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).verdict : null;
  return typeof v === 'string' && JUDGMENTS.has(v) ? (v as Judgment) : null;
}

export type NewShop = { kakaoId: string | null; name: string; address: string; category: string; lat: number; lng: number };

export function parseNewShop(raw: unknown): { ok: true; value: NewShop } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'bad' };
  const o = raw as Record<string, unknown>;
  const name = clean(o.name), address = clean(o.address), category = clean(o.category);
  if (name.length < 1 || name.length > 60) return { ok: false, error: 'name' };
  if (address.length > 120 || category.length > 40) return { ok: false, error: 'bad' };
  const lat = o.lat, lng = o.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !(lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132)) return { ok: false, error: 'location' };
  let kakaoId: string | null = null;
  if (o.kakaoId != null && o.kakaoId !== '') {
    if (typeof o.kakaoId !== 'string' || !/^\d{1,20}$/.test(o.kakaoId)) return { ok: false, error: 'bad' };
    kakaoId = o.kakaoId;
  }
  return { ok: true, value: { kakaoId, name, address, category, lat, lng } };
}

/** Badges: voted needs chosen by ≥30% of recommendations, plus 'hidden' when verified with trust ≤ 30. NEEDS order. */
export function needBadges(counts: Partial<Record<NeedId, number>>, recCount: number, trust: number, verified: boolean): NeedId[] {
  return NEEDS.map(n => n.id).filter(id => id === 'hidden'
    ? verified && trust <= HIDDEN_MAX_TRUST
    : recCount > 0 && (counts[id] ?? 0) / recCount >= NEED_BADGE_RATIO);
}

/** "또 갈래요 N%" as a 0–100 integer, null when nobody has said anything yet. */
export const againRate = (positive: number, total: number): number | null => (total > 0 ? Math.round((positive / total) * 100) : null);

/** Legacy picks (no creator) are verified; otherwise 2+ distinct supporters besides the creator. */
export function isVerified(createdBy: number | null, supporters: number[]): boolean {
  if (createdBy === null) return true;
  return new Set(supporters.filter(u => u !== createdBy)).size >= VERIFY_MIN_OTHERS;
}

export const visibleInLists = (p: { verified: boolean }) => p.verified;

export type RecRow = { userId: number; needs: string[]; verdict: string | null; menu: string | null; note?: string | null };
export type JudgeRow = { userId: number; verdict: string };

export function aggregatePick(recs: RecRow[], judges: JudgeRow[], o: { verified: boolean; uid: number | null }): {
  trust: number; needs: NeedId[]; againRate: number | null; topMenu: string | null; myRec: RecInput | null; myJudgment: Judgment | null;
} {
  const people = new Set<number>(recs.map(r => r.userId));
  for (const j of judges) if (j.verdict === 'agree') people.add(j.userId);
  const counts: Partial<Record<NeedId, number>> = {};
  const menus = new Map<string, number>();
  let positive = 0;
  let myRec: RecInput | null = null;
  for (const r of recs) {
    for (const n of new Set(r.needs)) if (VOTED_SET.has(n)) counts[n as NeedId] = (counts[n as NeedId] ?? 0) + 1;
    if (r.verdict === 'again') positive++;
    const m = clean(r.menu);
    if (m) menus.set(m, (menus.get(m) ?? 0) + 1);
    if (o.uid !== null && r.userId === o.uid) {
      myRec = {
        needs: r.needs.filter((n): n is NeedId => VOTED_SET.has(n)),
        verdict: VERDICTS.has(r.verdict ?? '') ? (r.verdict as Verdict) : 'again',
        menu: r.menu ?? null,
        note: r.note ?? null,
      };
    }
  }
  for (const j of judges) if (j.verdict === 'agree') positive++;
  let topMenu: string | null = null, best = 0;
  for (const [m, c] of menus) if (c > best) { topMenu = m; best = c; }
  const mine = o.uid === null ? undefined : judges.find(j => j.userId === o.uid);
  return {
    trust: people.size,
    needs: needBadges(counts, recs.length, people.size, o.verified),
    againRate: againRate(positive, recs.length + judges.length),
    topMenu,
    myRec,
    myJudgment: mine && JUDGMENTS.has(mine.verdict) ? (mine.verdict as Judgment) : null,
  };
}

/** Walking minutes from a straight-line distance: ×1.3 for streets, 80 m a minute, at least 1. */
export const walkMinutes = (m: number) => Math.max(1, Math.ceil((m * 1.3) / 80));

const KST_MS = 9 * 3600_000; // Korea has no daylight saving
const kstMinutes = (now: Date) => { const k = new Date(now.getTime() + KST_MS); return k.getUTCHours() * 60 + k.getUTCMinutes(); };
const LUNCH_FROM = 11 * 60, LUNCH_TO = 14 * 60;

export const defaultNeed = (now: Date): NeedId => { const m = kstMinutes(now); return m >= LUNCH_FROM && m < LUNCH_TO ? 'lunch' : 'value'; };

/** The first need (NEEDS order) any of these shops carries: the home's fallback when the time-based default has no shops. */
export const firstNeedWithShops = (picks: readonly { needs: readonly NeedId[] }[]): NeedId | null =>
  NEEDS.find(n => picks.some(p => p.needs.includes(n.id)))?.id ?? null;

/** Minutes left until 14:00 KST during 11:00–13:59, else null. */
export const lunchLeftMin = (now: Date): number | null => { const m = kstMinutes(now); return m >= LUNCH_FROM && m < LUNCH_TO ? LUNCH_TO - m : null; };

/** The UTC instant of today's 00:00 in Korea. */
export function kstDayStartUtc(now: Date): Date {
  const k = new Date(now.getTime() + KST_MS);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - KST_MS);
}

const normName = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const bigrams = (s: string) => { const out = new Set<string>(); for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2)); return out; };

/** Same shop under a slightly different name? Containment after normalizing, or ≥50% shared 2-letter pieces of the shorter name. */
export function similarName(a: string, b: string): boolean {
  const x = normName(a), y = normName(b);
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const [s, l] = x.length <= y.length ? [bigrams(x), bigrams(y)] : [bigrams(y), bigrams(x)];
  if (!s.size) return false;
  let hit = 0;
  for (const g of s) if (l.has(g)) hit++;
  return hit / s.size >= 0.5;
}

/** Cards to judge today: not excluded, unverified first (so they get verified), then nearest; at most `left`. */
export function judgeQueue<T extends { id: number; verified: boolean; dist: number }>(cands: T[], excluded: ReadonlySet<number>, left: number): T[] {
  if (left <= 0) return [];
  return cands.filter(c => !excluded.has(c.id))
    .sort((a, b) => Number(a.verified) - Number(b.verified) || a.dist - b.dist)
    .slice(0, left);
}
