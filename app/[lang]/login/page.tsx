'use client';
// Google sign-in. Firebase redirects back here; the ID token is exchanged for our own session cookie (/api/auth/firebase).
// ?go=1 (the app's "Google로 시작하기" buttons) goes straight to Google instead of showing this page's button, in Korean only:
// other languages see the page, since visitors from China can't reach Google and sign in by email code instead.
import { useEffect, useState } from 'react';
import { finishGoogleLogin, startGoogleLogin } from '@/lib/firebase-client.ts';
import LoginLoader from '@/components/LoginLoader.tsx';
import { safeNext } from '@/lib/next-path.ts';
import { isNativeApp, nativeGoogleIdToken } from '@/lib/native.ts';
import { externalUrl, inAppOf, shouldAutoGoogle, type InApp } from '@/lib/install.ts';
import { track } from '@/lib/track.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';

const DONE_MS = 600; // let the ✓ land before leaving
const NEXT_KEY = 'tayou.next';

export default function LoginPage() {
  const t = useT();
  const lang = useLang();
  const [state, setState] = useState<'checking' | 'idle' | 'busy' | 'exchanging' | 'done' | 'error'>('checking');
  const [inApp, setInApp] = useState<{ kind: InApp; out: string | null } | null>(null);

  useEffect(() => {
    const native = isNativeApp();
    const ua = navigator.userAgent;
    const kind = native ? null : inAppOf(ua);
    if (kind) setInApp({ kind, out: externalUrl(kind, ua, location.href) });
    finishGoogleLogin().then(async token => {
      if (!token) {
        const q = new URLSearchParams(location.search);
        if (shouldAutoGoogle(q.has('go'), lang, kind, native)) {
          // ?next= survives the trip to Google here: the URL's query is cleared below.
          try { const n = q.get('next'); if (n) sessionStorage.setItem(NEXT_KEY, n); else sessionStorage.removeItem(NEXT_KEY); } catch { /* private mode */ }
          history.replaceState(null, '', '/login'); // Back from Google lands on the button, not another redirect
          return go();
        }
        try { const n = q.get('next'); if (n) sessionStorage.setItem(NEXT_KEY, n); } catch { /* private mode */ } // the email login leaves from here too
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
    leave();
  }

  function leave() {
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
      {inApp ? (
        <>
          <div className="banner login-inapp">{rich(t(inApp.kind === 'kakao' ? 'login.inappKakao' : 'login.inapp'))}</div>
          <EmailLogin onDone={isNew => { track(isNew ? 'sign_up' : 'login', { method: 'email' }); leave(); }} />
          {inApp.out ? <a className="btn ghost block login-ext" href={inApp.out}>{t('install.openBrowser')}</a>
            : <p className="muted login-or">{rich(t('install.inappIos'))}</p>}
        </>
      ) : (
        <>
          <button className="btn block google" onClick={go}>{t('common.google')}</button>
          <p className="muted login-or">{t('login.or')}</p>
          <EmailLogin onDone={isNew => { track(isNew ? 'sign_up' : 'login', { method: 'email' }); leave(); }} />
        </>
      )}
    </div>
  );
}

/** Email → 6-digit code by mail → session. Error codes from app/api/auth/email/* map to login.email.err.<code>. */
function EmailLogin({ onDone }: { onDone: (isNew: boolean) => void }) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [pw, setPw] = useState(false); // 심사용 계정: a password instead of a mailed code
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function call(path: string, body: object) {
    setBusy(true); setErr(null);
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = await r?.json().catch(() => null) as { ok?: boolean; error?: string; left?: number; isNew?: boolean; password?: boolean } | null;
    setBusy(false);
    if (!r?.ok || !j?.ok) setErr(t(`login.email.err.${j?.error ?? 'send_failed'}` as Parameters<typeof t>[0], { left: j?.left ?? 0 }));
    return r?.ok && j?.ok ? j : null;
  }

  return (
    <form className="login-email" onSubmit={async e => {
      e.preventDefault();
      if (!sent) { const j = await call('/api/auth/email/send', { email }); if (j) { setPw(j.password === true); setSent(true); } return; }
      const j = await call('/api/auth/email/verify', { email, code });
      if (j) onDone(j.isNew === true);
    }}>
      <h2>{t('login.email.title')}</h2>
      <input className="rp-input" type="email" required autoComplete="email" placeholder={t('login.email.ph')} value={email} disabled={sent || busy}
        onChange={e => setEmail(e.target.value)} />
      {sent && pw && <input className="rp-input" type="password" autoComplete="current-password" required placeholder={t('login.email.pwPh')}
        value={code} disabled={busy} onChange={e => setCode(e.target.value)} autoFocus />}
      {sent && !pw && <>
        <p className="muted">{t('login.email.sent', { email })}</p>
        <input className="rp-input" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder={t('login.email.codePh')}
          value={code} disabled={busy} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
      </>}
      {err && <p className="error">{err}</p>}
      <button className="btn block" disabled={busy}>{t(sent ? 'login.email.verify' : 'login.email.send')}</button>
      {sent && <button type="button" className="link-btn" onClick={() => { setSent(false); setCode(''); setErr(null); }}>{t('login.email.other')}</button>}
    </form>
  );
}
