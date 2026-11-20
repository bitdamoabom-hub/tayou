'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import StatusPill from '@/components/StatusPill.tsx';
import PushButton from '@/components/PushButton.tsx';
import { loadAlerts, loadMe, loadSubwayAlerts, scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayTitle, subwayWhenText,
  type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { buzz } from '@/lib/haptics.ts';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import RoutineHero from '@/components/RoutineHero.tsx';
import RoutineSets from '@/components/RoutineSets.tsx';
import RoutineBuilder from '@/components/RoutineBuilder.tsx';
import type { SetLeg } from '@/lib/routine-set.ts';

const UNDO_MS = 5000;

export default function AlertsPage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [subAlerts, setSubAlerts] = useState<SubwayAlertItem[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  // Deleting waits UNDO_MS so it can be undone; leaving the page sends it right away.
  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  const pending = useRef<{ url: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [sets, setSets] = useState<{ legs: SetLeg[]; max: number }>({ legs: [], max: 0 });
  const [making, setMaking] = useState(false);
  const loadSets = () => fetch('/api/routines/sets').then(r => r.json()).then(d => setSets({ legs: d.legs ?? [], max: d.max ?? 0 }), () => {});

  async function load() {
    const u = await loadMe();
    setMe(u);
    if (u) { const [b, s] = await Promise.all([loadAlerts(), loadSubwayAlerts(), loadSets()]); setAlerts(b); setSubAlerts(s); }
  }
  useEffect(() => { load(); }, []);

  async function toggle(a: AlertItem) {
    setAlerts(list => list.map(x => (x.id === a.id ? { ...x, active: !a.active } : x)));
    const r = await fetch(`/api/alerts/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !a.active }) }).catch(() => null);
    if (!r?.ok) { await toggleFailed(r); load(); }
  }

  async function toggleSubway(a: SubwayAlertItem) {
    setSubAlerts(list => list.map(x => (x.id === a.id ? { ...x, active: !a.active } : x)));
    const r = await fetch(`/api/subway/alerts/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !a.active }) }).catch(() => null);
    if (!r?.ok) { await toggleFailed(r); load(); }
  }

  // Turning an alert back on can hit the plan's limit: show the server's reason and the subscription link.
  async function toggleFailed(r: Response | null) {
    const d = await r?.json().catch(() => null);
    setMsg(d?.error ?? '변경하지 못했어요.');
    setUpgrade(d?.upgrade === true);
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
    fetch(p.url, { method: 'DELETE', keepalive: true })
      .then(r => { if (!r.ok) throw new Error(); })
      .catch(() => { setMsg('삭제하지 못했어요.'); load(); });
  }

  /** Hides the row now; the DELETE goes out after UNDO_MS (or on the next delete / leaving the page). */
  function removeLater<T extends { id: string }>(a: T, list: T[], set: (f: (l: T[]) => T[]) => void, url: string, label: string) {
    commit(); // an earlier delete goes through now
    const at = list.findIndex(x => x.id === a.id);
    set(l => l.filter(x => x.id !== a.id));
    pending.current = { url, timer: setTimeout(commit, UNDO_MS) };
    setUndo({ label, restore: () => set(l => [...l.slice(0, at), a, ...l.slice(at)]) });
    buzz();
  }
  const remove = (a: AlertItem) => removeLater(a, alerts, setAlerts, `/api/alerts/${a.id}`, `${a.route_name}번 알림을 삭제했어요`);
  const removeSubway = (a: SubwayAlertItem) => removeLater(a, subAlerts, setSubAlerts, `/api/subway/alerts/${a.id}`, `${a.name} 지하철 알림을 삭제했어요`);

  function restore() {
    const p = pending.current;
    if (!p || !undo) return;
    clearTimeout(p.timer);
    pending.current = null;
    undo.restore();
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

  const list = alerts.filter(a => !a.routine), subList = subAlerts.filter(a => !a.routine); // routine alerts show in their set's card
  return (
    <div className="page">
      {/* 출퇴근 루틴. Design: docs/design/alerts-routine.html (A + D) */}
      {/* lapsed: trim_to_free turned the legs' alerts off */}
      <RoutineHero legs={sets.max ? sets.legs : []} paid={sets.max > 0} />
      <div className="sub-over">
        <RoutineSets legs={sets.legs} max={sets.max} onMake={() => setMaking(true)} onChange={() => { loadSets(); load(); }} onError={setMsg} />
      </div>
      <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}><PushButton quiet /></div>
      <Vacation until={me.pausedUntil} onChange={pause} />
      {msg && <p className="error">{msg}</p>}
      {msg && upgrade && <UpgradeLink />}

      {/* empty sections show a big button instead of the header link */}
      <div className="section-title"><span>🚌 버스 알림</span>{list.length > 0 && <Link href="/map?find=1">＋ 추가</Link>}</div>
      {list.length === 0 && (
        <div className="card empty">
          <p>정류장에서 버스를 골라 알림을 만들어 보세요.</p>
          <Link className="btn" href="/map">지도에서 정류장 찾기</Link>
        </div>
      )}
      {list.map(a => (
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
      <div className="section-title"><span>🚇 지하철 알림</span>{subList.length > 0 && <Link href="/subway">＋ 추가</Link>}</div>
      {subList.length === 0 && (
        <div className="card empty">
          <p>역을 골라 도착·막차·첫차 알림을 만들어 보세요.</p>
          <Link className="btn" href="/subway">지하철 역 고르기</Link>
        </div>
      )}
      {subList.map(a => (
        <div className="card" key={`s${a.id}`}>
          <div className="row" style={{ padding: 0, border: 0, alignItems: 'flex-start' }}>
            <div className="grow">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="route ellipsis" style={{ minWidth: 0 }}>{subwayTitle(a)}</span><StatusPill status={subwayStatusOf(a, me.pausedUntil)} />
              </div>
              <div className="muted" style={{ marginTop: 4 }}>{subwayWhenText(a)}</div>
              <div className="muted">{subwayScheduleText(a)}</div>
            </div>
            <button className="switch" role="switch" aria-checked={a.active} aria-label={`${a.name} 지하철 알림 켜기`} onClick={() => toggleSubway(a)} />
          </div>
          <div style={{ textAlign: 'right', marginTop: 10 }}>
            <button className="btn danger" onClick={() => removeSubway(a)}>삭제</button>
          </div>
        </div>
      ))}
      {making && <RoutineBuilder onClose={() => setMaking(false)} onSaved={() => { setMaking(false); loadSets(); load(); }} />}
      {undo && (
        <div className="snackbar" role="status">
          <span className="grow">{undo.label}</span>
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
