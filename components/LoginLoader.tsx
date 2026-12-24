'use client';
// Google sign-in wait screen: a bus passing three stops (they light up as it goes), then a check when we're in.

import Wordmark from '@/components/Wordmark.tsx';
import { useT } from '@/lib/i18n/client.tsx';

const LABEL = { going: 'login.going', checking: 'login.checking', done: 'login.done' } as const;

export default function LoginLoader({ step }: { step: keyof typeof LABEL }) {
  const t = useT();
  return (
    <div className="login-loader" role="status" aria-live="polite">
      <img className="logo" src="/icon.svg?v=2" alt="" />
      <Wordmark />
      {step === 'done'
        ? <div className="ll-check" aria-hidden>✓</div>
        : (
          <div className="ll-track" aria-hidden>
            <span className="ll-dot" /><span className="ll-dot" /><span className="ll-dot" />
            <span className="ll-bus">🚌</span>
          </div>
        )}
      <p>{t(LABEL[step])}</p>
    </div>
  );
}
