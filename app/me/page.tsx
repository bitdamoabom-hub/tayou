'use client';
import { useEffect, useState } from 'react';
import PushButton from '@/components/PushButton.tsx';
import { ONBOARDED_KEY } from '@/components/Onboarding.tsx';
import { loadMe, type Me } from '@/lib/alerts-client.ts';

export default function MePage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [msg, setMsg] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);

  useEffect(() => { setWelcome(new URLSearchParams(location.search).has('welcome')); loadMe().then(setMe); }, []);

  async function testMessage() {
    setMsg('보내는 중…');
    const r = await fetch('/api/me/test-message', { method: 'POST' }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!d) return setMsg('보내지 못했어요. 잠시 후 다시 시도해 주세요.');
    const sent = [d.push && '휴대폰 알림', d.kakao && '카카오톡 나와의 채팅'].filter(Boolean).join(', ');
    setMsg(sent ? `${sent}(으)로 보냈어요. 도착했나요?` : '보내지 못했어요. 휴대폰 알림을 켜거나 다시 로그인해 보세요.');
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setMe(null);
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
            <div><b>{me.nickname ?? '사용자'}</b><span className="muted">카카오 로그인 {me.kakaoStatus === 'ok' ? '연결됨' : '다시 로그인 필요'}</span></div>
          </div>
          {welcome && <div className="banner">로그인했어요! 아래 <b>휴대폰 알림 켜기</b>를 누르고 테스트 알림을 보내 보세요.</div>}
          {msg && <p className="muted">{msg}</p>}
          <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
            <PushButton onMessage={setMsg} />
            <button className="btn ghost block" onClick={testMessage}>테스트 알림 보내기</button>
          </div>
        </>
      ) : (
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>로그인하면 알림을 만들고 휴대폰으로 받을 수 있어요.</p>
          <a className="btn block kakao" href="/api/auth/kakao">카카오로 시작하기</a>
        </div>
      )}

      <div className="menu">
        <button onClick={replayOnboarding}>사용법 다시 보기<span className="chev">›</span></button>
        {me && <button onClick={logout}>로그아웃<span className="chev">›</span></button>}
      </div>
    </div>
  );
}
