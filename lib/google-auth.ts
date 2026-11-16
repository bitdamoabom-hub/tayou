// Google OAuth access token from a service account key (JSON) — for FCM (Worker) and the Play Developer API (web).
import { SignJWT, importPKCS8 } from 'jose';

type ServiceAccount = { client_email: string; private_key: string };
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const cache = new Map<string, { token: string; exp: number }>(); // per service account + scope, lives as long as the instance

export async function serviceAccountAssertion(sa: ServiceAccount, scope: string, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  return new SignJWT({ scope }).setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email).setAudience(TOKEN_URL).setIssuedAt(nowSec).setExpirationTime(nowSec + 3600)
    .sign(await importPKCS8(sa.private_key, 'RS256'));
}

export async function googleAccessToken(saJson: string, scope: string): Promise<string> {
  const sa = JSON.parse(saJson) as ServiceAccount;
  const key = `${sa.client_email} ${scope}`;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.token;
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await serviceAccountAssertion(sa, scope) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`google token ${r.status}`);
  const { access_token, expires_in } = await r.json() as { access_token: string; expires_in: number };
  cache.set(key, { token: access_token, exp: Date.now() + Math.min(expires_in - 600, 3000) * 1000 }); // refresh ~10 min early
  return access_token;
}
