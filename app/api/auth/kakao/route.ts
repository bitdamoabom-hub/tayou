import { NextResponse } from 'next/server';
import { authorizeUrl } from '@/lib/kakao.ts';
import { kakaoEnv } from '@/lib/session.ts';

export async function GET(req: Request) {
  const state = crypto.randomUUID(); // CSRF check in the callback
  const res = NextResponse.redirect(authorizeUrl(kakaoEnv(), `${new URL(req.url).origin}/api/auth/kakao/callback`, state));
  res.cookies.set('oauth_state', state, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600 });
  return res;
}
