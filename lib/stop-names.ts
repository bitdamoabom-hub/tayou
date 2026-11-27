// Bus stop names in other languages: 서울 공식 다국어 엑셀(2026-09, scripts/data/seoul-stop-names-2026-09.json) first, Claude's
// translations (scripts/data/stop-names-machine/seoul-machine.json) for the rest. Stored once in stations.names (db/048) by
// scripts/import-stop-names.ts; screens show the translation big and the Korean small (it's what the sign says).
// Plan: docs/superpowers/plans/2026-11-24-i18n.md Task 5b.
import type { Sql } from 'postgres';
import type { Lang } from './i18n/index.ts';

export type NameLang = 'en' | 'zh' | 'ja';
export const NAME_LANGS: readonly NameLang[] = ['en', 'zh', 'ja'];
export type NameSrc = 'seoul-xlsx' | 'machine';
/** stations.names: a translation per language and where each came from. */
export type StopNames = Partial<Record<NameLang, string>> & { src?: Partial<Record<NameLang, NameSrc>> };
/** A row of the 서울 엑셀 as converted to JSON. */
export type SeoulRow = { gu: string; id: string; ko: string; en: string; zh: string; ja: string; note: string };

const KANA = /[぀-ヿ]/;

/** One translated name, tidied: spaces and line breaks squeezed, "2(i)-ga" → "2-ga"; null when empty, broken ('？') or still Korean. */
export function cleanName(s: string | null | undefined): string | null {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().replace(/(\d+)\([a-z]+\)/g, '$1');
  return !v || /[?？]/.test(v) || /[가-힣]/.test(v) ? null : v;
}

/** The same stop name however it's spaced or split ("광진구청.구의역" = "광진구청 · 구의역"). */
export const koKey = (s: string): string => s.replace(/[\s.,·、]/g, '');

/** Korean name → its translations from the 서울 엑셀. 미번역 rows carry another stop's words, so they're dropped; a row with
 *  Chinese and Japanese swapped (공덕역6번출구) is put right; several rows of one name → the value most rows give (first on a tie). */
export function pickSeoulNames(rows: SeoulRow[]): Map<string, Partial<Record<NameLang, string>>> {
  const votes = new Map<string, Record<NameLang, Map<string, number>>>();
  for (const r of rows) {
    if (r.note.includes('미번역')) continue;
    const swap = KANA.test(r.zh) && !KANA.test(r.ja);
    const vals = { en: r.en, zh: swap ? r.ja : r.zh, ja: swap ? r.zh : r.ja };
    const k = koKey(r.ko);
    const v = votes.get(k) ?? { en: new Map(), zh: new Map(), ja: new Map() };
    votes.set(k, v);
    for (const l of NAME_LANGS) {
      const c = cleanName(vals[l]);
      if (c) v[l].set(c, (v[l].get(c) ?? 0) + 1);
    }
  }
  const out = new Map<string, Partial<Record<NameLang, string>>>();
  for (const [k, v] of votes) {
    const best: Partial<Record<NameLang, string>> = {};
    for (const l of NAME_LANGS) {
      let top: [string, number] | null = null;
      for (const e of v[l]) if (!top || e[1] > top[1]) top = e; // Map keeps first-seen order, so a tie keeps the first
      if (top) best[l] = top[0];
    }
    if (Object.keys(best).length) out.set(k, best);
  }
  return out;
}

/** stations.names for one stop: each language from the 엑셀, else the machine table; null when neither has anything. */
export function namesFor(ko: string, xlsx: Map<string, Partial<Record<NameLang, string>>>, machine: Record<string, Partial<Record<NameLang, string>>>): StopNames | null {
  const a = xlsx.get(koKey(ko)), b = machine[ko];
  const out: StopNames = {}, src: Partial<Record<NameLang, NameSrc>> = {};
  for (const l of NAME_LANGS) {
    const x = cleanName(a?.[l]), m = x ? null : cleanName(b?.[l]);
    if (x) { out[l] = x; src[l] = 'seoul-xlsx'; } else if (m) { out[l] = m; src[l] = 'machine'; }
  }
  return Object.keys(src).length ? { ...out, src } : null;
}

/** A stop list's ?lang=, when it's a language with translations (Korean asks for none, so its answers stay small). */
export const nameLang = (v: string | null | undefined): NameLang | null => (NAME_LANGS as readonly string[]).includes(v ?? '') ? (v as NameLang) : null;

/** The &lang= a screen adds to stop lists: none in Korean, so Korean answers keep their CDN cache. */
export const langQ = (lang: Lang): string => (lang === 'ko' ? '' : `&lang=${lang}`);

/** Extra select columns for `stations s`: name_t and toward_t (the next stop, found by name) in that language; null = Korean only. */
export const trCols = (sql: Sql, l: NameLang | null) =>
  l ? sql`, s.names->>${l} as name_t, (select t.names->>${l} from stations t where t.name = s.toward and t.names is not null limit 1) as toward_t` : sql``;

/** A stop as a list or the API gives it, translated when name_t/toward_t came back. */
type Shown = { name: string; name_t?: string | null; toward?: string | null; toward_t?: string | null };
/** The name to show big: the translation, else the Korean. */
export const stopTitle = (s: Shown): string => s.name_t || s.name;
/** The Korean name to show small under a translation (it's what the sign says); null when the title is already Korean. */
export const stopKo = (s: Shown): string | null => (s.name_t ? s.name : null);
/** Which way buses leave, in the same language as the title. */
export const stopToward = (s: Shown): string | null => s.toward_t || s.toward || null;
