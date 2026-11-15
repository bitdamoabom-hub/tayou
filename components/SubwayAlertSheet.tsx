'use client';
// 지하철 알림 만들기: 막차 (kind 'last'). Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4-1.
import { useState } from 'react';
import { LAST_MIN } from '@/lib/alert-logic.ts';
import { DAYS } from '@/lib/alerts-client.ts';
import { stationTitle, type SubwayDirection, type SubwayLine } from '@/lib/subway.ts';
import type { LastTrain } from '@/lib/subway-last.ts';
import { clockText } from '@/lib/subway-tt.ts';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';

const WEEK = { 1: '평일', 2: '토요일', 3: '휴일' } as const;

type Props = {
  name: string; line: SubwayLine; dir: SubwayDirection; last: LastTrain; week: 1 | 2 | 3;
  onClose: () => void; onSaved: () => void;
};

export default function SubwayAlertSheet({ name, line, dir, last, week, onClose, onSaved }: Props) {
  const [days, setDays] = useState(127);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setError(null);
    const r = await fetch('/api/subway/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, lineId: line.id, updn: dir.updn, heading: dir.heading, kind: 'last', days }),
    }).catch(() => null);
    setBusy(false);
    if (r?.ok) return onSaved();
    setError((await r?.json().catch(() => null))?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <Sheet label="막차 알림 만들기" full onClose={onClose}>
      <h2>{line.name} 막차 알림</h2>
      <div className="muted">{stationTitle(name)} · {dir.heading} 방면</div>
      <p>오늘 막차 <b>{clockText(last.time)} {last.dest}행</b> <span className="muted">({WEEK[week]} 시간표)</span></p>
      <p className="muted">막차가 떠나기 약 {LAST_MIN}분 전에 한 번 알려드려요. 요일에 맞는 시간표로 매일 다시 계산해요.</p>

      <div className="field">
        <label>요일</label>
        <div className="seg">
          {DAYS.map((d, i) => (
            <button key={d} aria-pressed={(days & (1 << i)) !== 0} onClick={() => setDays(days ^ (1 << i))}>{d}</button>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={save} disabled={busy || days === 0} style={{ flex: 2 }}>{busy ? '저장 중…' : '알림 만들기'}</button>
      </div>
    </Sheet>
  );
}
