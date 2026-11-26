'use client';
// 지하철 알림 만들기: 막차 (kind 'last'), 첫차 (kind 'first') or 도착 (kind 'arrival'). Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4-1, §5-1.
import { useState } from 'react';
import { LAST_MIN } from '@/lib/alert-logic.ts';
import { FIRST_MIN } from '@/lib/subway-alert-logic.ts';
import { DAYS, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { SUBWAY_MAX_STOPS, SUBWAY_MIN_STOPS } from '@/lib/subway-alert-input.ts';
import { LINES, type SubwayDirection, type SubwayLine } from '@/lib/subway.ts';
import { stationLabel, stationName } from '@/lib/station-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { LastTrain } from '@/lib/subway-last.ts';
import { clockText } from '@/lib/subway-tt.ts';
import { isExpressStop } from '@/lib/subway-express.ts';
import expressJson from '@/lib/subway-express.json';
import Sheet from './Sheet.tsx';
import PassGate from './PassGate.tsx';
import PushButton from './PushButton.tsx';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { Clock, Footprints, TrainFront } from 'lucide-react';
import { track } from '@/lib/track.ts';

const WEEK = { 1: '평일', 2: '토요일', 3: '휴일' } as const;

// New: from the station screen (the line, direction and today's last/first train). Edit: one of my alerts (station, line and kind stay).
type Props = { onClose: () => void; onSaved: () => void } & (({ name: string; line: SubwayLine; dir: SubwayDirection } & ({ kind: 'last'; last: LastTrain; week: 1 | 2 | 3 }
  | { kind: 'first'; first: { time: string; dest: string }; week: 1 | 2 | 3; walkMin: number | null }
  | { kind: 'arrival'; walkMin: number | null })) | { edit: SubwayAlertItem });

export default function SubwayAlertSheet(p: Props) {
  const lang = useLang();
  const tr = useT();
  const { onClose, onSaved } = p;
  const e = 'edit' in p ? p.edit : null;
  const kind = e ? e.kind : 'kind' in p ? p.kind : 'arrival';
  const name = e ? e.name : 'name' in p ? p.name : '';
  const lineName = e ? LINES[e.line_id]?.name ?? '' : 'line' in p ? p.line.name : '';
  const lineId = e ? e.line_id : 'line' in p ? p.line.id : '';
  const dir = e ? { updn: e.updn, heading: e.heading } : 'dir' in p ? p.dir : { updn: '', heading: '' };
  const walkMin = 'walkMin' in p ? p.walkMin : null;
  const arrival = kind === 'arrival';
  const title = { arrival: '도착 알림', last: '막차 알림', first: '첫차 알림' }[kind];
  const [days, setDays] = useState(e?.days ?? (kind === 'last' ? 127 : 31)); // 막차: 매일, 도착·첫차: 월–금
  // no real-time feed: times from the timetable, arrival only by walk time (when editing the server says so if 정거장 전 is picked)
  const tt = 'line' in p && !!p.line.timetable;
  const [walkMode, setWalkMode] = useState(e ? e.lead_min !== null : kind !== 'last' && (!!walkMin || (arrival && tt)));
  const [threshold, setThreshold] = useState(e?.threshold ?? 3);
  const [leadMin, setLeadMin] = useState(e?.lead_min ?? walkMin ?? (kind === 'first' ? 10 : 5));
  const [startTime, setStart] = useState(e?.start_time ?? '07:30');
  const [endTime, setEnd] = useState(e?.end_time ?? '09:00');
  const [skipHolidays, setSkipHolidays] = useState(e?.skip_holidays ?? true);
  const exHere = arrival && isExpressStop(expressJson, lineId, name) === true; // express trains stop here (listed lines only)
  const [expressOnly, setExpressOnly] = useState(e?.express_only ?? false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (arrival && startTime >= endTime) return setError('시작 시각이 끝 시각보다 빨라야 해요.');
    setBusy(true); setError(null);
    const when = arrival ? { threshold: walkMode ? null : threshold, leadMin: walkMode ? leadMin : null, startTime, endTime, skipHolidays, expressOnly: exHere && expressOnly }
      : kind === 'first' ? { leadMin: walkMode ? leadMin : null } : {};
    const r = await (e
      ? fetch(`/api/subway/alerts/${e.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days, ...when }) })
      : fetch('/api/subway/alerts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, lineId, updn: dir.updn, heading: dir.heading, kind, days, ...when }),
      })).catch(() => null);
    setBusy(false);
    if (r?.ok && !e) track('alert_create', { mode: 'subway', kind });
    if (r?.ok) return onSaved();
    const d = await r?.json().catch(() => null);
    setError(d?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    setUpgrade(d?.upgrade === true);
  }

  const stepper = (label: string, value: number, set: (n: number) => void, min: number, max: number, unit: string) => (
    <div className="stepper" role="group" aria-label={label}>
      <button className="tap" onClick={() => set(Math.max(min, value - 1))} disabled={value <= min} aria-label={`${label} 줄이기`}>−</button>
      <output aria-live="polite"><b>{value}</b>{unit}</output>
      <button className="tap" onClick={() => set(Math.min(max, value + 1))} disabled={value >= max} aria-label={`${label} 늘리기`}>+</button>
    </div>
  );

  return (
    <Sheet label={e ? `${title} 수정` : arrival ? '지하철 알림 만들기' : `${title} 만들기`} full onClose={onClose}>
      <PassGate onClose={onClose} skip={!!e}>
      <h2>{lineName} {title}{e && ' 수정'}</h2>
      <div className="muted">{stationLabel(name, lang)} · {tr('subway.toward', { name: stationName(dir.heading, lang) })}</div>
      {tt && <p className="muted">이 노선은 실시간 정보가 없어서 <b>시간표 기준</b>으로 알려드려요. 열차가 늦으면 실제와 다를 수 있어요.</p>}

      {kind === 'last' ? (
        <>
          {'last' in p && <p>오늘 막차 <b>{clockText(p.last.time)} {p.last.dest}행</b> <span className="muted">({WEEK[p.week]} 시간표)</span></p>}
          <p className="muted">막차가 떠나기 약 {LAST_MIN}분 전에 한 번 알려드려요. 요일에 맞는 시간표로 매일 다시 계산해요.</p>
        </>
      ) : kind === 'first' ? (
        <>
          {'first' in p && <p>첫차 <b>{clockText(p.first.time)} {p.first.dest}행</b> <span className="muted">({WEEK[p.week]} 시간표)</span></p>}
          <div className="field">
            <label>언제 알려드릴까요?</label>
            <div className="seg">
              <button aria-pressed={!walkMode} onClick={() => setWalkMode(false)}><Clock size={15} aria-hidden /> {FIRST_MIN}분 전</button>
              <button aria-pressed={walkMode} onClick={() => setWalkMode(true)}><Footprints size={15} aria-hidden /> 나갈 시간</button>
            </div>
            {walkMode
              ? <>{stepper('걷는 시간', leadMin, setLeadMin, 1, 30, '분 걸려요')}<p className="when-hint">첫차가 떠나기 {leadMin}분쯤 전에 "지금 나가세요"를 보내요.</p></>
              : <p className="when-hint">첫차가 떠나기 약 {FIRST_MIN}분 전에 한 번 알려드려요.</p>}
          </div>
          <p className="muted">요일에 맞는 시간표로 매일 다시 계산해요.</p>
        </>
      ) : (
        <div className="field">
          <label>언제 알려드릴까요?</label>
          {!tt && <div className="seg">
            <button aria-pressed={!walkMode} onClick={() => setWalkMode(false)}><TrainFront size={15} aria-hidden /> 정거장 전</button>
            <button aria-pressed={walkMode} onClick={() => setWalkMode(true)}><Footprints size={15} aria-hidden /> 나갈 시간</button>
          </div>}
          {walkMode
            ? <>{stepper('걷는 시간', leadMin, setLeadMin, 1, 30, '분 걸려요')}<p className="when-hint">열차가 역에 오기 {leadMin}분쯤 전에 "지금 나가세요"를 보내요.</p></>
            : <>{stepper('몇 정거장 전', threshold, setThreshold, SUBWAY_MIN_STOPS, SUBWAY_MAX_STOPS, '정거장 전')}<p className="when-hint">한 정거장은 보통 2분쯤이에요.</p></>}
          {exHere && <label className="check"><input type="checkbox" checked={expressOnly} onChange={e => setExpressOnly(e.target.checked)} /> 급행 열차만 알려 주세요</label>}
        </div>
      )}

      <div className="field">
        <label>요일</label>
        <div className="seg">
          {DAYS.map((d, i) => (
            <button key={d} aria-pressed={(days & (1 << i)) !== 0} onClick={() => setDays(days ^ (1 << i))}>{d}</button>
          ))}
        </div>
        {arrival && <label className="check"><input type="checkbox" checked={skipHolidays} onChange={e => setSkipHolidays(e.target.checked)} /> 공휴일엔 쉬기</label>}
      </div>

      {arrival && (
        <div className="field">
          <label>시간대 (이 시간 동안만 확인해요)</label>
          <div className="times">
            <input type="time" value={startTime} onChange={e => setStart(e.target.value)} aria-label="시작 시각" />
            <span>~</span>
            <input type="time" value={endTime} onChange={e => setEnd(e.target.value)} aria-label="끝 시각" />
          </div>
          <p className="muted">시간대 안에서 처음 조건에 맞는 열차 하나만, 하루 한 번 알려드려요.</p>
        </div>
      )}

      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={save} disabled={busy || days === 0} style={{ flex: 2 }}>{busy ? '저장 중…' : e ? '저장' : '알림 만들기'}</button>
      </div>
      </PassGate>
    </Sheet>
  );
}
