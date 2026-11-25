import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getSql } from '@/lib/db.ts';
import { setSession } from '@/lib/session.ts';
import { LANG_COOKIE, pickLang } from '@/lib/i18n/index.ts';

const cookieOf = (req: Request, name: string) =>
  req.headers.get('cookie')?.split(';').map(c => c.trim().split('=')).find(([k]) => k === name)?.[1];

const PROJECT = 'tayou-60798';
// Firebase ID tokens are signed with these Google keys (cached by jose between requests).
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

// POST { token }: a Firebase ID token from the Google sign-in → our session cookie.
export async function POST(req: Request) {
  const token = (await req.json().catch(() => null))?.token;
  if (typeof token !== 'string') return Response.json({ error: 'bad request' }, { status: 400 });
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(token, JWKS, { issuer: `https://securetoken.google.com/${PROJECT}`, audience: PROJECT, algorithms: ['RS256'] }));
  } catch (e) {
    console.error('firebase token rejected', (e as Error).message);
    return Response.json({ error: 'invalid token' }, { status: 401 });
  }
  const uid = claims.sub;
  if (!uid) return Response.json({ error: 'invalid token' }, { status: 401 });
  const name = typeof claims.name === 'string' ? claims.name.slice(0, 40) : null;
  const email = typeof claims.email === 'string' ? claims.email : null;
  const [u] = await getSql()`
    insert into users (firebase_uid, nickname, email) values (${uid}, ${name}, ${email})
    on conflict (firebase_uid) do update set nickname = excluded.nickname, email = excluded.email
    returning id, (xmax = 0) as "isNew"`; // xmax 0 = inserted, not updated
  // This device's language goes with the account for push wording. Separate and allowed to fail: before DB 042 there is no column.
  const lang = pickLang(cookieOf(req, LANG_COOKIE), req.headers.get('accept-language'));
  await getSql()`update users set lang = ${lang} where id = ${u.id}`.catch(() => {});
  await setSession(Number(u.id));
  return Response.json({ ok: true, isNew: u.isNew === true });
}
