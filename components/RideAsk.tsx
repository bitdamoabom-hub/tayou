'use client';
// 화면 안에서 묻기 (no push): one line asking how the bus or train was, after an arrival push or a finished ride.
// One tap sends an anonymous report; ✕ stops asking for the day. Spec: docs/superpowers/specs/2026-11-19-community-plan.md §2
import { useEffect, useState } from 'react';
import { KINDS, reportShort, type Mode } from '@/lib/community.ts';
import { buzz } from '@/lib/haptics.ts';
import { useT } from '@/lib/i18n/client.tsx';

const ASKS: Record<Mode, string[]> = { bus: ['seats', 'crowded', 'full'], subway: ['roomy', 'packed', 'hot', 'cold'] };
const dayKey = (k: string) => `ask-${k}-${new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)}`; // KST day

type Props = { askKey: string; question: string; place: string; placeName: string; mode: Mode; targetId: string | null; targetName: string | null; onDone?: () => void };

export default function RideAsk({ askKey, question, place, placeName, mode, targetId, targetName, onDone }: Props) {
  const t = useT();
  const [state, setState] = useState<'hidden' | 'ask' | 'sent'>('hidden');
  useEffect(() => { try { setState(localStorage.getItem(dayKey(askKey)) ? 'hidden' : 'ask'); } catch { setState('ask'); } }, [askKey]);
  const close = () => { try { localStorage.setItem(dayKey(askKey), '1'); } catch { /* private mode */ } setState('hidden'); onDone?.(); };
  async function send(kind: string) {
    const r = await fetch('/api/community/reports', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ place, placeName, targetId, targetName, kind, car: null, note: null }),
    }).catch(() => null);
    if (r?.ok) { buzz(); setState('sent'); try { localStorage.setItem(dayKey(askKey), '1'); } catch { /* private mode */ } setTimeout(() => { setState('hidden'); onDone?.(); }, 2500); }
    else close(); // logged out or limited: don't keep asking
  }
  if (state === 'hidden') return null;
  if (state === 'sent') return <div className="cm-ask" role="status">{t('bus.ask.thanks')}</div>;
  return (
    <div className="cm-ask" role="group" aria-label={question}>
      <span className="q">{question}</span>
      {ASKS[mode].map(k => <button key={k} className="pill tap-pill" onClick={() => send(k)}>{KINDS[k].emoji} {reportShort(k, t)}</button>)}
      <button className="link-btn x" onClick={close} aria-label={t('bus.ask.notToday')}>✕</button>
    </div>
  );
}

// 내린 뒤 묻기: remember the ride when 탔어요 is saved; once it's over (no ride in progress), ask once within 2 hours.
type LastRide = { place: string; placeName: string; targetId: string; targetName: string; at: number };
const lastKey = (m: Mode) => `last-ride-${m}`;
export function rememberRide(mode: Mode, r: Omit<LastRide, 'at'>) {
  try { localStorage.setItem(lastKey(mode), JSON.stringify({ ...r, at: Date.now() })); } catch { /* private mode */ }
}
export function AfterRideAsk({ mode, riding }: { mode: Mode; riding: boolean }) {
  const t = useT();
  const [last, setLast] = useState<LastRide | null>(null);
  useEffect(() => {
    if (riding) return setLast(null);
    try {
      const r = JSON.parse(localStorage.getItem(lastKey(mode)) ?? 'null') as LastRide | null;
      setLast(r && Date.now() - r.at < 2 * 3600_000 ? r : null);
    } catch { setLast(null); }
  }, [mode, riding]);
  if (!last) return null;
  return <RideAsk askKey={`after-${mode}-${last.at}`} question={t('bus.ask.how', { name: last.targetName })} place={last.place} placeName={last.placeName} mode={mode}
    targetId={last.targetId} targetName={last.targetName} onDone={() => { try { localStorage.removeItem(lastKey(mode)); } catch { /* private mode */ } setLast(null); }} />;
}
