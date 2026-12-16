// 언어 바꾸기: 이 기기의 lang 쿠키(화면) + 로그인 상태면 계정(푸시) → 새로고침(페이지가 언어별로 따로 만들어져 있어서).
// Plan: docs/superpowers/plans/2026-11-26-webapp-ui-i18n.md "언어 바꾸기 화면".
import { LANG_COOKIE, LANGS, READY, isLang, matchLangTag, type Lang } from './i18n/index.ts';

const YEAR = 365 * 24 * 3600;
export const HINT_KEY = 'tayou.langHint'; // the "showing English to match your phone" strip was seen
const PREVIEW_KEY = 'tayou.i18n';         // ?i18n=1 shows every language before they are READY (review)

/** The cookie to write: a language for a year, or 'auto' (follow the phone) clears it. */
export function langCookie(next: Lang | 'auto'): string {
  return next === 'auto' ? `${LANG_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax` : `${LANG_COOKIE}=${next}; Max-Age=${YEAR}; Path=/; SameSite=Lax`;
}

export function readLangCookie(cookie: string): Lang | null {
  const v = cookie.split(';').map(c => c.trim().split('=')).find(([k]) => k === LANG_COOKIE)?.[1];
  return isLang(v) ? v : null;
}

/** Show the strip once: the phone's language chose a non-Korean page and nobody picked one yet. */
export const shouldHint = (cookie: Lang | null, picked: Lang, seen: boolean) => cookie === null && picked !== 'ko' && !seen;

/** Languages the picker offers: READY, or all of them on a device opened once with ?i18n=1. */
export function offeredLangs(): readonly Lang[] {
  try {
    if (new URLSearchParams(location.search).get('i18n') === '1') localStorage.setItem(PREVIEW_KEY, '1');
    if (localStorage.getItem(PREVIEW_KEY) === '1') return LANGS;
  } catch { /* no storage */ }
  return READY;
}

/** Strip leading language prefix and collapse leading slashes/backslashes so chooseLang can never produce a cross-origin redirect. */
export function safeBarePath(pathname: string): string {
  const normalized = pathname.replace(/\\/g, '/');
  const stripped = normalized.replace(/^\/+(?:en|zh|tw|ja)(?=\/|$)/, '');
  const collapsed = stripped.replace(/^\/+/, '');
  return collapsed ? `/${collapsed}` : '/';
}

/** Cookie, then the account (logged in; a failure still switches the screen), then reload this same address. */
export async function chooseLang(next: Lang | 'auto', autoLang: Lang): Promise<void> {
  document.cookie = langCookie(next);
  const lang = next === 'auto' ? autoLang : next;
  await fetch('/api/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang }) }).catch(() => null);
  const bare = safeBarePath(location.pathname); // /en/map would stay English: the address names it
  if (bare === location.pathname) location.reload(); else location.replace(bare + location.search);
}

/** What the browser asks for (navigator.languages), for "follow the phone". */
export function phoneLang(langs: readonly string[]): Lang {
  return langs.map(matchLangTag).find((l): l is Lang => l !== null) ?? 'en';
}
