// 홈 화면에 앱처럼 설치: 안드로이드는 크롬이 주는 설치 창(beforeinstallprompt), 아이폰은 안내만 (애플이 버튼을 막음).
// 카톡·인스타·네이버 같은 앱 안 브라우저는 설치도 알림도 안 되니 바깥 브라우저로 내보낸다. UI: components/InstallPrompt.tsx.

export type InApp = 'kakao' | 'other' | null;

/** The in-app browser this user agent belongs to; null = a real browser (or our Android app). */
export function inAppOf(ua: string): InApp {
  if (/KAKAOTALK/i.test(ua)) return 'kakao';
  if (/Instagram|FBAN|FBAV|FB_IAB|NAVER\(inapp|Line\/|DaumApps|everytimeApp|BAND\/|; wv\)/i.test(ua)) return 'other';
  return null;
}

export const isAndroidUa = (ua: string) => /Android/i.test(ua);

/** Auto-jumping straight to Google on ?go=1 only works outside in-app browsers (or in our native app, which uses native sign-in). */
export const shouldAutoGoogle = (hasGo: boolean, lang: string, inApp: InApp, native: boolean) =>
  hasGo && lang === 'ko' && (native || inApp === null);

/** A link that leaves the in-app browser; null = no way out but the user's own menu (iPhone Instagram etc.). */
export function externalUrl(inApp: InApp, ua: string, href: string): string | null {
  if (inApp === 'kakao') return `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`;
  if (inApp === 'other' && isAndroidUa(ua)) {
    const u = new URL(href);
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
  }
  return null;
}

/** Not the home-screen app or our Android app: 내 정보 shows 앱처럼 쓰기 (a computer gets the phone steps). Client only. */
export const installable = (native: boolean) => !native && !standalone();

/** Already opened from the home screen. */
export const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: InstallEvent | null = null;

/** Keep Chrome's install offer for our own button (it fires once, early). Call once on start. */
export function listenInstall() {
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as InstallEvent; });
  addEventListener('appinstalled', () => { deferred = null; });
}

export const canPrompt = () => deferred !== null;

/** Chrome's install dialog; true = installed. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null; // each offer works once
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}

const SNOOZE_KEY = 'tayou.installSnooze';
const SNOOZE_MS = 7 * 24 * 3600 * 1000;
export const snoozed = (now = Date.now()) => { try { return now - Number(localStorage.getItem(SNOOZE_KEY) ?? 0) < SNOOZE_MS; } catch { return true; } };
export const snooze = () => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch { /* asks again next time */ } };
