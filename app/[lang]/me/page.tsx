'use client';
// 내 정보: profile, 휴대폰 알림, 교통 알림 설정 (내 알림 관리 → 알림 설정, 지하철 운행 알림), 동네, 화면 테마, 도움말·계정.
// Design: docs/design/me-tab.html (A–D). 문의·건의 goes to the 타유 운영 board (app/town/board).
import { useEffect, useState, type ReactNode } from 'react';
import { BookOpen, CircleHelp, FileText, ListChecks, LogOut, MapPin, MessageSquare, TrainFront, Trash2 } from 'lucide-react';
import { ONBOARDED_KEY } from '@/components/Onboarding.tsx';
import { loadMe, type Me } from '@/lib/alerts-client.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { countsText } from '@/lib/alerts-summary.ts';
import { firebaseSignOut } from '@/lib/firebase-client.ts';
import { isIos } from '@/lib/ios.ts';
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
import LoadError from '@/components/LoadError.tsx';

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section><h2 className="me-sec">{title}</h2>{children}</section>;

/** "11월 24일까지 쉬는 중" while 휴가 모드 is on. */
function vacationText(until: string | null | undefined): string | undefined {
  if (!until || until < kstNow(new Date()).date) return undefined;
  return `${Number(until.slice(5, 7))}월 ${Number(until.slice(8))}일까지 쉬는 중`;
}

export default function MePage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [msg, setMsg] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [ios, setIos] = useState(false);
  const [geoOpen, setGeoOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const reload = () => { setFailed(false); loadMe().then(setMe, () => setFailed(true)); };
  useEffect(() => { setWelcome(new URLSearchParams(location.search).has('welcome')); setIos(isIos()); reload(); }, []);
  const sum = useAlertSummary(!!me);

  async function logout() {
    await Promise.all([fetch('/api/auth/logout', { method: 'POST' }), isNativeApp() ? nativeSignOut() : firebaseSignOut()]);
    setMe(null);
  }

  async function deleteAccount() {
    const paid = me?.plan === 'paid' ? '\n\n구독은 계정을 지워도 자동으로 해지되지 않아요. Play 스토어에서 먼저 해지해 주세요.' : '';
    if (!confirm(`계정을 삭제할까요? 알림, 즐겨찾기, 알림 받는 기기 정보가 모두 지워지고 되돌릴 수 없어요.${paid}`)) return;
    const r = await fetch('/api/me', { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) return setMsg('삭제하지 못했어요. 잠시 후 다시 시도해 주세요.');
    await (isNativeApp() ? nativeSignOut() : firebaseSignOut());
    setMe(null);
    setMsg('계정을 삭제했어요.');
  }

  async function toggleNotice() {
    if (!me) return;
    const on = me.subwayNotice === false;
    setMe({ ...me, subwayNotice: on });
    const r = await fetch('/api/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subwayNotice: on }) }).catch(() => null);
    if (!r?.ok) { setMe(m => (m ? { ...m, subwayNotice: !on } : m)); setMsg('바꾸지 못했어요. 잠시 후 다시 시도해 주세요.'); }
  }

  function replayOnboarding() {
    try { localStorage.removeItem(ONBOARDED_KEY); } catch { /* nothing stored */ }
    location.href = '/';
  }

  return (
    <div className="page me">
      <SkyHeader className="me-hero">
        <div className="me-brand"><MapPin size={18} aria-hidden /> Tayou</div>
        <h1>내 정보</h1>
      </SkyHeader>
      <div className="me-over">
        {failed ? <LoadError what="내 정보를" onRetry={reload} /> : me === undefined ? <div className="skeleton me-card-skel" /> : me ?<ProfileCard name={me.nickname} email={me.email} /> : (
          <section className="me-card me-login">
            <b>로그인하고 알림 받기</b>
            <p>버스·지하철이 다가오면 휴대폰 알림으로 알려 드려요. 알림과 즐겨찾기는 어느 기기에서나 그대로예요.</p>
            <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
          </section>
        )}
      </div>
      {welcome && me && <div className="banner">로그인했어요! 아래에서 <b>휴대폰 알림</b>을 켜 주세요.</div>}
      {msg && <p className="muted me-msg" role="status">{msg}</p>}
      {me && (
        <>
          <PushCard onMessage={setMsg} />
          {plansOn() && <PlanCard me={me} onChange={() => loadMe().then(setMe, () => setMsg('구독 상태를 불러오지 못했어요. 다시 열어 주세요.'))} />}
          <Section title="교통 알림 설정">
            <div className="me-card me-list">
              <SettingRow icon={ListChecks} title="내 알림 관리" pill={vacationText(me.pausedUntil)} pillWarn href="/alerts"
                sub={sum ? countsText(sum.counts) ?? '아직 만든 알림이 없어요' : sum === false ? '불러오지 못했어요' : '불러오는 중…'} />
              <SettingRow icon={TrainFront} tone="subway" title={<span id="notice-label">지하철 운행 알림</span>}
                sub="즐겨찾기·알림한 노선에 지연이나 무정차가 생기면 알려 드려요 (1~8호선)"
                right={<button className="switch" role="switch" aria-checked={me.subwayNotice !== false} aria-labelledby="notice-label" onClick={toggleNotice} />} />
            </div>
          </Section>
          <Section title="동네 (길 위 이야기)"><TownCard /></Section>
        </>
      )}
      <Section title="화면 테마"><ThemePicker /></Section>
      <LangRow />
      <Section title={me ? '도움말 · 계정' : '도움말'}>
        <div className="me-card me-list">
          <SettingRow icon={CircleHelp} tone="plain" title="사용법 다시 보기" onClick={replayOnboarding} />
          <SettingRow icon={MessageSquare} tone="plain" title="문의·건의하기" pill="타유 운영 게시판" href="/town/board" />
          {ios && <SettingRow icon={MapPin} tone="plain" title="위치를 매번 다시 묻는다면" onClick={() => setGeoOpen(o => !o)} />}
          {ios && geoOpen && (
            <div className="me-geo">
              <p className="muted">아이폰은 앱을 닫으면 위치 허용을 잊을 때가 있어요. 아래 두 가지를 바꾸면 덜 물어봐요.</p>
              <IosGeoSteps />
            </div>
          )}
          <SettingRow icon={BookOpen} tone="plain" title="동네 이용규칙" href="/community-rules" />
          <SettingRow icon={FileText} tone="plain" title="개인정보처리방침" href="/privacy" />
          {me && <SettingRow icon={LogOut} tone="plain" title="로그아웃" onClick={logout} />}
          {me && <SettingRow icon={Trash2} tone="danger" title="계정 삭제" onClick={deleteAccount} />}
        </div>
      </Section>
      <p className="me-ver">tayou 버전 {process.env.NEXT_PUBLIC_BUILD}</p>
    </div>
  );
}
