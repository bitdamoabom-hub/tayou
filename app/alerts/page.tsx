'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import StatusPill from '@/components/StatusPill.tsx';
import { dayText, loadAlerts, loadMe, statusOf, type AlertItem, type Me } from '@/lib/alerts-client.ts';

export default function AlertsPage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const u = await loadMe();
    setMe(u);
    if (u) setAlerts(await loadAlerts());
  }
  useEffect(() => { load(); }, []);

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

  if (me === undefined) return <div className="page"><h1>알림</h1><p className="muted">불러오는 중…</p></div>;

  if (!me) return (
    <div className="page">
      <h1>알림</h1>
      <div className="card">
        <p style={{ marginTop: 0, lineHeight: 1.6 }}>버스가 가까워지면 <b>휴대폰 알림</b>과 <b>카카오톡</b>으로 알려드려요. 먼저 로그인해 주세요.</p>
        <a className="btn block kakao" href="/api/auth/kakao">카카오로 시작하기</a>
      </div>
    </div>
  );

  return (
    <div className="page">
      <h1>알림</h1>
      {me.kakaoStatus === 'reauth' && (
        <div className="banner">카카오 연결이 끊겼어요. 알림을 받으려면 <a href="/api/auth/kakao"><b>다시 로그인</b></a>해 주세요.</div>
      )}
      {msg && <p className="error">{msg}</p>}

      {alerts.length === 0 && (
        <div className="card empty">
          <div className="ico">🔔</div>
          <p>아직 알림이 없어요.<br />정류장에서 버스를 골라 알림을 만들어 보세요.</p>
          <Link className="btn" href="/map">지도에서 정류장 찾기</Link>
        </div>
      )}
      {alerts.map(a => (
        <div className="card" key={a.id}>
          <div className="row" style={{ padding: 0, border: 0, alignItems: 'flex-start' }}>
            <div className="grow">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="route" style={{ minWidth: 0 }}>{a.route_name}</span><StatusPill status={statusOf(a)} />
              </div>
              <div className="muted" style={{ marginTop: 4 }}>{a.station_name} · {a.threshold}정거장 전</div>
              <div className="muted">{dayText(a.days)} {a.start_time}–{a.end_time}</div>
            </div>
            <button className="switch" role="switch" aria-checked={a.active} aria-label={`${a.route_name}번 알림 켜기`} onClick={() => toggle(a)} />
          </div>
          <div style={{ textAlign: 'right', marginTop: 10 }}>
            <button className="btn danger" onClick={() => remove(a)}>삭제</button>
          </div>
        </div>
      ))}
    </div>
  );
}
