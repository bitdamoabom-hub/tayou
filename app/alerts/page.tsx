'use client';
import { useEffect, useState } from 'react';
import { DAYS } from '@/components/AlertForm.tsx';
import PushButton from '@/components/PushButton.tsx';

type AlertItem = {
  id: number; station_name: string; route_name: string; threshold: number; days: number;
  start_time: string; end_time: string; active: boolean; last_notified_on: string | null;
};
type Me = { nickname: string | null; kakaoStatus: 'ok' | 'reauth' } | null;

const dayText = (bits: number) =>
  bits === 31 ? '평일' : bits === 96 ? '주말' : bits === 127 ? '매일' : DAYS.filter((_, i) => bits & (1 << i)).join('·');

// KST date, same format as alerts.last_notified_on (YYYY-MM-DD)
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

export default function AlertsPage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);

  async function load() {
    const d = await fetch('/api/me').then(r => r.json()).catch(() => ({ user: null }));
    setMe(d.user);
    if (d.user) setAlerts((await fetch('/api/alerts').then(r => r.json()).catch(() => ({ alerts: [] }))).alerts ?? []);
  }
  useEffect(() => { setWelcome(new URLSearchParams(location.search).has('welcome')); load(); }, []);

  async function toggle(a: AlertItem) {
    setAlerts(list => list.map(x => (x.id === a.id ? { ...x, active: !a.active } : x)));
    const r = await fetch(`/api/alerts/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !a.active }) }).catch(() => null);
    if (!r?.ok) { setMsg('변경하지 못했어요.'); load(); }
  }

  async function remove(a: AlertItem) {
    if (!confirm(`${a.route_name}번 알림을 삭제할까요?`)) return;
    const r = await fetch(`/api/alerts/${a.id}`, { method: 'DELETE' }).catch(() => null);
    if (r?.ok) setAlerts(list => list.filter(x => x.id !== a.id)); else setMsg('삭제하지 못했어요.');
  }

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
    setMe(null); setAlerts([]);
  }

  if (me === undefined) return <div className="page"><p className="muted">불러오는 중…</p></div>;

  if (!me) return (
    <div className="page">
      <h1>내 알림</h1>
      <div className="card">
        <p>버스가 가까워지면 <b>카카오톡 나와의 채팅</b>으로 알려드려요. 먼저 로그인해 주세요.</p>
        <a className="btn block kakao" href="/api/auth/kakao" style={{ textAlign: 'center' }}>카카오로 시작하기</a>
      </div>
    </div>
  );

  return (
    <div className="page">
      <h1>내 알림</h1>
      {me.kakaoStatus === 'reauth' && (
        <div className="banner">카카오 연결이 끊겼어요. 알림을 받으려면 <a href="/api/auth/kakao"><b>다시 로그인</b></a>해 주세요.</div>
      )}
      {welcome && (
        <div className="banner">
          카카오톡 나와의 채팅은 휴대폰 알림이 안 떠요. 아래 <b>휴대폰 알림 켜기</b>를 누르고 테스트해 보세요.
        </div>
      )}
      {msg && <p className="muted">{msg}</p>}

      {alerts.length === 0 && (
        <div className="card"><p className="muted">아직 알림이 없어요. 지도에서 정류장을 눌러 버스 알림을 만들어 보세요.</p></div>
      )}
      {alerts.map(a => (
        <div className="card" key={a.id}>
          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="grow">
              <div><span className="route">{a.route_name}</span> <span className="muted">{a.threshold}정거장 전</span></div>
              <div className="muted">{a.station_name}</div>
              <div className="muted">{dayText(a.days)} {a.start_time}~{a.end_time}</div>
              {a.last_notified_on === kstToday() && <div className="sent">✓ 오늘 알림 보냄</div>}
            </div>
            <button className="switch" role="switch" aria-checked={a.active} aria-label="알림 켜기" onClick={() => toggle(a)} />
          </div>
          <div style={{ textAlign: 'right', marginTop: 8 }}>
            <button className="btn danger" onClick={() => remove(a)}>삭제</button>
          </div>
        </div>
      ))}

      <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>
        <PushButton onMessage={setMsg} />
        <button className="btn ghost block" onClick={testMessage}>테스트 알림 보내기</button>
        <button className="btn ghost block" onClick={logout}>로그아웃{me.nickname ? ` (${me.nickname})` : ''}</button>
      </div>
    </div>
  );
}
