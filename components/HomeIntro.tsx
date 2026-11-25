'use client';
// Logged-out home: what tayou does, in four small pictures, then sign-in. Spec: docs/superpowers/specs/2026-11-15-home-now-design.md (B).
import { useT } from '@/lib/i18n/client.tsx';

export default function HomeIntro() {
  const t = useT();
  return (
    <section className="intro" aria-labelledby="intro-h">
      <h2 id="intro-h" className="intro-h">{t('intro.title')}</h2>
      <div className="intro-grid">
        <div className="intro-cell">
          <div className="intro-pic now-track" aria-hidden>
            <span className="now-bus" /><span className="now-stop" /><span className="now-stop" /><span className="now-stop mine" />
          </div>
          <b>{t('intro.alertTitle')}</b>
          <span>{t('intro.alertSub')}</span>
        </div>
        <div className="intro-cell">
          <div className="intro-pic" aria-hidden><span className="intro-chip"><span className="now-dot accent" />{t('intro.goChip')}</span></div>
          <b>{t('intro.goTitle')}</b>
          <span>{t('intro.goSub')}</span>
        </div>
        <div className="intro-cell">
          <div className="intro-pic" aria-hidden><span className="intro-clock">23:48</span></div>
          <b>{t('intro.lastTitle')}</b>
          <span>{t('intro.lastSub')}</span>
        </div>
        <div className="intro-cell">
          <div className="intro-pic" aria-hidden><span className="intro-door">5-1</span></div>
          <b>{t('intro.doorTitle')}</b>
          <span>{t('intro.doorSub')}</span>
        </div>
      </div>
      <a className="btn block google intro-cta" href="/login?go=1">{t('common.google')}</a>
      <p className="intro-note">{t('intro.note')}</p>
    </section>
  );
}
