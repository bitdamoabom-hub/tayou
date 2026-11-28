// Email code login: the send limits (user, 2026-11-28) and the code helpers. Counting lives in app/api/auth/email/send.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const LIMITS = {
  perEmailDay: 1, // codes per email per KST day (also stops back-to-back requests)
  perIpHour: 1, // codes per client IP per hour
  perDay: 200, // whole service per KST day
  perMonth: 3000, // whole service per KST month: after this, only emails that already have an account get codes
};
export const CODE_MIN = 10; // a code works for 10 minutes
export const MAX_TRIES = 5; // wrong codes before the code is dead

export type Counts = { emailToday: number; ipHour: number; today: number; month: number };
export type Refusal = 'email_day' | 'ip_hour' | 'day_full' | 'month_full';

/** Why this send is refused, or null to send. Service-wide caps first so a full day says so even to a new email. */
export function refusal(c: Counts, isNew: boolean): Refusal | null {
  if (c.today >= LIMITS.perDay) return 'day_full';
  if (isNew && c.month >= LIMITS.perMonth) return 'month_full';
  if (c.emailToday >= LIMITS.perEmailDay) return 'email_day';
  if (c.ipHour >= LIMITS.perIpHour) return 'ip_hour';
  return null;
}

/** Lowercased address, or null when it can't be one. */
export function cleanEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
}

export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');

const hmac = (s: string) => createHmac('sha256', process.env.SESSION_SECRET ?? '').update(s).digest('hex');
export const codeHash = (email: string, code: string) => hmac(`code:${email}:${code}`);
export const ipHash = (ip: string) => hmac(`ip:${ip}`);

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// 결제사 심사용 계정 (env REVIEW_EMAIL + REVIEW_PASSWORD): no mail is sent, the password stands in for the code. Unset = no such account.
export const isReviewEmail = (email: string) => !!process.env.REVIEW_EMAIL && cleanEmail(process.env.REVIEW_EMAIL) === email;
export function reviewPassOk(pass: string): boolean {
  const p = process.env.REVIEW_PASSWORD ?? '';
  return p.length >= 12 && sameHash(hmac(`review:${pass}`), hmac(`review:${p}`)); // hashed first: same length, so the compare leaks nothing
}
