'use client';
// 내 정보: profile, 앱처럼 쓰기 (홈 화면에 추가), 휴대폰 알림, 교통 알림 설정 (내 알림 관리 → 알림 설정, 지하철 운행 알림), 동네, 화면 테마, 도움말·계정.
// Design: docs/design/me-tab.html (A–D). 문의·건의 goes to the 타유 운영 board (app/town/board).
import { useEffect, useState, type ReactNode } from 'react';
import { Accessibility, BookOpen, CircleHelp, FileText, ListChecks, LogOut, MapPin, MessageSquare, Smartphone, TrainFront, Trash2 } from 'lucide-react';
import Wordmark from '@/components/Wordmark.tsx';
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
import SkyHeader from '@/components/SkyHeader.tsx';
import { useAlertSummary } from '@/components/alerts/useAlertSummary.ts';
import ProfileCard from '@/components/me/ProfileCard.tsx';
import PushCard from '@/components/me/PushCard.tsx';
import SettingRow from '@/components/me/SettingRow.tsx';
import TownCard from '@/components/me/TownCard.tsx';
import ThemePicker from '@/components/me/ThemePicker.tsx';
import LangRow from '@/components/me/LangSheet.tsx';
import ConfirmSheet from '@/components/ConfirmSheet.tsx';
import LoadError from '@/components/LoadError.tsx';
import { useAccessible } from '@/components/useAccessible.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';
import type { Tr } from '@/lib/i18n/index.ts';
import { keepRide } from '@/lib/subway-ride-page.ts';

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section><h2 className="me-sec">{title}</h2>{children}</section>;

/** "11월 24일까지 쉬는 중" while 휴가 모드 is on. */
function vacationText(t: Tr, until: string | null | undefined): string | undefined {
  if (!until || until < kstNow(new Date()).date) return undefined;
  return t('me.vacation', { m: Number(until.slice(5, 7)), d: Number(until.slice(8)) });
}

export default function MePage() {
  const t = useT();
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [msg, setMsg] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [ios, setIos] = useState(false);
  const [canInstall, setCanInstall] = useState(false); // not installed yet
  const [pc, setPc] = useState(false);
  const [geoOpen, setGeoOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false); // the 계정 삭제 confirm sheet
  const [accessible, setAccessible] = useAccessible();
  const reload = () => { setFailed(false); loadMe().then(setMe, () => setFailed(true)); };
  useEffect(() => { setWelcome(new URLSearchParams(location.search).has('welcome')); setIos(isIos()); setCanInstall(installable(isNativeApp())); setPc(!isIos() && !isAndroidUa(navigator.userAgent)); reload(); }, []);
  const sum = useAlertSummary(!!me);

  async function logout() {
    await Promise.all([fetch('/api/auth/logout', { method: 'POST' }), isNativeApp() ? nativeSignOut() : firebaseSignOut()]);
    keepRide(null); // the 탑승 띠 goes with the account
    setMe(null);
  }

  async function deleteAccount() {
    const r = await fetch('/api/me', { method: 'DELETE' }).catch(() => null);
    setLeaving(false);
    if (!r?.ok) return setMsg(t('me.delete.fail'));
    await (isNativeApp() ? nativeSignOut() : firebaseSignOut());
    keepRide(null);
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

  return (
    <div className="page me">
      <SkyHeader className="me-hero">
        <Wordmark />
        <h1>{t('tab.me')}</h1>
      </SkyHeader>
      <div className="me-over">
        {failed ? <LoadError what={t('me.err.me')} onRetry={reload} /> : me === undefined ? <div className="skeleton me-card-skel" /> : me ?<ProfileCard name={me.nickname} email={me.email} /> : (
          <section className="me-card me-login">
            <b>{t('me.login.title')}</b>
            <p>{t('me.login.desc')}</p>
            <a className="btn block google" href="/login?go=1">{t('common.google')}</a>
          </section>
        )}
      </div>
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
      <div className="me-card me-list" style={{ marginTop: 10 }}>
        <SettingRow icon={Accessibility} tone="accent" title={<span id="acc-label">{t('me.accessible.title')}</span>}
          sub={t('me.accessible.sub')}
          right={<button className="switch" role="switch" aria-checked={accessible} aria-labelledby="acc-label" onClick={() => setAccessible(!accessible)} />} />
      </div>
      <LangRow />
      <Section title={me ? t('me.sec.helpAccount') : t('me.sec.help')}>
        <div className="me-card me-list">
          <SettingRow icon={CircleHelp} tone="plain" title={t('me.guide')} href="/guide" />
          <SettingRow icon={MessageSquare} tone="plain" title={t('me.ask')} pill={t('me.askPill')} href="/town/board" />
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
          {me && <SettingRow icon={Trash2} tone="danger" title={t('me.delete')} onClick={() => setLeaving(true)} />}
        </div>
      </Section>
      <p className="me-ver">{t('me.version', { v: process.env.NEXT_PUBLIC_BUILD ?? '' })}</p>
      {leaving && <ConfirmSheet title={t('me.delete')} lead={[t('me.delete.confirm'), me?.plan === 'paid' && t('me.delete.paid')].filter(Boolean).join('\n\n')} icon={Trash2} go={t('alerts.del.go')} going={t('alerts.deleting')}
        onGo={deleteAccount} onClose={() => setLeaving(false)} />}
    </div>
  );
}
