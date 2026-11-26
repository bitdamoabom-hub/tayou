// 하차 알림 + 출퇴근 루틴 환승: one arrivals read at the next stop (the app's cached API), then the "갈아탈 차" lines.
import { nextSecs, nextUrl, readySec, transferText, type Transfer } from '../../lib/routine-transfer.ts';
import type { Lang } from '../../lib/i18n/index.ts';

/** The ride's message with the transfer lines under it; just the message when the arrivals can't be read. */
export async function withTransfer(app: string, message: string, t: Transfer, kind: 'bus' | 'subway', before: number, now: number, lang: Lang = 'ko'): Promise<string> {
  const data = await fetch(nextUrl(app, t.next), { signal: AbortSignal.timeout(5000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  return `${message}
${transferText(t, nextSecs(t.next, data, now), readySec(kind, before, t.walk), now, lang)}`;
}
