'use client';
// Google sign-in. Firebase redirects back here; the ID token is exchanged for our own session cookie (/api/auth/firebase).
// ?go=1 (the app's "Google로 시작하기" buttons) goes straight to Google instead of showing this page's button.
import { useEffect, useState } from 'react';
import { finishGoogleLogin, startGoogleLogin } from '@/lib/firebase-client.ts';
import LoginLoader from '@/components/LoginLoader.tsx';
import { safeNext } from '@/lib/next-path.ts';
import { isNativeApp, nativeGoogleIdToken } from '@/lib/native.ts';
import { track } from '@/lib/track.ts';
import { useT } from '@/lib/i18n/client.tsx';

const DONE_MS = 600; // let the ✓ land before leaving
const NEXT_KEY = 'tayou.next';

export default function LoginPage() {
  const t = useT();
  const [state, setState] = useState<'checking' | 'idle' | 'busy' | 'exchanging' | 'done' | 'error'>('checking');

  useEffect(() => {
    finishGoogleLogin().then(async token => {
      if (!token) {
        const q = new URLSearchParams(location.search);
        if (q.has('go')) {
          // ?next= survives the trip to Google here: the URL's query is cleared below.
          try { const n = q.get('next'); if (n) sessionStorage.setItem(NEXT_KEY, n); else sessionStorage.removeItem(NEXT_KEY); } catch { /* private mode */ }
          history.replaceState(null, '', '/login'); // Back from Google lands on the button, not another redirect
          return go();
        }
        return setState('idle');
      }
      await exchange(token);
    }).catch(e => { console.error('google login', e); setState('error'); });
  }, []);

  // Firebase ID token → our session cookie, then back to where the user started.
  async function exchange(token: string) {
    setState('exchanging');
    const r = await fetch('/api/auth/firebase', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
    if (!r.ok) return setState('error');
    track((await r.json().catch(() => null))?.isNew ? 'sign_up' : 'login', { method: 'google' });
    setState('done');
    let next: string | null = null;
    try { next = sessionStorage.getItem(NEXT_KEY); sessionStorage.removeItem(NEXT_KEY); } catch { /* private mode */ }
    setTimeout(() => location.replace(safeNext(next)), DONE_MS);
  }

  function go() {
    setState('busy');
    if (isNativeApp()) { // Google blocks sign-in inside WebViews: the app signs in natively instead of redirecting
      nativeGoogleIdToken().then(exchange).catch(e => { console.error('google login', e); setState('idle'); });
      return;
    }
    startGoogleLogin().catch(e => { console.error('google login', e); setState('error'); });
  }

  if (state === 'busy') return <LoginLoader step="going" />;
  if (state === 'checking' || state === 'exchanging') return <LoginLoader step="checking" />;
  if (state === 'done') return <LoginLoader step="done" />;
  return (
    <div className="page">
      <h1>{t('login.title')}</h1>
      <p className="muted">{t('login.desc')}</p>
      {state === 'error' && <p className="error">{t('login.error')}</p>}
      <button className="btn block google" onClick={go}>{t('common.google')}</button>
    </div>
  );
}
