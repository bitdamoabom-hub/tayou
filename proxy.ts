// Picks the page language without changing the address: /alerts is served from /en/alerts (rewrite) when the lang cookie
// says en, or with no cookie when the browser prefers English. Since 11-28 /en, /zh, /ja addresses open as they are (search
// engines index one page per language, listed in app/sitemap.ts) and keep a first visitor in that language; /ko → the bare address.
// Plan: docs/superpowers/plans/2026-11-24-i18n.md Task 2.
import { NextResponse, type NextRequest } from 'next/server';
import { isLang, LANG_COOKIE, pickLang } from '@/lib/i18n/index.ts';

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const first = pathname.split('/')[1];
  if (first === 'ko') {
    const url = req.nextUrl.clone();
    url.pathname = pathname.slice(first.length + 1) || '/';
    return NextResponse.redirect(url);
  }
  if (isLang(first)) {
    const res = NextResponse.next();
    // a visitor from a search result stays in its language on unprefixed links; a language already picked wins
    if (!isLang(req.cookies.get(LANG_COOKIE)?.value)) res.cookies.set(LANG_COOKIE, first, { maxAge: 365 * 24 * 3600, path: '/', sameSite: 'lax' });
    return res;
  }
  const lang = pickLang(req.cookies.get(LANG_COOKIE)?.value, req.headers.get('accept-language'));
  return NextResponse.rewrite(new URL(`/${lang}${pathname === '/' ? '' : pathname}${search}`, req.url));
}

export const config = {
  // Not API routes, Next's own files, Firebase's /__/auth helper, or files with an extension (public/, icons, og.png).
  matcher: ['/((?!api/|_next/|__/|.*\\..*).*)'],
};
