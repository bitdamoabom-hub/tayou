// Picks the page language without changing the address: /alerts is served from /en/alerts (rewrite) when the lang cookie
// says en, or with no cookie when the browser prefers English. A typed /en/alerts redirects to /alerts so each page has one URL.
// Plan: docs/superpowers/plans/2026-11-24-i18n.md Task 2.
import { NextResponse, type NextRequest } from 'next/server';
import { isLang, LANG_COOKIE, pickLang } from '@/lib/i18n/index.ts';

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const first = pathname.split('/')[1];
  if (isLang(first)) {
    const url = req.nextUrl.clone();
    url.pathname = pathname.slice(first.length + 1) || '/';
    return NextResponse.redirect(url);
  }
  const lang = pickLang(req.cookies.get(LANG_COOKIE)?.value, req.headers.get('accept-language'));
  return NextResponse.rewrite(new URL(`/${lang}${pathname === '/' ? '' : pathname}${search}`, req.url));
}

export const config = {
  // Not API routes, Next's own files, Firebase's /__/auth helper, or files with an extension (public/, icons, og.png).
  matcher: ['/((?!api/|_next/|__/|.*\\..*).*)'],
};
