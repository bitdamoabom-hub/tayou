// 다국어 핵심: 언어 고르기, 사전, t(). 화면(I18nProvider), API·워커(dictFor)가 같은 함수를 쓴다.
// Plan: docs/superpowers/plans/2026-11-24-i18n.md Task 1, 2026-11-26-webapp-ui-i18n.md.
import { ko } from './ko.ts';
import { en } from './en.ts';
import { zh } from './zh.ts';
import { tw } from './tw.ts';
import { ja } from './ja.ts';

export type Lang = 'ko' | 'en' | 'zh' | 'tw' | 'ja';
export const LANGS: readonly Lang[] = ['en', 'ko', 'ja', 'zh', 'tw'];
/** Languages chosen from the browser's Accept-Language and offered in onboarding (default fallback: en for travelers). */
export const READY: readonly Lang[] = ['en', 'ko', 'ja', 'zh', 'tw'];
export const LANG_NAMES: Record<Lang, string> = { ko: '한국어', en: 'English', zh: '简体中文', tw: '繁體中文', ja: '日本語' };
export const LANG_COOKIE = 'lang';

export type Key = keyof typeof ko;
/** A translation: any subset of the Korean keys, plus English `_one` forms for n === 1. */
export type Dict = Partial<Record<Key | `${Key}_one`, string>>;
/** Every key filled (missing ones fall back to Korean): what screens get. */
export type FullDict = Record<string, string>;
export type Vars = Record<string, string | number>;

const DICTS: Record<Lang, Dict> = { ko, en, zh, tw, ja };

export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as readonly string[]).includes(x);

/** Map a BCP-47 tag (e.g. "zh-TW", "zh-Hant-HK", "ja-JP", "en-US") to a supported Lang, or null. */
export function matchLangTag(tag: string): Lang | null {
  const clean = tag.trim().toLowerCase();
  if (!clean) return null;
  if (/^zh-(tw|hk|mo|hant)\b/.test(clean)) return 'tw';
  const base = clean.split('-')[0];
  return isLang(base) ? base : null;
}

/** Cookie first, then the browser's READY languages in q order (zh-TW/HK/Hant → tw), else English (traveler default). */
export function pickLang(cookie: string | undefined | null, acceptLanguage: string | null | undefined): Lang {
  if (isLang(cookie)) return cookie;
  const wanted = (acceptLanguage ?? '').split(',').map((part, i) => {
    const [tag, ...params] = part.trim().split(';');
    const q = Number(params.find(p => p.trim().startsWith('q='))?.trim().slice(2) ?? 1);
    return { lang: matchLangTag(tag), q: Number.isFinite(q) ? q : 0, i };
  }).filter((w): w is { lang: Lang; q: number; i: number } => !!w.lang && w.q > 0 && READY.includes(w.lang))
    .sort((a, b) => b.q - a.q || a.i - b.i);
  return wanted[0]?.lang ?? 'en';
}

/** Korean with this language laid over it (tw falls back through zh so legacy screens stay Chinese, never raw Korean). */
export function dictFor(lang: Lang): FullDict {
  if (lang === 'en' && globalThis.process?.env?.I18N_WIDEST === '1') return widest(); // never set in production
  if (lang === 'ko') return { ...ko };
  if (lang === 'tw') return { ...ko, ...zh, ...tw } as FullDict;
  return { ...ko, ...DICTS[lang] } as FullDict;
}

/** Rough on-screen width in ems: Hangul/CJK/kana 1, Latin about half. */
export const textWidth = (s: string): number => [...s].reduce((a, c) => a + (c > 'ჿ' ? 1 : c === ' ' ? 0.3 : 0.55), 0);
/** Check-only (I18N_WIDEST=1, scripts/check-overflow.cjs): each string in its widest language, so one pass covers all four. */
export function widest(): FullDict {
  const ds = LANGS.map(l => ({ ...ko, ...DICTS[l] }) as FullDict), out: FullDict = { ...ds[1] };
  for (const k of Object.keys(ko)) out[k] = ds.reduce((a, d) => (textWidth(d[k]) > textWidth(a) ? d[k] : a), ko[k as Key]);
  return out;
}

/** `{name}` filled from vars; with vars.n === 1 the `_one` form wins when the dictionary has one. */
export function fill(dict: FullDict, key: string, vars?: Vars): string {
  const s = (vars?.n === 1 && dict[`${key}_one`]) || dict[key] || key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

/** A translate function: what useT() gives screens and tFor() gives server code. Shared lib/ helpers that build text take one. */
export type Tr = (key: Key, vars?: Vars) => string;
export const tFor = (lang: Lang): Tr => (key, vars) => t(lang, key, vars);

const cache = new Map<Lang, FullDict>();
/** For server code and the Worker: t('en', 'alerts.empty'). */
export function t(lang: Lang, key: Key, vars?: Vars): string {
  let d = cache.get(lang);
  if (!d) cache.set(lang, (d = dictFor(lang)));
  return fill(d, key, vars);
}

/** BCP-47 locale tag for HTML lang, Intl, and Browser APIs (never pass raw 'tw', which is ISO 639-1 Twi). */
export const bcp47 = (lang: Lang): string => (lang === 'zh' ? 'zh-CN' : lang === 'tw' ? 'zh-TW' : lang);

/** HH:MM in Korean time (buses run in Korea), written the language's way. */
export function clock(lang: Lang, d: Date | number): string {
  return new Intl.DateTimeFormat(bcp47(lang), { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}
