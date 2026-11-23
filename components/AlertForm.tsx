'use client';
import { useState } from 'react';
import { LAST_MIN, type Arrival } from '@/lib/alert-logic.ts';
import type { Station } from './StationSheet.tsx';
import WhenField, { DEFAULT_WHEN, type When } from './WhenField.tsx';
import { stopsPace } from '@/lib/eta.ts';
import { sameStop, useFavorites } from '@/lib/favorites.ts';
import { DAYS, type AlertItem } from '@/lib/alerts-client.ts';
import PushButton from './PushButton.tsx';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { track } from '@/lib/track.ts';

// New: a stop and the bus picked there. Edit: one of my alerts (only its settings change; the bus and stop stay).
type Props = { onCancel: () => void; onSaved: () => void }
  & ({ station: Station; arrival: Arrival; kind?: 'arrival' | 'last'; edit?: undefined } | { edit: AlertItem; station?: undefined; arrival?: undefined; kind?: undefined });

export default function AlertForm({ station, arrival, kind: newKind = 'arrival', edit, onCancel, onSaved }: Props) {
  const kind = edit ? edit.kind : newKind;
  const last = kind === 'last';
  const [when, setWhen] = useState<When>(edit ? { threshold: edit.threshold, leadMin: edit.lead_min, minSeats: edit.min_seats } : DEFAULT_WHEN);
  const stop = edit ? { region: edit.region, id: edit.station_id } : station!;
  const walkMin = useFavorites()?.find(f => sameStop(f, stop))?.walkMin ?? null;
  const [days, setDays] = useState(edit?.days ?? 127); // 매일, 사용자가 요일을 빼거나 추가
  const [startTime, setStart] = useState(edit?.start_time ?? (last ? '21:00' : '07:30'));
  const [endTime, setEnd] = useState(edit?.end_time ?? (last ? '23:59' : '08:30'));
  const [skipHolidays, setSkipHolidays] = useState(edit?.skip_holidays ?? true);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);
  const settings = { ...when, days, startTime, endTime, skipHolidays };

  async function save() {
    if (startTime >= endTime) return setError('시작 시각이 끝 시각보다 빨라야 해요.');
    setBusy(true); setError(null);
    const r = await (edit
      ? fetch(`/api/alerts/${edit.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) })
      : fetch('/api/alerts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ region: station!.region, stationId: station!.id, stationName: station!.name, routeId: arrival!.routeId, routeName: arrival!.routeName,
          staOrder: arrival!.staOrder, ...settings, kind }),
      })).catch(() => null);
    setBusy(false);
    if (r?.ok && !edit) track('alert_create', { mode: 'bus', kind });
    if (r?.ok) return onSaved();
    const d = await r?.json().catch(() => null);
    setError(d?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    setUpgrade(d?.upgrade === true);
  }

  return (
    <div>
      <h2>{edit ? edit.route_name : arrival!.routeName}번 {last ? '막차 알림' : '알림'}{edit && ' 수정'}</h2>
      <div className="muted">{edit ? edit.station_name : `${station!.name} · ${arrival!.routeDestName} 방면`}</div>

      {last
        ? <p className="muted">막차가 이 정류장에 오기 약 {LAST_MIN}분 전에 한 번 알려드려요.</p>
        : <WhenField value={when} onChange={setWhen} seats={edit ? edit.min_seats !== null : arrival!.remainSeatCnt1 !== null && arrival!.remainSeatCnt1 >= 0}
          pace={edit ? stopsPace(null, null) : stopsPace(arrival!.predictTimeSec1, arrival!.locationNo1)} walkMin={walkMin} />}

      <div className="field">
        <label>요일</label>
        <div className="seg">
          {DAYS.map((d, i) => (
            <button key={d} aria-pressed={(days & (1 << i)) !== 0} onClick={() => setDays(days ^ (1 << i))}>{d}</button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={skipHolidays} onChange={e => setSkipHolidays(e.target.checked)} /> 공휴일엔 쉬기</label>
      </div>

      <div className="field">
        <label>시간대 (이 시간 동안만 확인해요)</label>
        <div className="times">
          <input type="time" value={startTime} onChange={e => setStart(e.target.value)} aria-label="시작 시각" />
          <span>~</span>
          <input type="time" value={endTime} onChange={e => setEnd(e.target.value)} aria-label="끝 시각" />
        </div>
      </div>

      <p className="muted">시간대 안에서 처음 조건에 맞는 버스 하나만, 하루 한 번 휴대폰 알림으로 알려드려요.</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onCancel} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={save} disabled={busy || days === 0} style={{ flex: 2 }}>{busy ? '저장 중…' : edit ? '저장' : '알림 만들기'}</button>
      </div>
    </div>
  );
}
