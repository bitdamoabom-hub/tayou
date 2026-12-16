// Zero-login device travel profile stored in localStorage (syncs hotel seamlessly with lib/prefs.ts HOME_KEY).
// Keeps an in-memory mirror so Safari Private / restricted WebViews where localStorage throws never lose session state,
// while honoring cross-tab deletes and never rolling back newer in-memory writes on QuotaExceededError.
import { HOME_KEY, parseHome, type HomePlace } from '../prefs.ts';
import type { HomeViewMode, TerminalId } from './geo-zone.ts';
import type { CurrencyCode } from './icn-data.ts';
import type { GateAnchorId } from './icn-wayfinder.ts';
import { clampStayDays, isAirportArea, type AirportAreaId } from './v3-plan.ts';

export const TRIP_PROFILE_KEY = 'tayou.tripProfile.v1';
const TRIP_EVT = 'tayou:trip-profile';

export type TripProfile = {
  viewMode: HomeViewMode;           // 'auto' (GPS) | 'airport' | 'city'
  terminalOverride: TerminalId | null;
  arrivalGate: GateAnchorId | null;
  currency: CurrencyCode;
  checklist: Record<string, boolean>;
  tripDay: number;
  airlineCode: string | null;
  stayDays: number;
  targetArea: AirportAreaId;
  savedCollections: string[];
  likedCollections: string[];
};

export const DEFAULT_PROFILE: TripProfile = {
  viewMode: 'auto',
  terminalOverride: null,
  arrivalGate: null,
  currency: 'USD',
  checklist: { wifi: true, earrival: false, sim: false, cash: false, card: false },
  tripDay: 1,
  airlineCode: null,
  stayDays: 4,
  targetArea: 'hongdae',
  savedCollections: [],
  likedCollections: [],
};

const CHECKLIST_KEYS = new Set(Object.keys(DEFAULT_PROFILE.checklist));

let memProfile: TripProfile | null = null;
let memProfileDirty = false;
let memHotelSet = false;
let memHotelDirty = false;
let memHotel: HomePlace | null = null;

function cloneProfile(p: TripProfile): TripProfile {
  return {
    ...p,
    checklist: { ...p.checklist },
    savedCollections: [...p.savedCollections],
    likedCollections: [...p.likedCollections],
  };
}

/** Test-only reset for in-memory fallback mirror. */
export function _resetTripMemory(): void {
  memProfile = null;
  memProfileDirty = false;
  memHotelSet = false;
  memHotelDirty = false;
  memHotel = null;
}

const strList = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string').slice(0, 50) : [];

function sanitizeChecklist(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = { ...DEFAULT_PROFILE.checklist };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (CHECKLIST_KEYS.has(k) && typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

export function readTripProfile(): TripProfile {
  if (memProfileDirty && memProfile) {
    return cloneProfile(memProfile);
  }
  try {
    const raw = JSON.parse(localStorage.getItem(TRIP_PROFILE_KEY) ?? 'null');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const parsed: TripProfile = {
        viewMode: raw.viewMode === 'airport' || raw.viewMode === 'city' ? raw.viewMode : 'auto',
        terminalOverride: raw.terminalOverride === 'T1' || raw.terminalOverride === 'T2' ? raw.terminalOverride : null,
        arrivalGate: typeof raw.arrivalGate === 'string' ? (raw.arrivalGate as GateAnchorId) : null,
        currency: raw.currency === 'JPY' || raw.currency === 'TWD' || raw.currency === 'CNY' || raw.currency === 'EUR' ? raw.currency : 'USD',
        checklist: sanitizeChecklist(raw.checklist),
        tripDay: typeof raw.tripDay === 'number' && Number.isFinite(raw.tripDay) && raw.tripDay >= 1 && raw.tripDay <= 90
          ? Math.round(raw.tripDay)
          : 1,
        airlineCode: typeof raw.airlineCode === 'string' ? raw.airlineCode : null,
        stayDays: typeof raw.stayDays === 'number' ? clampStayDays(raw.stayDays) : DEFAULT_PROFILE.stayDays,
        targetArea: isAirportArea(raw.targetArea) ? raw.targetArea : DEFAULT_PROFILE.targetArea,
        savedCollections: strList(raw.savedCollections),
        likedCollections: strList(raw.likedCollections),
      };
      memProfile = cloneProfile(parsed);
      return parsed;
    }
  } catch { /* private mode or SSR: fall back to in-memory mirror */ }
  return memProfile ? cloneProfile(memProfile) : cloneProfile(DEFAULT_PROFILE);
}

export function saveTripProfile(next: TripProfile): void {
  const clean: TripProfile = {
    ...next,
    checklist: sanitizeChecklist(next.checklist),
    tripDay: Number.isFinite(next.tripDay) ? Math.max(1, Math.min(90, Math.round(next.tripDay))) : 1,
    stayDays: clampStayDays(next.stayDays),
    targetArea: isAirportArea(next.targetArea) ? next.targetArea : DEFAULT_PROFILE.targetArea,
    savedCollections: strList(next.savedCollections),
    likedCollections: strList(next.likedCollections),
  };
  memProfile = cloneProfile(clean);
  try {
    localStorage.setItem(TRIP_PROFILE_KEY, JSON.stringify(clean));
    memProfileDirty = false;
  } catch {
    // QuotaExceededError / private mode: keep memProfile authoritative instead of rolling back to stale storage
    memProfileDirty = true;
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TRIP_EVT));
}

/** Merge a partial patch against the latest persisted/in-memory profile so sibling components never clobber each other. */
export function patchTripProfile(patch: Partial<TripProfile>): TripProfile {
  const latest = readTripProfile();
  const next: TripProfile = {
    ...latest,
    ...patch,
    checklist: patch.checklist ? { ...patch.checklist } : latest.checklist,
    savedCollections: patch.savedCollections ? [...patch.savedCollections] : latest.savedCollections,
    likedCollections: patch.likedCollections ? [...patch.likedCollections] : latest.likedCollections,
  };
  saveTripProfile(next);
  return next;
}

export function subscribeTripProfile(onChange: (p: TripProfile) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onLocal = () => onChange(readTripProfile());
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === TRIP_PROFILE_KEY) memProfileDirty = false;
    if (e.key === null || e.key === HOME_KEY) memHotelDirty = false;
    onChange(readTripProfile());
  };
  window.addEventListener(TRIP_EVT, onLocal);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(TRIP_EVT, onLocal);
    window.removeEventListener('storage', onStorage);
  };
}

/** Reuse the existing device-local HomePlace store as the traveler's Hotel, with private-mode in-memory mirror. */
export const readHotel = (): HomePlace | null => {
  if (memHotelDirty) return memHotel;
  try {
    const raw = localStorage.getItem(HOME_KEY);
    const parsed = parseHome(JSON.parse(raw ?? 'null'));
    memHotel = parsed;
    memHotelSet = true;
    return parsed;
  } catch {
    return memHotelSet ? memHotel : null;
  }
};

export const saveHotel = (p: HomePlace | null): void => {
  memHotel = p;
  memHotelSet = true;
  try {
    if (p == null) localStorage.removeItem(HOME_KEY);
    else localStorage.setItem(HOME_KEY, JSON.stringify(p));
    memHotelDirty = false;
  } catch {
    memHotelDirty = true;
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TRIP_EVT));
};
