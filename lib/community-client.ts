'use client';
// 길 위 이야기 on the phone: my 닉네임, who I blocked, the 동네 tab dot, and my places. One /api/community/me per page load.
import { useEffect, useState } from 'react';
import { myPlaces, type MyPlace } from './community.ts';
import { useFavorites } from './favorites.ts';
import { useSubwayFavorites } from './subway-favorites.ts';
import { loadAlerts, loadMe, loadSubwayAlerts, type AlertItem, type SubwayAlertItem } from './alerts-client.ts';
import type { Key } from './i18n/index.ts';

export type CommunityMe = { handle: string | null; banned: boolean; blocked: string[]; latestReplyAt: string | null; admin: boolean;
  unread?: number }; // 받은 알림 not seen yet: the 알림 tab dot

let mine: Promise<CommunityMe | null> | null = null;
/** null = logged out. reload() after changing the 닉네임 or blocking someone. */
export function loadCommunityMe(reload = false): Promise<CommunityMe | null> {
  if (!mine || reload) mine = fetch('/api/community/me').then(r => (r.ok ? r.json() : null)).catch(() => null);
  return mine;
}

export function useCommunityMe() {
  const [me, setMe] = useState<CommunityMe | null | undefined>(undefined);
  useEffect(() => { loadCommunityMe().then(setMe); }, []);
  return { me, reload: () => loadCommunityMe(true).then(setMe) };
}

// A notice for the 동네 tab to show when it opens next (글 지우기 → back to the tab). Module state: client navigations keep it.
let notice: Key | null = null;
export const setTownNotice = (k: Key) => { notice = k; };
export const takeTownNotice = () => { const k = notice; notice = null; return k; };

/** When I last opened the 동네 tab (or a post of mine): newer replies than this put a dot on the tab. */
export const TOWN_SEEN_KEY = 'town-seen';
export const markTownSeen = () => { try { localStorage.setItem(TOWN_SEEN_KEY, new Date().toISOString()); } catch { /* private mode */ } };
export function hasNewReply(me: CommunityMe | null | undefined): boolean {
  if (!me?.latestReplyAt) return false;
  let seen: string | null = null;
  try { seen = localStorage.getItem(TOWN_SEEN_KEY); } catch { /* private mode */ }
  return !seen || Date.parse(me.latestReplyAt) > Date.parse(seen);
}

/** 내 장소 from favorites and alerts (logged out: this phone's favorites only). undefined while loading; on=false skips the alert fetches. */
export function useMyPlaces(on = true): MyPlace[] | undefined {
  const bus = useFavorites(), sub = useSubwayFavorites();
  const [alerts, setAlerts] = useState<{ bus: AlertItem[]; sub: SubwayAlertItem[] } | null>(null);
  useEffect(() => {
    // a failed load falls back to favorites only (내 장소 is a convenience; the town tab still works)
    if (on) loadMe().then(async u => setAlerts(u ? { bus: await loadAlerts(), sub: await loadSubwayAlerts() } : { bus: [], sub: [] }))
      .catch(() => setAlerts({ bus: [], sub: [] }));
  }, [on]);
  if (!bus || !sub || !alerts) return undefined;
  return myPlaces(bus, sub, alerts.bus, alerts.sub);
}
