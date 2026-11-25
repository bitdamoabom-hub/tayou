'use client';
import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n/client.tsx';

/** Server-rendered so it covers the first paint; fades out once the app has hydrated (kept at least MIN_MS so it doesn't flash). */
const MIN_MS = 700;

export default function Splash() {
  const t = useT();
  const [state, setState] = useState<'show' | 'hide' | 'gone'>('show');
  useEffect(() => {
    const t1 = setTimeout(() => setState('hide'), MIN_MS);
    const t2 = setTimeout(() => setState('gone'), MIN_MS + 400);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  if (state === 'gone') return null;
  return (
    <div className={`splash${state === 'hide' ? ' hide' : ''}`} aria-hidden>
      <img className="logo" src="/icon.svg" alt="" />
      <div className="wordmark">ta<em>you</em></div>
      <div className="tagline">{t('splash.tagline')}</div>
    </div>
  );
}
