'use client';
// 오늘 패스 (2026-11-26, user): a free account taps "쿠팡 들르고 오늘 패스 받기" once a KST day before making an alert, a routine
// or turning one back on; 탔어요 saves first and asks after. Alerts already made are always sent. Off: NEXT_PUBLIC_PASS_OFF=1.
import { kstNow } from './alert-logic.ts';
import { loadMe } from './alerts-client.ts';

export const COUPANG_LINK = 'https://link.coupang.com/a/iZhZDJVvjM';
export const passOn = () => process.env.NEXT_PUBLIC_PASS_OFF !== '1';

let passDay: string | null = null; // KST date this device already knows the pass for (no /api/me call per form)
const today = () => kstNow(new Date()).date;

/** true = show the pass card first. Logged out, subscribers, a pass today or a failed check never block. */
// shortcut: checked on the screen only (the alert APIs don't ask for the pass); add a server check if people get around it.
export async function needPass(): Promise<boolean> {
  if (!passOn() || passDay === today()) return false;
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
