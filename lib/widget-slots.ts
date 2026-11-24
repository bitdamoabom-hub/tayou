// "자동" widgets: the places to show by time of day, written to device storage for the native widget (it runs no JS).
// Plan: docs/superpowers/plans/2026-11-24-android-widget-lockscreen.md Task 3.
import { kstNow } from './alert-logic.ts';
import type { AlertItem, SubwayAlertItem } from './alerts-client.ts';
import type { Favorite } from './favorites.ts';
import { isHoliday } from './holidays.ts';
import type { Routine } from './routine.ts';
import type { SubwayFav } from './subway-favorites.ts';

/** b / s = the query values of GET /api/widget: "region:stopId:routeId:walkMin" / "station:lineId:updn:walkMin". */
export type WidgetPlace = { key: string; b?: string; s?: string; label: string };
export type WidgetSlot = { from: string; to: string; places: WidgetPlace[] }; // "HH:MM" KST, places at most 2
export type WidgetSync = { favorites: WidgetPlace[]; slots: WidgetSlot[]; fallback: WidgetPlace[]; plan: 'free' | 'paid'; plansOn: boolean; savedAt: string };

const hm = (t: string | null) => (t ?? '').slice(0, 5);
const bus = (region: string, id: string, routeId: string, walk: number | null | undefined, label: string): WidgetPlace => {
  const b = `${region}:${id}:${routeId}:${walk ?? ''}`;
  return { key: `b:${b}`, b, label };
};
const subway = (name: string, lineId: string, updn: string, walk: number | null | undefined, label: string): WidgetPlace => {
  const s = `${name}:${lineId}:${updn}:${walk ?? ''}`;
  return { key: `s:${s}`, s, label };
};

/** Every favorite as a place. The widget API needs a route / line: the ★ route, else the route/line of an alert there; none → left out. */
export function widgetFavorites(favs: { bus: Favorite[]; subway: SubwayFav[] }, alerts: AlertItem[], subAlerts: SubwayAlertItem[]): WidgetPlace[] {
  return [
    ...favs.bus.flatMap(f => {
      const route = f.pinned ? String(f.pinned) : alerts.find(a => a.kind === 'arrival' && a.region === f.region && a.station_id === f.id)?.route_id;
      return route ? [bus(f.region, f.id, route, f.walkMin, f.alias || f.name)] : [];
    }),
    ...favs.subway.flatMap(f => {
      const a = subAlerts.find(x => x.kind === 'arrival' && x.name === f.name);
      return a ? [subway(f.name, a.line_id, a.updn, f.walkMin, f.alias || f.name)] : [];
    }),
  ];
}

export function widgetSlots(favs: { bus: Favorite[]; subway: SubwayFav[] }, alerts: AlertItem[], subAlerts: SubwayAlertItem[], routines: Routine[], now: Date): { slots: WidgetSlot[]; fallback: WidgetPlace[] } {
  const k = kstNow(now), t = k.time.slice(0, 5), holiday = isHoliday(k.date);
  const busFav = (region: string, id: string) => favs.bus.find(f => f.region === region && f.id === id);
  const subFav = (name: string) => favs.subway.find(f => f.name === name);
  const found: { from: string; to: string; place: WidgetPlace }[] = [];
  const add = (from: string, to: string, place: WidgetPlace | null) => { if (place && to > t) found.push({ from, to, place }); };

  // Routine legs have their own alert rows (routine: true); the routine is read here, so skip those to avoid doubles.
  for (const a of alerts) {
    if (!a.active || a.routine || a.kind !== 'arrival' || (a.once_on ? a.once_on !== k.date : !(a.days & k.dayBit) || (a.skip_holidays && holiday))) continue;
    const f = busFav(a.region, a.station_id);
    add(hm(a.start_time), hm(a.end_time), bus(a.region, a.station_id, a.route_id, f?.walkMin ?? a.lead_min, f?.alias || a.station_name));
  }
  for (const a of subAlerts) {
    if (!a.active || a.routine || a.kind !== 'arrival' || !(a.days & k.dayBit) || (a.skip_holidays && holiday)) continue;
    const f = subFav(a.name);
    add(hm(a.start_time), hm(a.end_time), subway(a.name, a.line_id, a.updn, f?.walkMin ?? a.lead_min, f?.alias || a.name));
  }
  for (const r of routines) {
    if (!(r.days & k.dayBit) || (r.skipHolidays && holiday) || r.pausedOn === k.date) continue;
    if (r.kind === 'bus') {
      const [region, id] = r.target.split(':'), f = busFav(region, id);
      add(r.startTime, r.endTime, r.routeId ? bus(region, id, r.routeId, f?.walkMin, f?.alias || f?.name || r.label) : null);
    } else {
      const f = subFav(r.target);
      add(r.startTime, r.endTime, r.lineId && r.updn ? subway(r.target, r.lineId, r.updn, f?.walkMin, f?.alias || r.target) : null);
    }
  }

  // Earlier start first; one window listing two places = the two shown side by side.
  const slots: WidgetSlot[] = [];
  for (const c of found.sort((x, y) => x.from.localeCompare(y.from) || x.to.localeCompare(y.to))) {
    const s = slots.find(x => x.from === c.from && x.to === c.to);
    if (!s) slots.push({ from: c.from, to: c.to, places: [c.place] });
    else if (s.places.length < 2 && !s.places.some(p => p.key === c.place.key)) s.places.push(c.place);
  }

  // Home's first cards: first favorite bus + first favorite station.
  const all = widgetFavorites(favs, alerts, subAlerts);
  const fallback = [...[favs.bus[0] && `b:${favs.bus[0].region}:${favs.bus[0].id}:`, favs.subway[0] && `s:${favs.subway[0].name}:`]
    .flatMap(pre => all.find(p => pre && p.key.startsWith(pre)) ?? [])];
  return { slots, fallback };
}
