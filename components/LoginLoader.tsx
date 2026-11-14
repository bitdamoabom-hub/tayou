'use client';
// Google sign-in wait screen: a bus passing three stops (they light up as it goes), then a check when we're in.

const LABEL = { going: '구글로 이동하는 중…', checking: '계정 확인하는 중…', done: '환영해요' } as const;

export default function LoginLoader({ step }: { step: keyof typeof LABEL }) {
  return (
    <div className="login-loader" role="status" aria-live="polite">
      <img className="logo" src="/icon.svg" alt="" />
      <div className="wordmark">ta<em>you</em></div>
      {step === 'done'
        ? <div className="ll-check" aria-hidden>✓</div>
        : (
          <div className="ll-track" aria-hidden>
            <span className="ll-dot" /><span className="ll-dot" /><span className="ll-dot" />
            <span className="ll-bus">🚌</span>
          </div>
        )}
      <p>{LABEL[step]}</p>
    </div>
  );
}
