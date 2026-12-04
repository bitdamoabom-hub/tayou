// Checks for the favorites APIs (bus + subway). Login-only, saved per account. Spec §6-4, §6-5.
import { tFor, type Lang } from './i18n/index.ts';
import { isRegion, type Region } from './region.ts';

export const MAX_FAVORITES = 8; // the most any plan keeps (lib/plan.ts FAVORITES); per-plan limits are checked on add

/** Moving device favorites to the account: done (clear them) unless offline, logged out or the server failed — those retry next visit. */
export const localMoveDone = (status: number | null) => status !== null && status !== 401 && status < 500;

export type FavFields = { alias?: string | null; walkMin?: number | null; pinnedRoute?: number | null };
export type BusFavIn = { region: Region; id: string } & FavFields;
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const BAD = '잘못된 요청이에요.';
const fail = (error = BAD) => ({ ok: false as const, error });
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Only the fields present in the body; null clears one. */
export function parseFavPatch(body: unknown, lang: Lang = 'ko'): Result<FavFields> {
  const tr = tFor(lang);
  if (!isObj(body)) return fail();
  const v: FavFields = {};
  if ('alias' in body) {
    if (body.alias !== null && typeof body.alias !== 'string') return fail();
    const a = (body.alias ?? '').trim();
    if ([...a].length > 12) return fail(tr('err.aliasMax'));
    v.alias = a || null;
  }
  if ('walkMin' in body) {
    const m = body.walkMin;
    if (m !== null && !(Number.isInteger(m) && (m as number) >= 1 && (m as number) <= 30)) return fail(tr('err.walk30'));
    v.walkMin = m as number | null;
  }
  if ('pinnedRoute' in body) {
    const p = body.pinnedRoute;
    if (p !== null && !(Number.isSafeInteger(p) && (p as number) > 0)) return fail();
    v.pinnedRoute = p as number | null;
  }
  return { ok: true, value: v };
}

/** { stops: [{ region, id, alias?, walkMin?, pinnedRoute? }] }, 1..8 stops. */
export function parseBusFavPost(body: unknown): Result<BusFavIn[]> {
  if (!isObj(body) || !Array.isArray(body.stops) || body.stops.length < 1 || body.stops.length > MAX_FAVORITES) return fail();
  const out: BusFavIn[] = [];
  for (const s of body.stops) {
    if (!isObj(s) || !isRegion(s.region) || typeof s.id !== 'string' || !/^\d{6,12}$/.test(s.id)) return fail();
    const { region, id, ...rest } = s;
    const f = parseFavPatch(rest);
    if (!f.ok) return f;
    out.push({ region, id, ...f.value });
  }
  return { ok: true, value: out };
}

export function parseSubwayFavPost(body: unknown): Result<{ name: string }> {
  if (!isObj(body) || typeof body.name !== 'string') return fail();
  const name = body.name.trim();
  return name && [...name].length <= 30 ? { ok: true, value: { name } } : fail();
}

/** New items that fit under max; ones already saved are left alone (the account's values win). */
export function fitFavorites<T>(existingKeys: string[], incoming: T[], keyOf: (t: T) => string, max = MAX_FAVORITES): { add: T[]; skipped: T[] } {
  const seen = new Set(existingKeys);
  const add: T[] = [], skipped: T[] = [];
  for (const t of incoming) {
    const k = keyOf(t);
    if (seen.has(k)) continue;
    seen.add(k);
    (seen.size <= max ? add : skipped).push(t);
  }
  return { add, skipped };
}

/** PUT { order: [key, ...] }: the favorites' keys (bus "region:id", subway name) front to back. */
export function parseFavOrder(body: unknown): Result<string[]> {
  if (!isObj(body) || !Array.isArray(body.order)) return fail();
  const o = body.order;
  if (o.length < 1 || o.length > MAX_FAVORITES || new Set(o).size !== o.length) return fail();
  if (!o.every(k => typeof k === 'string' && k.length >= 1 && k.length <= 40)) return fail();
  return { ok: true, value: o as string[] };
}

/** The list with item i swapped with its neighbor (delta -1 = forward); null when it would fall off an end. */
export function moveItem<T>(list: T[], i: number, delta: -1 | 1): T[] | null {
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return null;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
