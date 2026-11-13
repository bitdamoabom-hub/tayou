// Kakao OAuth + "나에게 보내기". fetch only, so the Worker can use it too.
import { encrypt, decrypt } from './crypto.ts';
import type { getSql } from './db.ts';

type Sql = ReturnType<typeof getSql>;
export type KakaoEnv = { KAKAO_REST_API_KEY: string; KAKAO_CLIENT_SECRET: string; TOKEN_ENC_KEY: string };
export type UserTokens = { id: number; access_token_enc: string; refresh_token_enc: string; access_expires_at: string | Date };
type TokenRes = { access_token: string; expires_in: number; refresh_token?: string; refresh_token_expires_in?: number };

export const authorizeUrl = (env: KakaoEnv, redirectUri: string, state: string) =>
  `https://kauth.kakao.com/oauth/authorize?response_type=code&scope=talk_message&client_id=${env.KAKAO_REST_API_KEY}` +
  `&redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}`;

async function tokenRequest(env: KakaoEnv, params: Record<string, string>): Promise<TokenRes | null> {
  const r = await fetch('https://kauth.kakao.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    // client_secret only when enabled in Kakao Developers; an empty value would be rejected
    body: new URLSearchParams({ client_id: env.KAKAO_REST_API_KEY, ...(env.KAKAO_CLIENT_SECRET ? { client_secret: env.KAKAO_CLIENT_SECRET } : {}), ...params }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  return r?.ok ? r.json() : null;
}

const after = (sec: number) => new Date(Date.now() + sec * 1000);

/** Login callback: code → tokens → profile → upsert user. Returns our user id, or null on failure. */
export async function loginWithCode(sql: Sql, env: KakaoEnv, code: string, redirectUri: string): Promise<number | null> {
  const tok = await tokenRequest(env, { grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  if (!tok?.refresh_token) return null;
  const me = await fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: `Bearer ${tok.access_token}` } })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);
  if (!me?.id) return null;
  const nickname = me.kakao_account?.profile?.nickname ?? me.properties?.nickname ?? null;
  const [acc, ref] = await Promise.all([encrypt(tok.access_token, env.TOKEN_ENC_KEY), encrypt(tok.refresh_token, env.TOKEN_ENC_KEY)]);
  const rows = await sql`
    insert into users (kakao_id, nickname, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at)
    values (${me.id}, ${nickname}, ${acc}, ${ref}, ${after(tok.expires_in)}, ${after(tok.refresh_token_expires_in ?? 5_184_000)})
    on conflict (kakao_id) do update set nickname = excluded.nickname, access_token_enc = excluded.access_token_enc,
      refresh_token_enc = excluded.refresh_token_enc, access_expires_at = excluded.access_expires_at,
      refresh_expires_at = excluded.refresh_expires_at, kakao_status = 'ok'
    returning id`;
  return Number(rows[0].id);
}

/** true → getValidAccessToken will call Kakao and update the DB (2 extra requests). */
export const needsRefresh = (u: UserTokens) => new Date(u.access_expires_at).getTime() - Date.now() <= 10 * 60_000;

/** Returns a usable access token, refreshing when it expires within 10 minutes. null → user must log in again. */
export async function getValidAccessToken(sql: Sql, env: KakaoEnv, u: UserTokens): Promise<string | null> {
  if (!needsRefresh(u)) return decrypt(u.access_token_enc, env.TOKEN_ENC_KEY);
  const tok = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: await decrypt(u.refresh_token_enc, env.TOKEN_ENC_KEY) });
  if (!tok) {
    console.error('kakao refresh failed', u.id);
    await sql`update users set kakao_status = 'reauth' where id = ${u.id}`;
    return null;
  }
  const acc = await encrypt(tok.access_token, env.TOKEN_ENC_KEY);
  if (tok.refresh_token) { // Kakao only sends a new refresh token when the old one is close to expiry
    const ref = await encrypt(tok.refresh_token, env.TOKEN_ENC_KEY);
    await sql`update users set access_token_enc = ${acc}, access_expires_at = ${after(tok.expires_in)},
      refresh_token_enc = ${ref}, refresh_expires_at = ${after(tok.refresh_token_expires_in ?? 5_184_000)} where id = ${u.id}`;
  } else {
    await sql`update users set access_token_enc = ${acc}, access_expires_at = ${after(tok.expires_in)} where id = ${u.id}`;
  }
  return tok.access_token;
}

export async function sendMemo(accessToken: string, text: string, linkUrl: string): Promise<boolean> {
  const template = { object_type: 'text', text, link: { web_url: linkUrl, mobile_web_url: linkUrl }, button_title: '알림 보기' };
  const r = await fetch('https://kapi.kakao.com/v2/api/talk/memo/default/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: new URLSearchParams({ template_object: JSON.stringify(template) }),
    signal: AbortSignal.timeout(8000),
  }).catch(e => { console.error('kakao send failed', (e as Error).message); return null; });
  if (!r) return false;
  const body = await r.text();
  const ok = r.ok && JSON.parse(body || '{}')?.result_code === 0;
  if (!ok) console.error('kakao send rejected', r.status, body.slice(0, 200));
  return ok;
}
