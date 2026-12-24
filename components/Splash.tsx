'use client';
import { useEffect, useState } from 'react';
import Wordmark from '@/components/Wordmark.tsx';
import { useT } from '@/lib/i18n/client.tsx';
import { isNativeApp } from '@/lib/native.ts';

/** Server-rendered so it covers the first paint; fades out once the app has hydrated (kept at least MIN_MS so it doesn't flash).
 *  Once per browser session: a reload or an alert tap later in the session goes straight to the screen. */
const MIN_MS = 700;
const SEEN = 'tayou.splash';
// Runs before hydration, so a seen splash never paints (.splash-seen in globals.css). <html> already ignores attribute mismatches.
// The Android app already showed its own splash: one is enough (window.Capacitor is there before the page's scripts).
const HIDE_IF_SEEN = `try{if(sessionStorage.getItem('${SEEN}')||window.Capacitor&&Capacitor.isNativePlatform())document.documentElement.classList.add('splash-seen')}catch(e){}`;

export default function Splash() {
  const t = useT();
  const [state, setState] = useState<'show' | 'hide' | 'gone'>('show');
  useEffect(() => {
    try {
      if (sessionStorage.getItem(SEEN) || isNativeApp()) return setState('gone');
      sessionStorage.setItem(SEEN, '1');
    } catch { /* private mode: show it every time, as before */ }
    const t1 = setTimeout(() => setState('hide'), MIN_MS);
    const t2 = setTimeout(() => setState('gone'), MIN_MS + 400);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  if (state === 'gone') return null;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: HIDE_IF_SEEN }} />
      <div className={`splash${state === 'hide' ? ' hide' : ''}`} aria-hidden>
        <img className="logo" src="/icon.svg?v=2" alt="" />
        <Wordmark />
        <div className="tagline">{t('splash.tagline')}</div>
      </div>
    </>
  );
}
