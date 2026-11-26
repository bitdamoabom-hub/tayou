'use client';
// My alerts on the 알림 tab: bus and subway alerts, 출퇴근 sets and 휴가 모드, with on/off, 삭제 (undo for 5 s; leaving the page sends it)
// and the plan's limit message. Moved from the old 알림 설정 page (app/alerts/page.tsx shows everything on one page now).
import { useEffect, useRef, useState } from 'react';
import { loadAlerts, loadMe, loadSubwayAlerts, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { buzz } from '@/lib/haptics.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { needPass } from '@/lib/pass.ts';

const UNDO_MS = 5000;

export function useMyAlerts() {
  const t = useT();
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[] | null>(null);
  const [subAlerts, setSubAlerts] = useState<SubwayAlertItem[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  // Deleting waits UNDO_MS so it can be undone; leaving the page sends it right away.
  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  const pending = useRef<{ url: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [sets, setSets] = useState<{ legs: SetLeg[]; max: number }>({ legs: [], max: 0 });
  const [passNext, setPassNext] = useState<(() => void) | null>(null); // turning one back on waits for today's pass card
  const [failed, setFailed] = useState(false); // the page shows 다시 시도 instead of "logged out" or empty lists
  const fetchSets = () => fetch('/api/routines/sets').then(r => { if (!r.ok) throw new Error(`sets ${r.status}`); return r.json(); })
    .then(d => setSets({ legs: d.legs ?? [], max: d.max ?? 0 }));
  const loadSets = () => fetchSets().catch(() => {}); // a reload after a change keeps what's shown

  async function load() {
    setFailed(false);
    try {
      const u = await loadMe();
      setMe(u);
      if (u) { const [b, s] = await Promise.all([loadAlerts(), loadSubwayAlerts(), fetchSets()]); setAlerts(b); setSubAlerts(s); }
    } catch { setFailed(true); }
  }
  useEffect(() => { load(); }, []);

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
    fetch(p.url, { method: 'DELETE', keepalive: true })
      .then(r => { if (!r.ok) throw new Error(); })
      .catch(() => { setMsg(t('alerts.err.delete')); load(); });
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
  const remove = (a: AlertItem) => removeLater(a, alerts ?? [], f => setAlerts(l => f(l ?? [])), `/api/alerts/${a.id}`, t('alerts.deletedBus', { name: a.route_name }));
  const removeSubway = (a: SubwayAlertItem) => removeLater(a, subAlerts ?? [], f => setSubAlerts(l => f(l ?? [])), `/api/subway/alerts/${a.id}`, t('alerts.deletedSubway', { name: a.name }));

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


  return { me, failed, alerts, subAlerts, sets, msg, setMsg, upgrade, undo, load, loadSets, toggle, toggleSubway, remove, removeSubway, restore, pause, passNext, setPassNext };
}
