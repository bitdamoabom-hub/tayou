'use client';
// Google sign-in. Firebase redirects back here; the ID token is exchanged for our own session cookie (/api/auth/firebase).
// ?go=1 (the app's "Google로 시작하기" buttons) goes straight to Google instead of showing this page's button.
import { useEffect, useState } from 'react';
import { finishGoogleLogin, startGoogleLogin } from '@/lib/firebase-client.ts';

export default function LoginPage() {
  const [state, setState] = useState<'checking' | 'idle' | 'busy' | 'error'>('checking');

  useEffect(() => {
    finishGoogleLogin().then(async token => {
      if (!token) {
        if (new URLSearchParams(location.search).has('go')) {
          history.replaceState(null, '', '/login'); // Back from Google lands on the button, not another redirect
          return go();
        }
        return setState('idle');
      }
      const r = await fetch('/api/auth/firebase', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      if (r.ok) location.replace('/me?welcome=1'); else setState('error');
    }).catch(e => { console.error('google login', e); setState('error'); });
  }, []);

  function go() {
    setState('busy');
    startGoogleLogin().catch(e => { console.error('google login', e); setState('error'); });
  }

  return (
    <div className="page">
      <h1>로그인</h1>
      <p className="muted">로그인하면 알림을 만들고 휴대폰으로 받을 수 있어요.</p>
      {state === 'error' && <p className="error">로그인하지 못했어요. 다시 시도해 주세요.</p>}
      {state === 'checking'
        ? <p className="muted">확인하는 중…</p>
        : <button className="btn block google" onClick={go} disabled={state === 'busy'}>{state === 'busy' ? '구글로 이동하는 중…' : 'Google로 시작하기'}</button>}
    </div>
  );
}
