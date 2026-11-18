'use client';
// 즐겨찾기 편집 › 출퇴근 루틴: list, add, delete. Plan: docs/superpowers/plans/2026-11-18-commute-routine.md
import { useState } from 'react';
import { DAYS, dayText } from '@/lib/alerts-client.ts';
import { favLabel, useFavorites } from '@/lib/favorites.ts';
import { subwayFavLabel, useSubwayFavorites } from '@/lib/subway-favorites.ts';
import type { Routine } from '@/lib/routine.ts';
import { buzz } from '@/lib/haptics.ts';
import UpgradeLink from './UpgradeLink.tsx';

export async function loadRoutines(): Promise<Routine[]> {
  const r = await fetch('/api/routines').catch(() => null);
  return r?.ok ? (await r.json()).routines : [];
}

/** Where a routine points, as the favorite's label; null when that favorite is gone (the routine then does nothing). */
export function useRoutineTargets() {
  const bus = useFavorites() ?? [];
  const subway = useSubwayFavorites() ?? [];
  return [
    ...bus.map(f => ({ kind: 'bus' as const, target: `${f.region}:${f.id}`, label: `🚌 ${favLabel(f)}` })),
    ...subway.map(s => ({ kind: 'subway' as const, target: s.name, label: `🚇 ${subwayFavLabel(s)}` })),
  ];
}

export default function RoutineSection({ routines, onChange }: { routines: Routine[]; onChange: () => void }) {
  const targets = useRoutineTargets();
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('출근');
  const [ti, setTi] = useState(0);
  const [days, setDays] = useState(31);
  const [startTime, setStart] = useState('07:30');
  const [endTime, setEnd] = useState('09:00');
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);
  const place = (r: Routine) => targets.find(t => t.kind === r.kind && t.target === r.target)?.label ?? '없어진 즐겨찾기';

  async function save() {
    const t = targets[ti];
    if (!t) return;
    if (startTime >= endTime) return setError('시작 시각이 끝 시각보다 빨라야 해요.');
    setBusy(true); setError(null);
    const r = await fetch('/api/routines', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, days, startTime, endTime, kind: t.kind, target: t.target }),
    }).catch(() => null);
    setBusy(false);
    if (r?.ok) { setAdding(false); buzz(); return onChange(); }
    const d = await r?.json().catch(() => null);
    setError(d?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    setUpgrade(d?.upgrade === true);
  }
  async function remove(r: Routine) {
    await fetch(`/api/routines/${r.id}`, { method: 'DELETE' }).catch(() => null);
    buzz(); onChange();
  }
  const preset = (l: string, s: string, e: string) => { setLabel(l); setStart(s); setEnd(e); };

  return (
    <>
      <div className="section-title"><span>출퇴근 루틴</span></div>
      <p className="muted fe-hint">이 시간에 홈을 열면 그 정류장·역이 먼저 나와요(자동일 때).</p>
      {!!routines.length && (
        <ul className="fe-list">
          {routines.map(r => (
            <li key={r.id} className="fe-row">
              <span className="fav-kind" aria-hidden>⏰</span>
              <span className="fav-name"><b>{r.label}</b><span>{dayText(r.days)} {r.startTime}–{r.endTime} · {place(r)}</span></span>
              <button className="fe-del" aria-label={`${r.label} 루틴 삭제`} onClick={() => remove(r)}>삭제</button>
            </li>
          ))}
        </ul>
      )}
      {!targets.length ? <p className="muted">즐겨찾기를 먼저 추가하면 루틴을 만들 수 있어요.</p>
        : !adding ? <button className="btn ghost" onClick={() => { setAdding(true); setError(null); }}>＋ 루틴 추가</button>
        : (
          <div className="rt-form">
            <div className="seg">
              <button aria-pressed={label === '출근'} onClick={() => preset('출근', '07:30', '09:00')}>🌅 출근</button>
              <button aria-pressed={label === '퇴근'} onClick={() => preset('퇴근', '18:00', '19:30')}>🌆 퇴근</button>
            </div>
            <div className="field">
              <label htmlFor="rt-target">어디를 먼저 보여 드릴까요?</label>
              <select id="rt-target" value={ti} onChange={e => setTi(Number(e.target.value))}>
                {targets.map((t, i) => <option key={t.kind + t.target} value={i}>{t.label}</option>)}
              </select>
            </div>
            <div className="seg">
              {DAYS.map((d, i) => <button key={d} aria-pressed={(days & (1 << i)) !== 0} onClick={() => setDays(days ^ (1 << i))}>{d}</button>)}
            </div>
            <div className="times">
              <input type="time" value={startTime} onChange={e => setStart(e.target.value)} aria-label="시작 시각" />
              <span>~</span>
              <input type="time" value={endTime} onChange={e => setEnd(e.target.value)} aria-label="끝 시각" />
            </div>
            {error && <p className="error">{error}</p>}
            {upgrade && <UpgradeLink />}
            <div className="sheet-actions">
              <button className="btn ghost" onClick={() => setAdding(false)} style={{ flex: 1 }}>취소</button>
              <button className="btn" onClick={save} disabled={busy || days === 0} style={{ flex: 2 }}>{busy ? '저장 중…' : '루틴 만들기'}</button>
            </div>
          </div>
        )}
    </>
  );
}
