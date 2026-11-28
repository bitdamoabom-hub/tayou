// Outgoing mail through Cloudflare Email Service (REST). The sender domain must be onboarded there (it needs Cloudflare DNS).
// Env: CF_ACCOUNT_ID, CF_EMAIL_TOKEN (API token with Email Sending: Edit). Without them in dev, the mail is printed instead.
export const MAIL_FROM = 'no-reply@tayou.co.kr';

export async function sendMail(m: { to: string; subject: string; text: string; html: string }): Promise<boolean> {
  const account = process.env.CF_ACCOUNT_ID, token = process.env.CF_EMAIL_TOKEN;
  if (!account || !token) {
    if (process.env.NODE_ENV !== 'production') { console.log(`[mail] to ${m.to}: ${m.subject}`); return true; }
    console.error('mail: CF_ACCOUNT_ID / CF_EMAIL_TOKEN missing');
    return false;
  }
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/email/sending/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: MAIL_FROM, ...m }),
    signal: AbortSignal.timeout(10_000),
  }).catch(e => { console.error('mail send', (e as Error).message); return null; });
  if (!r) return false;
  const j = await r.json().catch(() => null) as { success?: boolean; errors?: unknown } | null;
  if (!r.ok || !j?.success) console.error('mail send', r.status, JSON.stringify(j?.errors ?? null));
  return r.ok && !!j?.success;
}
