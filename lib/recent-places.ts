// 지도 탭 최근 검색 장소 (localStorage, 최대 6개). 길찾기 출발·도착 선택과 일반 검색에서 공유한다.
import type { Place } from './attractions.ts';
import { stationTitle } from './subway.ts';

export const RECENT_KEY = 'tayou.recentPlaces';
export const MAX_RECENT = 6;

const validPlace = (x: unknown): x is Place => {
  if (!x || typeof x !== 'object') return false;
  const p = x as Record<string, unknown>;
  return typeof p.id === 'string' && p.id.length > 0 && p.id !== 'me' && !p.id.startsWith('to:') // to: handed over by the home, saved there under its own id
    && typeof p.name === 'string' && p.name.length > 0
    && typeof p.lng === 'number' && Number.isFinite(p.lng)
    && typeof p.lat === 'number' && Number.isFinite(p.lat);
};

/** Parses stored JSON into clean Place items (dist always null; invalid rows dropped; saved on a foreign-language screen: the Korean name). */
export function parseRecent(raw: string | null, max = MAX_RECENT): Place[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>(), out: Place[] = [];
    for (const x of arr) {
      if (!validPlace(x) || seen.has(x.id)) continue;
      seen.add(x.id);
      out.push({
        id: x.id,
        name: x.id.startsWith('sub:') ? stationTitle(x.id.slice(4)) : typeof x.ko === 'string' && x.ko ? x.ko : x.name,
        ...(typeof x.ko === 'string' && x.ko ? { ko: x.ko } : {}),
        addr: typeof x.addr === 'string' ? x.addr : '',
        cat: typeof x.cat === 'string' && /[가-힣]/.test(x.cat) ? x.cat : '',
        lng: x.lng,
        lat: x.lat,
        dist: null,
        ...(typeof x.pick === 'string' && x.pick ? { pick: x.pick } : {}),
      });
      if (out.length >= max) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Prepends p (deduped by id) and caps to max. Ignores the synthetic "me" location. */
export function pushRecent(list: Place[], p: Place, max = MAX_RECENT): Place[] {
  if (!validPlace(p)) return list.slice(0, max);
  const clean: Place = {
    id: p.id, name: p.name, ...(p.ko ? { ko: p.ko } : {}), addr: p.addr ?? '', cat: p.cat ?? '',
    lng: p.lng, lat: p.lat, dist: null, ...(p.pick ? { pick: p.pick } : {}),
  };
  return [clean, ...list.filter(x => x.id !== clean.id)].slice(0, max);
}

export function readRecent(): Place[] {
  try { return parseRecent(localStorage.getItem(RECENT_KEY)); } catch { return []; }
}

export function saveRecent(p: Place): Place[] {
  const next = pushRecent(readRecent(), p);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}

export const dropRecent = (list: Place[], id: string): Place[] => list.filter(x => x.id !== id);

export function removeRecent(id: string): Place[] {
  const next = dropRecent(readRecent(), id);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}
