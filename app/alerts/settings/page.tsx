'use client';
// 알림 설정: what used to be the 알림 tab — 출퇴근 루틴, 휴대폰 알림, 휴가 모드, bus and subway alerts. The tab itself is now 받은 알림
// (app/alerts/page.tsx). Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import PushButton from '@/components/PushButton.tsx';
import AlertRow from '@/components/alerts/AlertRow.tsx';
import VacationCard from '@/components/alerts/VacationCard.tsx';
import { loadAlerts, loadMe, loadSubwayAlerts, scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayTitle, subwayWhenText,
  type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { buzz } from '@/lib/haptics.ts';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import RoutineHero from '@/components/RoutineHero.tsx';
import RoutineSets from '@/components/RoutineSets.tsx';
import RoutineBuilder from '@/components/RoutineBuilder.tsx';
import type { SetLeg } from '@/lib/routine-set.ts';

const UNDO_MS = 5000;

export default function AlertSettingsPage() {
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

  const head = (
    <div className="as-head">
      <Link href="/alerts" className="as-back" aria-label="받은 알림으로"><ChevronLeft size={22} aria-hidden /></Link>
      <h1>알림 설정</h1>
    </div>
  );
  if (me === undefined) return <div className="page">{head}<p className="muted">불러오는 중…</p></div>;

  if (!me) return (
    <div className="page">
      {head}
      <div className="card">
        <p style={{ marginTop: 0, lineHeight: 1.6 }}>버스가 가까워지면 <b>휴대폰 알림</b>으로 알려드려요. 먼저 로그인해 주세요.</p>
        <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
      </div>
    </div>
  );

  const list = alerts.filter(a => !a.routine), subList = subAlerts.filter(a => !a.routine); // routine alerts show in their set's card
  return (
    <div className="page">
      {head}
      {/* 출퇴근 루틴. Design: docs/design/alerts-routine.html (A + D) */}
      {/* lapsed: trim_to_free turned the legs' alerts off */}
      <RoutineHero legs={sets.max ? sets.legs : []} paid={sets.max > 0} />
      <div className="sub-over">
        <RoutineSets legs={sets.legs} max={sets.max} onMake={() => setMaking(true)} onChange={() => { loadSets(); load(); }} onError={setMsg} />
      </div>
      <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}><PushButton quiet /></div>
      <VacationCard until={me.pausedUntil} onChange={pause} />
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
        <AlertRow key={a.id} title={a.route_name} status={statusOf(a, me.pausedUntil)} when={`${a.station_name} · ${whenText(a)}`} schedule={scheduleText(a)}
          active={a.active} switchLabel={`${a.route_name}번 알림 켜기`} onToggle={a.once_on ? undefined : () => toggle(a)} onDelete={() => remove(a)} />
      ))}
      <div className="section-title"><span>🚇 지하철 알림</span>{subList.length > 0 && <Link href="/subway">＋ 추가</Link>}</div>
      {subList.length === 0 && (
        <div className="card empty">
          <p>역을 골라 도착·막차·첫차 알림을 만들어 보세요.</p>
          <Link className="btn" href="/subway">지하철 역 고르기</Link>
        </div>
      )}
      {subList.map(a => (
        <AlertRow key={`s${a.id}`} title={subwayTitle(a)} status={subwayStatusOf(a, me.pausedUntil)} when={subwayWhenText(a)} schedule={subwayScheduleText(a)}
          active={a.active} switchLabel={`${a.name} 지하철 알림 켜기`} onToggle={() => toggleSubway(a)} onDelete={() => removeSubway(a)} />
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
