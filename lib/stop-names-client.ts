// Bus stop names in the screen's language, looked up in the browser: one static file per language (scripts/export-stop-names.ts,
// ~115KB brotli, cached for a year), fetched only on en/zh/ja screens. APIs and the DB stay Korean-only, so this costs the server
// nothing. Every Korean stop name — a stop, the next stop (toward), a bus's last stop, an alert's stop — goes through stopLabel.
import files from './stop-names-files.json' with { type: 'json' };
import { koKey, type NameLang } from './stop-names.ts';
import { stationShort } from './station-names.ts';

const FILES: Record<NameLang, string> = files;
let active: NameLang | null = null; // the screen's language (set by useStopNames, lib/use-stop-names.ts): a Korean screen after an English one shows Korean
let shown: NameLang | null = null; // the language of `map`
let map: Record<string, string> | null = null;
let loading: NameLang | null = null;
let version = 0;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => (subs.add(f), () => { subs.delete(f); });

/** The screen's language (null = Korean); loads its file when it isn't in yet. */
export function showStopNames(l: NameLang | null) {
  if (active !== l) { active = l; version++; subs.forEach(f => f()); } // language changed without a reload: redraw names
  if (!l || shown === l || loading === l) return;
  loading = l;
  fetch(`/stop-names/${FILES[l]}`).then(r => (r.ok ? r.json() : Promise.reject(r.status))).then((m: Record<string, string>) => {
    if (loading !== l) return;
    shown = l; map = m; loading = null; version++;
    subs.forEach(f => f());
  }, () => { if (loading === l) loading = null; }); // offline: Korean names this time, tried again on the next screen
}
/** For useSyncExternalStore: changes when a file comes in. */
export const stopNamesVersion = () => version;
export const subscribeStopNames = subscribe;

/** A Korean stop name's translation, or null (Korean screen, file not in yet, or no translation). A bus's last stop is often a
 *  short station name that isn't a stop ("교대", "여의도"): the subway table (already in the app) covers those. */
export function stopTr(ko: string | null | undefined): string | null {
  if (!ko || !active) return null;
  const bare = ko.replace(/\uC5ED$/, ''); // without a trailing "station" syllable: the subway table's key
  const t = (shown === active && map?.[koKey(ko)]) || stationShort(bare, active);
  if (t !== ko && t !== bare && !HANGUL.test(t)) return t; // the subway table drops "(\u2026)" and hands back Korean ("\uC0AC\uB2F9\uC5ED(\uC911)" \u2192 "\uC0AC\uB2F9\uC5ED")
  // Route-stop APIs (GBIS, and every route with a stop missing from our DB) add a qualifier the tables don't have: translate the rest.
  const q = QUAL.exec(ko);
  if (q?.[1] === '경유') return stopTr(ko.slice(0, q.index) + '(미정차)'); // GBIS "(경유)" is the tables' "(미정차)"
  const base = q && stopTr(ko.slice(0, q.index));
  if (!base) return null;
  const n = /^([\d-]+)\uBC88(\uD648|\uC2B9\uAC15\uC7A5)$/.exec(q[1])?.[1];
  return base + (/^(\uBBF8\uC815\uCC28|\uACBD\uC720|\uAC00\uC0C1)$/.test(q[1]) ? NO_STOP[active] : n ? PLATFORM[active](n) : ''); // "(\uC911)" (median lane) and the rest: dropped
}
const HANGUL = /[\uAC00-\uD7A3]/;
const QUAL = /\s*\(([^()]*)\)$/;
const NO_STOP: Record<NameLang, string> = { en: ' (No Stop)', zh: '(\u4E0D\u505C\u8F66)', ja: '(\u505C\u8ECA\u306A\u3057)' }; // as the stop tables write "(\uBBF8\uC815\uCC28)"
const PLATFORM: Record<NameLang, (n: string) => string> = { en: n => ` (Platform ${n})`, zh: n => `(${n}\u53F7\u7AD9\u53F0)`, ja: n => `(${n}\u756A\u4E57\u308A\u5834)` };
/** A bare stop name ("행당동", an alert's stop, a bus's last stop) as shown: translated, else as it is. */
export const stopLabel = (ko: string): string => stopTr(ko) ?? ko;

type Stop = { name: string; toward?: string | null };
/** The name to show big. */
export const stopTitle = (s: Stop): string => stopLabel(s.name);
/** The Korean name to show small under a translation (it's what the sign says); null when the title is already Korean. */
export const stopKo = (s: Stop): string | null => (stopTr(s.name) ? s.name : null);
/** Which way buses leave, in the same language as the title. */
export const stopToward = (s: Stop): string | null => (s.toward ? stopLabel(s.toward) : null);
