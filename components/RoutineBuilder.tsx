'use client';
// Making a commute set (launch switch on): 언제 → 어디서 (a favorite stop or station) → 무엇을 (route or line direction, walk),
// first 출근, then 퇴근 or skip. Saved with one POST /api/routines/sets. Design: docs/design/alerts-routine.html (D)
import { useEffect, useState } from 'react';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel, type SubwayFav } from '@/lib/subway-favorites.ts';
import { DAYS } from '@/lib/alerts-client.ts';
import type { Arrival } from '@/lib/alert-logic.ts';
import { MIN_STOPS } from '@/lib/alert-logic.ts';
import type { SubwayLine } from '@/lib/subway.ts';
import { buzz } from '@/lib/haptics.ts';
import Sheet from './Sheet.tsx';
import UpgradeLink from './UpgradeLink.tsx';
import { Bus, TrainFront } from 'lucide-react';

type Place = { kind: 'bus'; f: Favorite } | { kind: 'subway'; f: SubwayFav };
type What = { kind: 'bus'; a: Arrival } | { kind: 'subway'; lineId: string; updn: string; heading: string; label: string };
type Draft = { days: number; startTime: string; endTime: string; skipHolidays: boolean; place: Place | null; what: What | null; walk: number };
const START: Record<'go' | 'back', Draft> = {
  go: { days: 31, startTime: '07:30', endTime: '09:00', skipHolidays: true, place: null, what: null, walk: 5 },
  back: { days: 31, startTime: '18:00', endTime: '19:30', skipHolidays: true, place: null, what: null, walk: 5 },
};
const LABEL = { go: '출근', back: '퇴근' } as const;

const body = (d: Draft) => d.what?.kind === 'bus' && d.place?.kind === 'bus'
  ? { kind: 'bus', alert: { region: d.place.f.region, stationId: d.place.f.id, stationName: d.place.f.name, routeId: d.what.a.routeId, routeName: d.what.a.routeName,
      staOrder: d.what.a.staOrder, threshold: MIN_STOPS, days: d.days, startTime: d.startTime, endTime: d.endTime, leadMin: d.walk, skipHolidays: d.skipHolidays } }
  : d.what?.kind === 'subway' && d.place?.kind === 'subway'
    ? { kind: 'subway', alert: { name: d.place.f.name, lineId: d.what.lineId, updn: d.what.updn, heading: d.what.heading, days: d.days,
        startTime: d.startTime, endTime: d.endTime, leadMin: d.walk, skipHolidays: d.skipHolidays } }
    : null;

/** What can be picked at a place: the routes at the stop, or each line's directions at the station (from the arrival APIs). */
function useChoices(place: Place | null): What[] | null {
  const [list, setList] = useState<What[] | null>(null);
  useEffect(() => {
    setList(null);
    if (!place) return;
    let alive = true;
    const url = place.kind === 'bus' ? `/api/stations/${place.f.region}/${place.f.id}/arrivals` : `/api/subway/arrivals?name=${encodeURIComponent(place.f.name)}`;
    fetch(url).then(r => r.json()).then(d => {
      if (!alive) return;
      setList(place.kind === 'bus'
        ? ((d.arrivals ?? []) as Arrival[]).map(a => ({ kind: 'bus' as const, a }))
        : ((d.lines ?? []) as SubwayLine[]).flatMap(l => l.directions.map(x => ({ kind: 'subway' as const, lineId: l.id, updn: x.updn, heading: x.heading, label: `${l.name} ${x.heading} 방면` }))));
    }, () => alive && setList([]));
    return () => { alive = false; };
  }, [place?.kind, place?.f.name, place?.kind === 'bus' ? place.f.id : '']); // eslint-disable-line react-hooks/exhaustive-deps -- once per place
  return list;
}

export default function RoutineBuilder({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [leg, setLeg] = useState<'go' | 'back'>('go');
  const [step, setStep] = useState<0 | 1 | 2 | 'ask'>(0);
  const [drafts, setDrafts] = useState(START);
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const d = drafts[leg];
  const set = (p: Partial<Draft>) => setDrafts(x => ({ ...x, [leg]: { ...x[leg], ...p } }));
  const bus = useFavorites() ?? [], subway = useSubwayFavorites() ?? [];
  const choices = useChoices(step === 2 ? d.place : null);

  async function save(withBack: boolean) {
    setBusy(true); setError(null);
    const r = await fetch('/api/routines/sets', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ go: body(drafts.go), back: withBack ? body(drafts.back) : null }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) { buzz(); onSaved(); return; }
    const j = await r?.json().catch(() => null);
    setError({ text: j?.error ?? '저장하지 못했어요.', upgrade: j?.upgrade === true });
  }
  const pickPlace = (p: Place) => set({ place: p, what: null, walk: p.f.walkMin ?? d.walk });
  const same = (w: What) => (d.what?.kind === 'bus' && w.kind === 'bus' ? d.what.a.routeId === w.a.routeId
    : d.what?.kind === 'subway' && w.kind === 'subway' ? d.what.lineId === w.lineId && d.what.updn === w.updn : false);

  return (
    <Sheet label="출퇴근 루틴 만들기" full onClose={onClose}>
      {step !== 'ask' && <div className="rb-steps" aria-hidden>{[0, 1, 2].map(i => <i key={i} className={i <= step ? 'on' : ''} />)}</div>}
      {step === 0 && (
        <>
          <h2>{LABEL[leg]}은 언제예요?</h2>
          <div className="field">
            <label>요일</label>
            <div className="seg">{DAYS.map((x, i) => <button key={x} aria-pressed={(d.days & (1 << i)) !== 0} onClick={() => set({ days: d.days ^ (1 << i) })}>{x}</button>)}</div>
            <label className="check"><input type="checkbox" checked={d.skipHolidays} onChange={e => set({ skipHolidays: e.target.checked })} /> 공휴일엔 쉬기</label>
          </div>
          <div className="field">
            <label>시간대 (이 시간 동안 나갈 때를 봐요)</label>
            <div className="times">
              <input type="time" value={d.startTime} onChange={e => set({ startTime: e.target.value })} aria-label="시작 시각" />
              <span>~</span>
              <input type="time" value={d.endTime} onChange={e => set({ endTime: e.target.value })} aria-label="끝 시각" />
            </div>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <h2>어디서 타세요?</h2>
          <p className="muted">즐겨찾기한 정류장·역에서 골라요.</p>
          <div className="rb-opts">
            {bus.map(f => (
              <button key={`b${f.region}:${f.id}`} className="rb-opt" aria-pressed={d.place?.kind === 'bus' && d.place.f.id === f.id} onClick={() => pickPlace({ kind: 'bus', f })}>
                <span className="pick-ico" aria-hidden><Bus size={20} strokeWidth={1.75} /></span><span className="grow"><b>{favLabel(f)}</b><small>{f.mobile_no?.trim() || f.name}</small></span>
              </button>
            ))}
            {subway.map(f => (
              <button key={`s${f.name}`} className="rb-opt" aria-pressed={d.place?.kind === 'subway' && d.place.f.name === f.name} onClick={() => pickPlace({ kind: 'subway', f })}>
                <span className="pick-ico" aria-hidden><TrainFront size={20} strokeWidth={1.75} /></span><span className="grow"><b>{subwayFavLabel(f)}</b><small>{f.lines?.join(' · ')}</small></span>
              </button>
            ))}
          </div>
          {!bus.length && !subway.length && <p className="muted">즐겨찾기가 없어요. 정류장·역 화면의 ☆ 즐겨찾기로 먼저 추가해 주세요.</p>}
        </>
      )}
      {step === 2 && (
        <>
          <h2>{d.place?.kind === 'bus' ? '어떤 버스요?' : '어느 방면이요?'}</h2>
          <p className="muted">{d.place?.kind === 'bus' ? '이 정류장에 서는 노선' : '이 역의 노선과 방면'}</p>
          {choices === null ? <div className="skeleton card-skel" /> : !choices.length ? <p className="muted">지금 정보를 불러오지 못했어요. 잠시 뒤 다시 해 주세요.</p> : (
            <div className="rb-chips">
              {choices.map(w => (
                <button key={w.kind === 'bus' ? `${w.a.routeId}` : `${w.lineId}${w.updn}`} aria-pressed={same(w)} onClick={() => set({ what: w })}>
                  {w.kind === 'bus' ? w.a.routeName : w.label}
                </button>
              ))}
            </div>
          )}
          <div className="field">
            <label>걸어서</label>
            <div className="rb-walk">
              <button onClick={() => set({ walk: Math.max(1, d.walk - 1) })} aria-label="1분 줄이기">−</button>
              <b>{d.walk}분</b>
              <button onClick={() => set({ walk: Math.min(30, d.walk + 1) })} aria-label="1분 늘리기">＋</button>
            </div>
          </div>
        </>
      )}
      {step === 'ask' && (
        <>
          <h2>퇴근도 만들까요?</h2>
          <p className="muted">출근: {drafts.go.startTime}–{drafts.go.endTime} · {drafts.go.place && (drafts.go.place.kind === 'bus' ? favLabel(drafts.go.place.f) : subwayFavLabel(drafts.go.place.f))}</p>
          <p className="muted">퇴근도 정해 두면 한 세트로 같이 관리돼요.</p>
        </>
      )}
      {error && <p className="error">{error.text}</p>}
      {error?.upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        {step === 'ask' ? (
          <>
            <button className="btn ghost" style={{ flex: 1 }} disabled={busy} onClick={() => save(false)}>출근만 저장</button>
            <button className="btn" style={{ flex: 2 }} disabled={busy} onClick={() => { setLeg('back'); setStep(0); }}>퇴근 만들기</button>
          </>
        ) : (
          <>
            <button className="btn ghost" style={{ flex: 1 }} onClick={() => (step === 0 ? (leg === 'back' ? (setLeg('go'), setStep('ask')) : onClose()) : setStep((step - 1) as 0 | 1))}>
              {step === 0 && leg === 'go' ? '취소' : '이전'}
            </button>
            {step < 2 ? (
              <button className="btn" style={{ flex: 2 }} disabled={step === 0 ? !d.days || d.startTime >= d.endTime : !d.place}
                onClick={() => setStep((step + 1) as 1 | 2)}>다음</button>
            ) : (
              <button className="btn" style={{ flex: 2 }} disabled={!d.what || busy}
                onClick={() => (leg === 'go' ? setStep('ask') : save(true))}>{leg === 'go' ? '다음' : busy ? '저장 중…' : '루틴 저장'}</button>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
