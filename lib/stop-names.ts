// Bus stop names in other languages: 서울 공식 다국어 엑셀(2026-09, scripts/data/seoul-stop-names-2026-09.json) first, Claude's
// translations (scripts/data/stop-names-machine/seoul-machine.json) for the rest. Stored once in stations.names (db/048) by
// scripts/import-stop-names.ts, sent to screens as static files (scripts/export-stop-names.ts → lib/stop-names-client.ts).
// Plan: docs/superpowers/plans/2026-11-24-i18n.md Task 5b.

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

/** A screen language that has stop-name translations. */
export const nameLang = (v: string | null | undefined): NameLang | null => (NAME_LANGS as readonly string[]).includes(v ?? '') ? (v as NameLang) : null;

// 서울 엑셀 writes some zh/ja names with Korean's "." between parts (景福宮).韓国国立民俗博物館): zh "·", ja "、" like the rest.
const KO_DOT = /(?<=[぀-ヿ一-鿿)）])\.(?=[^\s\d])|(?<=[^\s\d])\.(?=[぀-ヿ一-鿿(（])/g;
/** A translation with Korean-style "." part separators made zh "·" / ja "、"; en and dots in numbers (5.18) or "Univ." stay. */
export const joinParts = (l: NameLang, s: string) => (l === 'en' ? s : s.replace(KO_DOT, l === 'ja' ? '、' : '·'));
