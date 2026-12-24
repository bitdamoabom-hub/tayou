'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isIos } from '@/lib/ios.ts';
import { isNativeApp } from '@/lib/native.ts';
import { LangChips } from './me/LangSheet.tsx';
import HomePlaceSearch from './HomePlaceSearch.tsx';
import { HERO_MODE_KEY, type HeroMode } from '@/lib/home-hero.ts';
import { firstRun, saveHome, saveUse, type Use } from '@/lib/prefs.ts';
import { Briefcase, Bus, Check, Navigation, TrainFront, Zap } from 'lucide-react';
import { rich, useT } from '@/lib/i18n/client.tsx';

/** '1' = has been here; 'replay' = 내 정보 > 사용법 다시 보기 asked for the steps. */
export const ONBOARDED_KEY = 'tayou.onboarded';

type Step = 'intro' | 'use' | 'mode' | 'location' | 'push' | 'ios' | 'home';

const SETTLE_MS = 1000;
const iosApp = () => isIos() && (matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true);

function allSteps(): Step[] {
  if (iosApp()) return ['push'];
  // iPhone Safari can't do push at all: show how to add it to the home screen instead.
  // 언제·뭘 타는지 (docs/tayou-ux-redesign-plan.md §2) set up the home; 내 집 last, for 집으로 가기.
  return isIos() ? ['intro', 'use', 'mode', 'location', 'ios', 'home'] : ['intro', 'use', 'mode', 'location', 'push', 'home'];
}

export default function Onboarding() {
  const t = useT();
  const router = useRouter();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [i, setI] = useState(0);
  const [welcome, setWelcome] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(ONBOARDED_KEY), run = firstRun(saved, iosApp());
      if (run !== 'none') return setSteps(run === 'push' ? ['push'] : allSteps());
      if (saved) return;
      // After this visit's IosGeoTip and HandleSheet have looked: they start from the next one.
      const id = setTimeout(() => { try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch { /* private mode */ } }, SETTLE_MS);
      return () => clearTimeout(id);
    } catch { /* no storage: nothing to show */ }
  }, []);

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
      {step === 'use' && <UseStep onNext={next} />}
      {step === 'mode' && <ModeStep onNext={next} />}
      {step === 'home' && <HomeStep onNext={next} />}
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
            <img className="ic" src="/icon.svg?v=2" alt="" />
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

/** 주로 언제: both may be on; 외출 off hides the home's 방면 card. */
function UseStep({ onNext }: { onNext: () => void }) {
  const t = useT();
  const [use, setUse] = useState<Use>({ work: true, out: true });
  const opts = [['work', Briefcase, 'onb.useWork', 'onb.useWorkDesc'], ['out', Navigation, 'onb.useOut', 'onb.useOutDesc']] as const;
  return (
    <>
      <h2>{rich(t('onb.useTitle'))}</h2>
      <p className="desc">{t('onb.useDesc')}</p>
      <div className="onb-opts">
        {opts.map(([k, Icon, title, desc]) => (
          <button key={k} type="button" className="onb-opt" aria-pressed={use[k]} onClick={() => setUse(u => ({ ...u, [k]: !u[k] }))}>
            <span className="onb-ico"><Icon size={24} aria-hidden /></span>
            <span className="onb-txt"><b>{t(title)}</b><small>{t(desc)}</small></span>
            <span className="onb-check" aria-hidden><Check size={16} /></span>
          </button>
        ))}
      </div>
      <button className="btn block" onClick={() => { saveUse(use); onNext(); }}>{t('onb.next')}</button>
    </>
  );
}

/** 주로 뭘 타는지 = the home card's 버스·지하철 switch (lib/home-hero.ts), changeable there any time. */
function ModeStep({ onNext }: { onNext: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<HeroMode>('auto');
  const opts = [['bus', Bus, 'onb.modeBus', 'onb.modeBusDesc'], ['subway', TrainFront, 'onb.modeSub', 'onb.modeSubDesc'], ['auto', Zap, 'onb.modeBoth', 'onb.modeBothDesc']] as const;
  return (
    <>
      <h2>{rich(t('onb.modeTitle'))}</h2>
      <p className="desc">{t('onb.modeDesc')}</p>
      <div className="onb-opts" role="radiogroup" aria-label={t('onb.modeTitle').replace(/<\/?\w+>/g, '')}>
        {opts.map(([k, Icon, title, desc]) => (
          <button key={k} type="button" role="radio" className="onb-opt" aria-checked={mode === k} onClick={() => setMode(k)}>
            <span className="onb-ico"><Icon size={24} aria-hidden /></span>
            <span className="onb-txt"><b>{t(title)}</b><small>{t(desc)}</small></span>
          </button>
        ))}
      </div>
      <button className="btn block" onClick={() => { try { localStorage.setItem(HERO_MODE_KEY, mode); } catch { /* private mode */ } onNext(); }}>{t('onb.next')}</button>
    </>
  );
}

/** 내 집 (optional): 집으로 가기 shows the way home from wherever I am. */
function HomeStep({ onNext }: { onNext: () => void }) {
  const t = useT();
  return (
    <>
      <h2>{rich(t('onb.homeTitle'))}</h2>
      <p className="desc">{t('onb.homeDesc')}</p>
      <HomePlaceSearch onPick={p => { saveHome(p); onNext(); }} />
      <div className="later"><button className="link-btn" onClick={onNext}>{t('onb.later')}</button></div>
    </>
  );
}
