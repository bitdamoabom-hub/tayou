'use client';
// My alerts on the 알림 tab: bus and subway alerts, 출퇴근 sets and 휴가 모드, with on/off, 삭제 and 오늘만 쉬기 (undo for 5 s; leaving the page
// sends it) and the plan's limit message.
import { useEffect, useRef, useState } from 'react';
import { loadAlerts, loadMe, loadSubwayAlerts, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { dayOf, kstNow } from '@/lib/alert-logic.ts';
import { buzz } from '@/lib/haptics.ts';
import { forgetMyRoutines } from '@/lib/routine.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { needPass } from '@/lib/pass.ts';
import { serviceDay } from '@/lib/subway-tt.ts';

const UNDO_MS = 5000;
const REST: RequestInit = { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ restToday: true }) };

export type MyAlerts = ReturnType<typeof useMyAlerts>;

export function useMyAlerts() {
  const t = useT();
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[] | null>(null);
  const [subAlerts, setSubAlerts] = useState<SubwayAlertItem[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  // 삭제 and 오늘만 쉬기 wait UNDO_MS so they can be undone; leaving the page sends them right away.
  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  const pending = useRef<{ url: string; init: RequestInit; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [sets, setSets] = useState<{ legs: SetLeg[]; max: number }>({ legs: [], max: 0 });
  const [passNext, setPassNext] = useState<(() => void) | null>(null); // turning one back on waits for today's pass card
  const [setToDelete, setSetToDelete] = useState<number | null>(null); // the 출퇴근 set its confirm sheet asks about (the page shows it)
  const [failed, setFailed] = useState(false); // the page shows 다시 시도 instead of "logged out" or empty lists
  const fetchSets = () => fetch('/api/routines/sets').then(r => { if (!r.ok) throw new Error(`sets ${r.status}`); return r.json(); })
    .then(d => setSets({ legs: d.legs ?? [], max: d.max ?? 0 }));

  async function load() {
    setFailed(false);
    try {
      const u = await loadMe();
      setMe(u);
      if (u) { const [b, s] = await Promise.all([loadAlerts(), loadSubwayAlerts(), fetchSets()]); setAlerts(b); setSubAlerts(s); }
    } catch { setFailed(true); }
  }
  useEffect(() => { load(); }, []);
  /** Reads the alerts again; what's shown stays if that fails, or while a change can still be undone. */
  async function refresh() {
    if (pending.current) return;
    const r = await Promise.all([loadAlerts(), loadSubwayAlerts(), fetchSets()]).catch(() => null);
    if (r && !pending.current) { setAlerts(r[0]); setSubAlerts(r[1]); }
  }

  // Turning on without today's pass: the page shows the pass card, then runs this.
  async function gate(on: boolean, run: () => void) {
    if (on && await needPass()) setPassNext(() => run); else run();
  }
  const toggle = (a: AlertItem) => gate(!a.active, () => toggleNow(a));
  const toggleSubway = (a: SubwayAlertItem) => gate(!a.active, () => toggleSubwayNow(a));

  async function toggleNow(a: AlertItem) {
    setAlerts(list => (list ?? []).map(x => (x.id === a.id ? { ...x, active: !a.active } : x)));
    const r = await fetch(`/api/alerts/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !a.active }) }).catch(() => null);
    if (!r?.ok) { await toggleFailed(r); load(); }
  }

  async function toggleSubwayNow(a: SubwayAlertItem) {
    setSubAlerts(list => (list ?? []).map(x => (x.id === a.id ? { ...x, active: !a.active } : x)));
    const r = await fetch(`/api/subway/alerts/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !a.active }) }).catch(() => null);
    if (!r?.ok) { await toggleFailed(r); load(); }
  }

  // Turning an alert back on can hit the plan's limit: show the server's reason and the subscription link.
  async function toggleFailed(r: Response | null) {
    const d = await r?.json().catch(() => null);
    setMsg(d?.error ?? t('alerts.err.update'));
    setUpgrade(d?.upgrade === true);
  }

  async function pause(until: string | null) {
    const r = await fetch('/api/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pausedUntil: until }) }).catch(() => null);
    if (r?.ok) setMe(m => (m ? { ...m, pausedUntil: until } : m)); else setMsg(t('alerts.err.update'));
  }

  function commit() {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    setUndo(null);
    fetch(p.url, { ...p.init, keepalive: true })
      .then(r => { if (!r.ok) throw new Error(); })
      .catch(() => { setMsg(t(p.init.method === 'DELETE' ? 'alerts.err.delete' : 'alerts.err.update')); load(); });
  }

  /** The screen has changed already; the request goes out after UNDO_MS (or on the next one / leaving the page). */
  function later(url: string, init: RequestInit, label: string, restore: () => void) {
    commit(); // an earlier one goes through now
    pending.current = { url, init, timer: setTimeout(commit, UNDO_MS) };
    setUndo({ label, restore });
    buzz();
  }
  function removeLater<T extends { id: string }>(a: T, list: T[], set: (f: (l: T[]) => T[]) => void, url: string, label: string) {
    const at = list.findIndex(x => x.id === a.id);
    set(l => l.filter(x => x.id !== a.id));
    later(url, { method: 'DELETE' }, label, () => set(l => [...l.slice(0, at), a, ...l.slice(at)]));
  }
  const remove = (a: AlertItem) => removeLater(a, alerts ?? [], f => setAlerts(l => f(l ?? [])), `/api/alerts/${a.id}`, t('alerts.deletedBus', { name: a.route_name }));
  const removeSubway = (a: SubwayAlertItem) => removeLater(a, subAlerts ?? [], f => setSubAlerts(l => f(l ?? [])), `/api/subway/alerts/${a.id}`, t('alerts.deletedSubway', { name: a.name }));

  /** 오늘만 쉬기: the server marks it as sent on its day (a last train's day runs until 04:00), as the push's button does. */
  function rest(a: AlertItem) {
    const put = (d: string | null) => setAlerts(l => (l ?? []).map(x => (x.id === a.id ? { ...x, last_notified_on: d } : x)));
    put(dayOf(a.kind, kstNow(new Date())).date);
    later(`/api/alerts/${a.id}`, REST, t('alerts.board.rested'), () => put(a.last_notified_on));
  }
  function restSubway(a: SubwayAlertItem) {
    const put = (d: string | null) => setSubAlerts(l => (l ?? []).map(x => (x.id === a.id ? { ...x, last_notified_on: d } : x)));
    put(serviceDay(new Date()).date);
    later(`/api/subway/alerts/${a.id}`, REST, t('alerts.board.rested'), () => put(a.last_notified_on));
  }

  /** A 출퇴근 set: 오늘만 쉬기 (on again too) and 삭제 cover both its legs. */
  async function callSet(no: number, init: RequestInit, fail: string) {
    commit(); // else refresh() waits for the undo
    const r = await fetch(`/api/routines/sets/${no}`, init).catch(() => null);
    forgetMyRoutines(); // 탔어요 reads them fresh
    if (!r?.ok) setMsg(fail);
    buzz(); refresh();
  }
  const restSet = (no: number, on: boolean) => callSet(no, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pause: on }) }, t('alerts.err.change'));
  const removeSet = (no: number) => { setSetToDelete(null); return callSet(no, { method: 'DELETE' }, t('alerts.err.delete')); };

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

  return { me, failed, alerts, subAlerts, sets, msg, setMsg, upgrade, undo, load, refresh, toggle, toggleSubway, remove, removeSubway, rest, restSubway, restSet, setToDelete, setSetToDelete, removeSet, restore, pause, passNext, setPassNext };
}
