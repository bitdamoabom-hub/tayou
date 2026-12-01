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

/** Core pick keywords users can select (up to 3 per vote) and filter by. */
export const PICK_KEYWORDS = [
  { id: 'value',    emoji: '💸', label: '가성비' },
  { id: 'real',     emoji: '🔥', label: '찐맛집' },
  { id: 'owner',    emoji: '🤝', label: '사장님 진심' },
  { id: 'nopo',     emoji: '🏮', label: '노포 감성' },
  { id: 'fresh',    emoji: '🥬', label: '정직한 재료' },
  { id: 'revisit',  emoji: '👣', label: '재방문 필수' },
  { id: 'hidden',   emoji: '🧭', label: '숨은 골목' },
  { id: 'generous', emoji: '🍚', label: '양이 푸짐' },
] as const;
export type PickKeywordId = (typeof PICK_KEYWORDS)[number]['id'];
export const PICK_KEYWORD_SET: ReadonlySet<string> = new Set(PICK_KEYWORDS.map(k => k.id));
export const MAX_VOTE_KEYWORDS = 3;

/** "Who is this place best for?" situation matching poll options. */
export const PICK_SITUATIONS = [
  { id: 'solo',    emoji: '🍚', label: '혼밥 든든' },
  { id: 'date',    emoji: '💑', label: '친구·연인' },
  { id: 'family',  emoji: '👨‍👩‍👧', label: '부모님·가족' },
  { id: 'drink',   emoji: '🍻', label: '술한잔·안주' },
  { id: 'foreign', emoji: '🌏', label: '외국인 추천' },
] as const;
export type PickSituationId = (typeof PICK_SITUATIONS)[number]['id'];
export const PICK_SITUATION_SET: ReadonlySet<string> = new Set(PICK_SITUATIONS.map(s => s.id));

/** Perceived value-for-money poll options. */
export const VALUE_FEELS = [
  { id: 'great',   label: '가격 이상이에요' },
  { id: 'fair',    label: '딱 적당해요' },
  { id: 'special', label: '특별한 날' },
] as const;
export type ValueFeelId = (typeof VALUE_FEELS)[number]['id'];
export const VALUE_FEEL_SET: ReadonlySet<string> = new Set(VALUE_FEELS.map(v => v.id));

export const MAX_NOTE_LEN = 160;
export const MAX_TIP_REASON_LEN = 400;

export type VoteInput = {
  keywords: PickKeywordId[];
  situation: PickSituationId | null;
  valueFeel: ValueFeelId | null;
  note: string | null;
};

/** Sanitize and validate a user's +1 vote payload; returns null on malformed input. */
export function parseVoteInput(raw: unknown): VoteInput | null {
  if (raw != null && typeof raw !== 'object') return null;
  const obj = (raw ?? {}) as Record<string, unknown>;
  const kwRaw = Array.isArray(obj.keywords) ? obj.keywords : [];
  const keywords: PickKeywordId[] = [];
  for (const k of kwRaw) {
    if (typeof k === 'string' && PICK_KEYWORD_SET.has(k) && !keywords.includes(k as PickKeywordId)) {
      keywords.push(k as PickKeywordId);
      if (keywords.length >= MAX_VOTE_KEYWORDS) break;
    }
  }
  const situation = typeof obj.situation === 'string' && PICK_SITUATION_SET.has(obj.situation)
    ? (obj.situation as PickSituationId)
    : null;
  const valueFeel = typeof obj.valueFeel === 'string' && VALUE_FEEL_SET.has(obj.valueFeel)
    ? (obj.valueFeel as ValueFeelId)
    : null;
  const noteStr = typeof obj.note === 'string' ? obj.note.trim().replace(/\s+/g, ' ') : '';
  if (noteStr.length > MAX_NOTE_LEN) return null;
  return { keywords, situation, valueFeel, note: noteStr || null };
}

export type TipInput = {
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  reason: string;
  signatureMenu: string | null;
  ownerPoint: string | null;
};

/** Validate a user's hidden-gem submission; returns `{ ok: true, value }` or `{ ok: false, error }`. */
export function parseTipInput(raw: unknown): { ok: true; value: TipInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '잘못된 요청이에요.' };
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const address = typeof obj.address === 'string' ? obj.address.trim() : '';
  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  const signatureMenu = typeof obj.signatureMenu === 'string' ? obj.signatureMenu.trim() : '';
  const ownerPoint = typeof obj.ownerPoint === 'string' ? obj.ownerPoint.trim() : '';

  if (name.length < 1 || name.length > 60) return { ok: false, error: '가게 이름을 1~60자로 입력해 주세요.' };
  if (address.length > 120) return { ok: false, error: '주소는 120자 이하로 입력해 주세요.' };
  if (reason.length < 10 || reason.length > MAX_TIP_REASON_LEN) {
    return { ok: false, error: `추천 이유를 10~${MAX_TIP_REASON_LEN}자로 적어 주세요.` };
  }
  if (signatureMenu.length > 80) return { ok: false, error: '추천 메뉴는 80자 이하로 입력해 주세요.' };
  if (ownerPoint.length > 160) return { ok: false, error: '사장님 인상 깊었던 점은 160자 이하로 적어 주세요.' };

  const lat = typeof obj.lat === 'number' && Number.isFinite(obj.lat) && obj.lat >= 33 && obj.lat <= 39 ? obj.lat : null;
  const lng = typeof obj.lng === 'number' && Number.isFinite(obj.lng) && obj.lng >= 124 && obj.lng <= 132 ? obj.lng : null;

  return {
    ok: true,
    value: {
      name,
      address,
      lat,
      lng,
      reason,
      signatureMenu: signatureMenu || null,
      ownerPoint: ownerPoint || null,
    },
  };
}

export type CountStat<T extends string = string> = { id: T; count: number };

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
  editorTags: PickKeywordId[];
  submitterHandle: string | null;
  votesCount: number;
  tier: TierState;
  topKeywords: CountStat<PickKeywordId>[];
  situations: CountStat<PickSituationId>[];
  valueFeels: CountStat<ValueFeelId>[];
  myVote: VoteInput | null;
  bookmarked: boolean;
  createdAt: string;
};

export type PickNoteRow = {
  id: string;
  handle: string;
  note: string;
  keywords: PickKeywordId[];
  situation: PickSituationId | null;
  valueFeel: ValueFeelId | null;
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
