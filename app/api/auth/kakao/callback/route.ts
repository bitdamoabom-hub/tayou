import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getSql } from '@/lib/db.ts';
import { loginWithCode } from '@/lib/kakao.ts';
import { kakaoEnv, setSession } from '@/lib/session.ts';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const state = jar.get('oauth_state')?.value;
  jar.delete('oauth_state');
  const code = url.searchParams.get('code');
  // NextResponse (mutable headers) so cookies set via cookies() reach the browser.
  if (!code || !state || state !== url.searchParams.get('state')) return NextResponse.redirect(`${url.origin}/login?error=state`);
  const userId = await loginWithCode(getSql(), kakaoEnv(), code, `${url.origin}/api/auth/kakao/callback`);
  if (!userId) return NextResponse.redirect(`${url.origin}/login?error=kakao`);
  await setSession(userId);
  return NextResponse.redirect(`${url.origin}/alerts?welcome=1`);
}
