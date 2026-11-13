import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import type { KakaoEnv } from './kakao.ts';

const secret = () => new TextEncoder().encode(process.env.SESSION_SECRET);
const MAX_AGE = 60 * 60 * 24 * 60; // 60 days, matches Kakao refresh token lifetime

export async function setSession(userId: number) {
  const jwt = await new SignJWT({ uid: userId }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime(`${MAX_AGE}s`).sign(secret());
  (await cookies()).set('session', jwt, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: MAX_AGE });
}

export async function clearSession() {
  (await cookies()).delete('session');
}

export async function getUserId(): Promise<number | null> {
  const jwt = (await cookies()).get('session')?.value;
  if (!jwt) return null;
  try {
    return Number((await jwtVerify(jwt, secret())).payload.uid);
  } catch {
    return null;
  }
}

export const kakaoEnv = (): KakaoEnv => ({
  KAKAO_REST_API_KEY: process.env.KAKAO_REST_API_KEY!,
  KAKAO_CLIENT_SECRET: process.env.KAKAO_CLIENT_SECRET!,
  TOKEN_ENC_KEY: process.env.TOKEN_ENC_KEY!,
});
