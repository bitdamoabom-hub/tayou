'use client';
// 마이 (design 2026-12-01): profile, 교통약자 모드, the main list (저장한 장소·알림 설정·언어·고객센터·앱 정보), then the settings (⚙): 앱처럼 쓰기 (홈 화면에 추가), 휴대폰 알림, 교통 알림 설정 (내 알림 관리 → 알림 설정, 지하철 운행 알림), 동네, 화면 테마, 도움말·계정.
// Design: docs/design/me-tab.html (A–D). 문의·건의 goes to the 타유 운영 board (app/town/board).
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, BookOpen, Bus, ChevronDown, CircleHelp, CreditCard, FileText, Globe, Headphones, Heart, Info, ListChecks, LogOut, MapPin, Settings, Smartphone, Star, TrainFront, Trash2 } from 'lucide-react';
import { ONBOARDED_KEY } from '@/components/Onboarding.tsx';
import { loadMe, type Me } from '@/lib/alerts-client.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { countsText } from '@/lib/alerts-summary.ts';
import { firebaseSignOut } from '@/lib/firebase-client.ts';
import { isIos } from '@/lib/ios.ts';
import { installable, isAndroidUa } from '@/lib/install.ts';
import { IosGeoSteps } from '@/components/IosGeoTip.tsx';
import PlanCard from '@/components/PlanCard.tsx';
import { plansOn } from '@/lib/plan.ts';
import { isNativeApp, nativeSignOut } from '@/lib/native.ts';
import { useAlertSummary } from '@/components/alerts/useAlertSummary.ts';
import ProfileCard from '@/components/me/ProfileCard.tsx';
import PushCard from '@/components/me/PushCard.tsx';
import ScoutCard from '@/components/me/ScoutCard.tsx';
import SettingRow from '@/components/me/SettingRow.tsx';
import TownCard from '@/components/me/TownCard.tsx';
import ThemePicker from '@/components/me/ThemePicker.tsx';
import LangRow from '@/components/me/LangSheet.tsx';
import LoadError from '@/components/LoadError.tsx';
import { useAccessible } from '@/components/useAccessible.ts';
import { useCommunityMe } from '@/lib/community-client.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { LANG_NAMES } from '@/lib/i18n/index.ts';
import type { Tr } from '@/lib/i18n/index.ts';

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section><h2 className="me-sec">{title}</h2>{children}</section>;

/** "11월 24일까지 쉬는 중" while 휴가 모드 is on. */
function vacationText(t: Tr, until: string | null | undefined): string | undefined {
  if (!until || until < kstNow(new Date()).date) return undefined;
  return t('me.vacation', { m: Number(until.slice(5, 7)), d: Number(until.slice(8)) });
}

export default function MePage() {
  const t = useT();
  const lang = useLang();
  const [langOpen, setLangOpen] = useState(false);
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [msg, setMsg] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [ios, setIos] = useState(false);
  const [canInstall, setCanInstall] = useState(false); // not installed yet
  const [pc, setPc] = useState(false);
  const [geoOpen, setGeoOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [accessible, setAccessible] = useAccessible();
  const { me: cme } = useCommunityMe();
  const reload = () => { setFailed(false); loadMe().then(setMe, () => setFailed(true)); };
  useEffect(() => { setWelcome(new URLSearchParams(location.search).has('welcome')); setIos(isIos()); setCanInstall(installable(isNativeApp())); setPc(!isIos() && !isAndroidUa(navigator.userAgent)); reload(); }, []);
  const sum = useAlertSummary(!!me);

  async function logout() {
    await Promise.all([fetch('/api/auth/logout', { method: 'POST' }), isNativeApp() ? nativeSignOut() : firebaseSignOut()]);
    setMe(null);
  }

  async function deleteAccount() {
    const paid = me?.plan === 'paid' ? `\n\n${t('me.delete.paid')}` : '';
    if (!confirm(`${t('me.delete.confirm')}${paid}`)) return;
    const r = await fetch('/api/me', { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) return setMsg(t('me.delete.fail'));
    await (isNativeApp() ? nativeSignOut() : firebaseSignOut());
    setMe(null);
    setMsg(t('me.delete.done'));
  }

  async function toggleNotice() {
    if (!me) return;
    const on = me.subwayNotice === false;
    setMe({ ...me, subwayNotice: on });
    const r = await fetch('/api/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subwayNotice: on }) }).catch(() => null);
    if (!r?.ok) { setMe(m => (m ? { ...m, subwayNotice: !on } : m)); setMsg(t('me.notice.fail')); }
  }

  function replayOnboarding() {
    try { localStorage.removeItem(ONBOARDED_KEY); } catch { /* nothing stored */ }
    location.href = '/';
  }

  return (
    <div className="page me">
      <header className="me-clean-head">
        <h1>{t('tab.me')}</h1>
        <a className="hh-ico-btn" href="#me-settings" aria-label={t('me.v2.settings')}><Settings size={20} aria-hidden /></a>
      </header>
      <div className="me-over-clean">
        {failed ? <LoadError what={t('me.err.me')} onRetry={reload} /> : me === undefined ? <div className="skeleton me-card-skel" /> : me ? <ProfileCard name={me.nickname} email={me.email} /> : (
          <section className="me-card me-login">
            <b>{t('me.login.title')}</b>
            <p>{t('me.login.desc')}</p>
            <a className="btn block google" href="/login?go=1">{t('common.google')}</a>
          </section>
        )}
      </div>
      <ScoutCard loggedIn={!!me} isAdmin={!!cme?.admin} />
      <section className={`me-acc-banner${accessible ? ' on' : ''}`} aria-labelledby="acc-label">
        <div className="me-acc-tx">
          <div className="me-acc-top">
            <Star size={16} fill="currentColor" className="me-acc-star" aria-hidden />
            <b id="acc-label">{t('me.accessible.title')}</b>
          </div>
          <p>{t('me.accessible.sub')}</p>
          <button type="button" className="switch" role="switch" aria-checked={accessible} aria-labelledby="acc-label" onClick={() => setAccessible(!accessible)} />
        </div>
        <img className="me-acc-art" src="/art/barrier-free.jpg" alt="" aria-hidden="true" />
      </section>
      <Section title="교통 · 여행 부가 도구">
        <div className="me-card me-list">
          <SettingRow icon={Bus} title="실시간 버스 정류장" href="/buses" />
          <SettingRow icon={TrainFront} tone="subway" title="지하철 · 에스컬레이터 출구" href="/subway" />
          <SettingRow icon={Bell} title="버스 · 지하철 도착 알림" href="/alerts" />
          <SettingRow icon={CreditCard} title="교통카드 10초 추천 (기후동행·티머니)" href="/card" />
        </div>
      </Section>
      <div className="me-card me-list me-main">
        <SettingRow icon={Globe} title={t('me.v2.lang')} onClick={() => setLangOpen(o => !o)}
          right={<span className="me-right">{lang === 'zh' ? '中文' : LANG_NAMES[lang]} <ChevronDown size={16} aria-hidden /></span>} />
        {langOpen && <div className="me-lang-in"><LangRow bare /></div>}
        <SettingRow icon={Headphones} title={t('me.v2.help')} href="/town/board" />
        <SettingRow icon={Info} title={t('me.v2.info')} right={<span className="me-right">{process.env.NEXT_PUBLIC_BUILD ?? ''}</span>} />
      </div>
      <div className="me-foot-card"><span>{rich(t('me.v2.foot'))}</span><Heart size={20} fill="currentColor" aria-hidden /></div>
      <div id="me-settings" />
      {welcome && me && <div className="banner">{rich(t('me.welcome'))}</div>}
      {msg && <p className="muted me-msg" role="status">{msg}</p>}
      {canInstall && (
        <Section title={t('me.sec.install')}>
          <div className="me-card me-list">
            <SettingRow icon={Smartphone} title={t('me.install')} sub={t(pc ? 'me.installSubPc' : ios ? 'me.installSubIos' : 'me.installSub')} onClick={() => dispatchEvent(new Event('tayou:install'))} />
          </div>
        </Section>
      )}
      {me && (
        <>
          <PushCard onMessage={setMsg} />
          {plansOn() && <PlanCard me={me} onChange={() => loadMe().then(setMe, () => setMsg(t('me.plan.loadFail')))} />}
          <Section title={t('me.sec.transit')}>
            <div className="me-card me-list">
              <SettingRow icon={ListChecks} title={t('me.alerts.title')} pill={vacationText(t, me.pausedUntil)} pillWarn href="/alerts"
                sub={sum ? countsText(sum.counts, t) ?? t('me.alerts.none') : sum === false ? t('me.alerts.fail') : t('me.alerts.loading')} />
              <SettingRow icon={TrainFront} tone="subway" title={<span id="notice-label">{t('me.notice.title')}</span>}
                sub={t('me.notice.sub')}
                right={<button className="switch" role="switch" aria-checked={me.subwayNotice !== false} aria-labelledby="notice-label" onClick={toggleNotice} />} />
            </div>
          </Section>
          <Section title={t('me.sec.town')}><TownCard /></Section>
        </>
      )}
      <Section title={t('me.sec.theme')}><ThemePicker /></Section>
      <Section title={me ? t('me.sec.helpAccount') : t('me.sec.help')}>
        <div className="me-card me-list">
          <SettingRow icon={CircleHelp} tone="plain" title={t('me.replay')} onClick={replayOnboarding} />
          {ios && <SettingRow icon={MapPin} tone="plain" title={t('iosGeo.title')} onClick={() => setGeoOpen(o => !o)} />}
          {ios && geoOpen && (
            <div className="me-geo">
              <p className="muted">{t('iosGeo.why')}</p>
              <IosGeoSteps />
            </div>
          )}
          <SettingRow icon={BookOpen} tone="plain" title={t('me.rules')} href="/community-rules" />
          <SettingRow icon={FileText} tone="plain" title={t('me.privacy')} href="/privacy" />
          <SettingRow icon={FileText} tone="plain" title={t('me.terms')} href="/terms" />
          <SettingRow icon={FileText} tone="plain" title={t('me.refund')} href="/refund" />
          {me && <SettingRow icon={LogOut} tone="plain" title={t('me.logout')} onClick={logout} />}
          {me && <SettingRow icon={Trash2} tone="danger" title={t('me.delete')} onClick={deleteAccount} />}
        </div>
      </Section>
    </div>
  );
}
