'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import StatusPill from '@/components/StatusPill.tsx';
import PushButton from '@/components/PushButton.tsx';
import { loadAlerts, loadMe, scheduleText, statusOf, whenText, type AlertItem, type Me } from '@/lib/alerts-client.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { buzz } from '@/lib/haptics.ts';

const UNDO_MS = 5000;

export default function AlertsPage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  // Deleting waits UNDO_MS so it can be undone; leaving the page sends it right away.
  const [undo, setUndo] = useState<{ a: AlertItem; at: number } | null>(null);
  const pending = useRef<{ a: AlertItem; timer: ReturnType<typeof setTimeout> } | null>(null);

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

  async function pause(until: string | null) {
    const r = await fetch('/api/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pausedUntil: until }) }).catch(() => null);
    if (r?.ok) setMe(m => (m ? { ...m, pausedUntil: until } : m)); else setMsg('변경하지 못했어요.');
  }

  function commit() {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    setUndo(null);
    fetch(`/api/alerts/${p.a.id}`, { method: 'DELETE', keepalive: true })
      .then(r => { if (!r.ok) throw new Error(); })
      .catch(() => { setMsg('삭제하지 못했어요.'); load(); });
  }

  function remove(a: AlertItem) {
    commit(); // an earlier delete goes through now
    const at = alerts.findIndex(x => x.id === a.id);
    setAlerts(list => list.filter(x => x.id !== a.id));
    pending.current = { a, timer: setTimeout(commit, UNDO_MS) };
    setUndo({ a, at });
    buzz();
  }

  function restore() {
    const p = pending.current;
    if (!p || !undo) return;
    clearTimeout(p.timer);
    pending.current = null;
    setAlerts(list => [...list.slice(0, undo.at), undo.a, ...list.slice(undo.at)]);
    setUndo(null);
  }

  useEffect(() => {
    addEventListener('pagehide', commit);
    return () => { removeEventListener('pagehide', commit); commit(); };
    // commit only reads refs
  }, []);

  if (me === undefined) return <div className="page"><h1>알림</h1><p className="muted">불러오는 중…</p></div>;

  if (!me) return (
    <div className="page">
      <h1>알림</h1>
      <div className="card">
        <p style={{ marginTop: 0, lineHeight: 1.6 }}>버스가 가까워지면 <b>휴대폰 알림</b>으로 알려드려요. 먼저 로그인해 주세요.</p>
        <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
      </div>
    </div>
  );

  return (
    <div className="page">
      <h1>알림</h1>
      <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}><PushButton quiet /></div>
      <Vacation until={me.pausedUntil} onChange={pause} />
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
                <span className="route" style={{ minWidth: 0 }}>{a.route_name}</span><StatusPill status={statusOf(a, me.pausedUntil)} />
              </div>
              <div className="muted" style={{ marginTop: 4 }}>{a.station_name} · {whenText(a)}</div>
              <div className="muted">{scheduleText(a)}</div>
            </div>
            {!a.once_on && <button className="switch" role="switch" aria-checked={a.active} aria-label={`${a.route_name}번 알림 켜기`} onClick={() => toggle(a)} />}
          </div>
          <div style={{ textAlign: 'right', marginTop: 10 }}>
            <button className="btn danger" onClick={() => remove(a)}>삭제</button>
          </div>
        </div>
      ))}
      {undo && (
        <div className="snackbar" role="status">
          <span className="grow">{undo.a.route_name}번 알림을 삭제했어요</span>
          <button onClick={restore}>되돌리기</button>
        </div>
      )}
    </div>
  );
}

/** 휴가 모드: recurring alerts stay quiet through the chosen date (one-off alerts still go out). */
function Vacation({ until, onChange }: { until: string | null; onChange: (d: string | null) => void }) {
  const today = kstNow(new Date()).date;
  const [date, setDate] = useState(today);
  if (until && until >= today) return (
    <div className="banner" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span className="grow">🏖️ <b>{Number(until.slice(5, 7))}월 {Number(until.slice(8))}일</b>까지 알림을 쉬어요.</span>
      <button className="btn ghost" onClick={() => onChange(null)}>다시 켜기</button>
    </div>
  );
  return (
    <details className="card" style={{ marginBottom: 12 }}>
      <summary>🏖️ 휴가 모드</summary>
      <p className="muted">정한 날까지 반복 알림을 모두 쉬어요. 한 번 알림은 그대로 와요.</p>
      <div className="times">
        <input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} aria-label="쉬는 마지막 날" />
        <span>까지</span>
        <button className="btn" onClick={() => onChange(date)} disabled={!date}>쉬기</button>
      </div>
    </details>
  );
}
