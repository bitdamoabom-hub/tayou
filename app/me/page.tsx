'use client';
import { useEffect, useState } from 'react';
import PushButton from '@/components/PushButton.tsx';
import { ONBOARDED_KEY } from '@/components/Onboarding.tsx';
import { loadMe, type Me } from '@/lib/alerts-client.ts';
import { firebaseSignOut } from '@/lib/firebase-client.ts';
import { applyTheme, readTheme, type Theme } from '@/lib/theme.ts';
import { isIos } from '@/lib/ios.ts';
import { IosGeoSteps } from '@/components/IosGeoTip.tsx';

const THEMES: [Theme, string][] = [['system', '휴대폰 설정'], ['light', '라이트'], ['dark', '다크']];

export default function MePage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [msg, setMsg] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [theme, setTheme] = useState<Theme>('system');
  const [ios, setIos] = useState(false);

  useEffect(() => { setWelcome(new URLSearchParams(location.search).has('welcome')); setTheme(readTheme()); setIos(isIos()); loadMe().then(setMe); }, []);

  async function logout() {
    await Promise.all([fetch('/api/auth/logout', { method: 'POST' }), firebaseSignOut()]);
    setMe(null);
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
    <div className="page">
      <h1>내 정보</h1>
      {me === undefined ? <p className="muted">불러오는 중…</p> : me ? (
        <>
          <div className="profile">
            <div className="av">{(me.nickname ?? '나').slice(0, 1)}</div>
            <div><b>{me.nickname ?? '사용자'}</b><span className="muted">{me.email ?? 'Google 로그인'}</span></div>
          </div>
          {welcome && <div className="banner">로그인했어요! 아래 <b>휴대폰 알림 켜기</b>를 눌러 주세요.</div>}
          {msg && <p className="muted">{msg}</p>}
          <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
            <PushButton onMessage={setMsg} />
          </div>
          <div className="field">
            <label id="notice-label">지하철 운행 알림</label>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span className="muted">즐겨찾기·알림한 노선에 지연이나 무정차가 생기면 알려 드려요 (1~8호선)</span>
              <button className="switch" role="switch" aria-checked={me.subwayNotice !== false} aria-labelledby="notice-label" onClick={toggleNotice} />
            </div>
          </div>
        </>
      ) : (
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>로그인하면 알림을 만들고 휴대폰으로 받을 수 있어요.</p>
          <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
        </div>
      )}

      <div className="field">
        <label id="theme-label">화면 테마</label>
        <div className="seg" role="group" aria-labelledby="theme-label">
          {THEMES.map(([t, label]) => (
            <button key={t} aria-pressed={theme === t} onClick={() => { applyTheme(t); setTheme(t); }}>{label}</button>
          ))}
        </div>
      </div>

      {ios && (
        <details className="card">
          <summary>📍 위치를 매번 다시 묻는다면</summary>
          <p className="muted">아이폰은 앱을 닫으면 위치 허용을 잊을 때가 있어요. 아래 두 가지를 바꾸면 덜 물어봐요.</p>
          <IosGeoSteps />
        </details>
      )}

      <div className="menu">
        <button onClick={replayOnboarding}>사용법 다시 보기<span className="chev">›</span></button>
        {me && <button onClick={logout}>로그아웃<span className="chev">›</span></button>}
      </div>
    </div>
  );
}
