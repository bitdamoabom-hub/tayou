'use client';
// 오늘 패스 (2026-11-26, user): a free account taps "쿠팡 들르고 오늘 패스 받기" once a KST day before making an alert, a routine
// or turning one back on; 탔어요 saves first and asks after. Alerts already made are always sent.
// Off since 2026-11-27 (user): on again with NEXT_PUBLIC_PASS_ON=1 in Vercel, or by changing passOn back.
import { kstNow } from './alert-logic.ts';
import { loadMe } from './alerts-client.ts';

export const COUPANG_LINK = 'https://link.coupang.com/a/iZhZDJVvjM';
export const passOn = () => process.env.NEXT_PUBLIC_PASS_ON === '1';

/** Koreans only (2026-11-26, user: 쿠팡 means nothing to visitors): the screen is in Korean and so is the phone.
 * The screen alone isn't enough: everyone gets Korean until other languages are ready (lib/i18n). */
export const koreanUser = (pageLang: string, phoneLangs: readonly string[]) =>
  pageLang.toLowerCase().startsWith('ko') && phoneLangs.some(l => l.toLowerCase().startsWith('ko'));

let passDay: string | null = null; // KST date this device already knows the pass for (no /api/me call per form)
const today = () => kstNow(new Date()).date;

/** true = show the pass card first. Logged out, subscribers, non-Korean users, a pass today or a failed check never block. */
// shortcut: checked on the screen only (the alert APIs don't ask for the pass); add a server check if people get around it.
export async function needPass(): Promise<boolean> {
  if (!passOn() || passDay === today() || !koreanUser(document.documentElement.lang, navigator.languages ?? [navigator.language])) return false;
  const u = await loadMe().catch(() => null);
  if (!u) return false;
  if (u.plan === 'paid' || u.pass) { passDay = today(); return false; }
  return true;
}

/** The pass link was tapped: remember it here and on the account (keepalive: the page may go to the background as 쿠팡 opens). */
export function takePass() {
  passDay = today();
  fetch('/api/pass', { method: 'POST', keepalive: true }).catch(() => {});
}
