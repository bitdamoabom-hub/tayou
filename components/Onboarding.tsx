'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isIos } from '@/lib/ios.ts';
import { isNativeApp } from '@/lib/native.ts';
import { LangChips } from './me/LangSheet.tsx';
import { rich, useT } from '@/lib/i18n/client.tsx';

/** First run only. Re-shown from 내 정보 > 사용법 다시 보기 (which clears the key). */
export const ONBOARDED_KEY = 'tayou.onboarded';

type Step = 'intro' | 'location' | 'push' | 'ios';

function stepsForDevice(): Step[] {
  const ios = isIos();
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  // The home-screen app has its own storage, so it lands here again: only the step that needs it (push works only there).
  if (ios && standalone) return ['push'];
  // iPhone Safari can't do push at all: show how to add it to the home screen instead.
  return ios ? ['intro', 'location', 'ios'] : ['intro', 'location', 'push'];
}

const seen = () => { try { return localStorage.getItem(ONBOARDED_KEY) === '1'; } catch { return true; } };

export default function Onboarding() {
  const t = useT();
  const router = useRouter();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [i, setI] = useState(0);
  const [welcome, setWelcome] = useState(false);

  useEffect(() => { if (!seen()) setSteps(stepsForDevice()); }, []);

  if (welcome) return (
    <div className="welcome-back" role="dialog" aria-label={t('onb.doneLabel')}>
      <div className="welcome-card">
        <div className="big">🎉</div>
        <h3>{t('onb.doneTitle')}</h3>
        <p>{rich(t('onb.doneBody'))}</p>
        <button className="btn block" onClick={() => { setWelcome(false); router.push('/'); }}>{t('onb.doneGo')}</button>
      </div>
    </div>
  );
  if (!steps) return null;

  const step = steps[i];
  const finish = () => {
    try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch { /* shows again next visit */ }
    setSteps(null);
    if (step !== 'push' || steps.length > 1) setWelcome(true);
  };
  const next = () => (i + 1 < steps.length ? setI(i + 1) : finish());

  return (
    <div className="onb" role="dialog" aria-label={t('onb.label')}>
      {step !== 'intro' && step !== 'location' && <button className="skip" onClick={finish}>{t('onb.skip')}</button>}
      {steps.length > 1 && <div className="dots" aria-hidden>{steps.map((s, k) => <i key={s} className={k === i ? 'on' : ''} />)}</div>}
      {step === 'intro' && <Intro onNext={next} />}
      {step === 'location' && <Location onNext={next} />}
      {step === 'push' && <Push onNext={next} />}
      {step === 'ios' && <Ios onNext={next} />}
    </div>
  );
}

function Intro({ onNext }: { onNext: () => void }) {
  const t = useT();
  return (
    <>
      <LangChips />
      <h2>{rich(t('onb.introTitle'))}</h2>
      <p className="desc">{t('onb.introDesc')}</p>
      <div className="art">
        <div className="stopline" aria-hidden>
          <span className="bus">🚌</span>
          {[0, 25, 50, 75, 100].map(x => <span key={x} className={`st${x === 100 ? ' me' : ''}`} style={{ left: `${x}%` }} />)}
          <span className="lbl">{t('onb.myStop')}</span>
        </div>
      </div>
      <button className="btn block" onClick={onNext}>{t('onb.start')}</button>
    </>
  );
}

const DENIED_MS = 1500;

// "Later" since 11-28 (a visitor may not want to share location yet; the app works with search). A denial still moves on.
function Location({ onNext }: { onNext: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const ask = () => {
    if (!navigator.geolocation) return onNext();
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      () => onNext(),
      () => { setBusy(false); setDenied(true); setTimeout(onNext, DENIED_MS); },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };
  return (
    <>
      <h2>{rich(t('onb.locTitle'))}</h2>
      <p className="desc">{t('onb.locDesc')}</p>
      <div className="art"><div className="glow" aria-hidden>📍</div></div>
      {denied ? <p className="desc" role="status">{t('onb.locDenied')}</p>
        : <button className="btn block" onClick={ask} disabled={busy}>{busy ? t('onb.locBusy') : t('onb.locAllow')}</button>}
      {!denied && <div className="later"><button className="link-btn" onClick={onNext} disabled={busy}>{t('onb.later')}</button></div>}
    </>
  );
}

function Push({ onNext }: { onNext: () => void }) {
  const t = useT();
  // Only the OS permission here: the subscription is saved once the user logs in (PushButton picks up a granted permission).
  const ask = async () => {
    if (isNativeApp()) await import('@/lib/native-push.ts').then(p => p.askNativePushPermission(t)).catch(() => null); // app: NativeBridge saves the token after login
    else if ('Notification' in window) await Notification.requestPermission().catch(() => null);
    onNext();
  };
  return (
    <>
      <h2>{rich(t('onb.pushTitle'))}</h2>
      <p className="desc">{t('onb.pushDesc')}</p>
      <div className="art">
        <div className="lock-preview" aria-hidden>
          <div className="clock"><b>7:42</b>{t('onb.pushClockSub')}</div>
          <div className="noti">
            <img className="ic" src="/icon.svg" alt="" />
            <div><b>{t('onb.pushNotiTitle')}</b><p>{rich(t('onb.pushNotiBody'))}</p></div>
          </div>
        </div>
      </div>
      <button className="btn block" onClick={ask}>{t('onb.pushAllow')}</button>
      <div className="later"><button className="link-btn" onClick={onNext}>{t('onb.later')}</button></div>
    </>
  );
}

function Ios({ onNext }: { onNext: () => void }) {
  const t = useT();
  return (
    <>
      <h2>{rich(t('onb.iosTitle'))}</h2>
      <p className="desc">{t('onb.iosDesc')}</p>
      <div className="art">
        <div className="ios-steps">
          <div><span className="n">1</span><span>{rich(t('onb.ios1'))}</span></div>
          <div><span className="n">2</span><span>{rich(t('onb.ios2'))}</span></div>
          <div><span className="n">3</span><span>{rich(t('onb.ios3'))}</span></div>
        </div>
      </div>
      <button className="btn block" onClick={onNext}>{t('onb.ok')}</button>
    </>
  );
}
