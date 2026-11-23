'use client';
// Making a commute set (launch switch on): ① 언제 + 무엇을 타는지 → ② 어디서 (a favorite stop or station) → ③ 노선·방면, 걸어서,
// first 출근, then 퇴근 (or 출근만 저장). Saved with one POST /api/routines/sets. Design: docs/design/routine-builder.html (user's design, 11-20)
import { useEffect, useState } from 'react';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel, type SubwayFav } from '@/lib/subway-favorites.ts';
import { DAYS, dayText } from '@/lib/alerts-client.ts';
import type { Arrival } from '@/lib/alert-logic.ts';
import { MIN_STOPS } from '@/lib/alert-logic.ts';
import { LINES, type SubwayLine } from '@/lib/subway.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import { buzz } from '@/lib/haptics.ts';
import Sheet from './Sheet.tsx';
import UpgradeLink from './UpgradeLink.tsx';
import { Bell, Briefcase, Bus, Check, Clock, Copy, Footprints, MapPin, Route, Star, Sun, Sunset, TrainFront } from 'lucide-react';

type Place = { kind: 'bus'; f: Favorite } | { kind: 'subway'; f: SubwayFav };
type What = { kind: 'bus'; a: Arrival } | { kind: 'subway'; lineId: string; updn: string; heading: string; label: string };
type Draft = { days: number; startTime: string; endTime: string; skipHolidays: boolean; place: Place | null; what: What | null; walk: number };
const START: Record<'go' | 'back', Draft> = {
  go: { days: 31, startTime: '07:30', endTime: '09:00', skipHolidays: true, place: null, what: null, walk: 5 },
  back: { days: 31, startTime: '18:00', endTime: '19:30', skipHolidays: true, place: null, what: null, walk: 5 },
};
const LABEL = { go: '출근', back: '퇴근' } as const;
const LEAD = { go: '매일 아침, 타유가 출근길을 함께해요', back: '저녁엔 집에 가는 길을 챙겨요' } as const;
type Mode = 'subway' | 'bus' | 'all'; // 무엇을 타세요?: which favorites ② lists
/** "오전 07:30" for a "07:30" time. */
const ampm = (t: string) => { const h = Number(t.slice(0, 2)); return `${h < 12 ? '오전' : '오후'} ${String(h % 12 || 12).padStart(2, '0')}:${t.slice(3, 5)}`; };

const body = (d: Draft) => d.what?.kind === 'bus' && d.place?.kind === 'bus'
  ? { kind: 'bus', alert: { region: d.place.f.region, stationId: d.place.f.id, stationName: d.place.f.name, routeId: d.what.a.routeId, routeName: d.what.a.routeName,
      staOrder: d.what.a.staOrder, threshold: MIN_STOPS, days: d.days, startTime: d.startTime, endTime: d.endTime, leadMin: d.walk, skipHolidays: d.skipHolidays } }
  : d.what?.kind === 'subway' && d.place?.kind === 'subway'
    ? { kind: 'subway', alert: { name: d.place.f.name, lineId: d.what.lineId, updn: d.what.updn, heading: d.what.heading, days: d.days,
        startTime: d.startTime, endTime: d.endTime, leadMin: d.walk, skipHolidays: d.skipHolidays } }
    : null;

/** Editing: a saved leg back as a draft (place and route rebuilt from what its alert watches, so they show as picked). */
const draftOf = (l: SetLeg): Draft => ({
  days: l.days, startTime: l.startTime, endTime: l.endTime, skipHolidays: l.skipHolidays, walk: l.walkMin ?? 5,
  place: l.kind === 'bus' ? { kind: 'bus', f: { region: l.region!, id: l.stationId!, name: l.stationName! } as Favorite } : { kind: 'subway', f: { name: l.target } as SubwayFav },
  what: l.kind === 'bus' ? { kind: 'bus', a: { routeId: Number(l.routeId), routeName: l.routeName!, staOrder: l.staOrder! } as Arrival }
    : { kind: 'subway', lineId: l.lineId!, updn: l.updn!, heading: l.heading!, label: `${LINES[l.lineId!]?.name ?? ''} ${l.heading} 방면`.trim() },
});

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

/** edit: the legs of the set being changed; saving replaces the set (PUT), keeping its number. */
export default function RoutineBuilder({ edit, onClose, onSaved }: { edit?: SetLeg[]; onClose: () => void; onSaved: () => void }) {
  const [leg, setLeg] = useState<'go' | 'back'>('go');
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [drafts, setDrafts] = useState(() => {
    const of = (k: 'go' | 'back') => { const l = edit?.find(x => x.leg === k); return l ? draftOf(l) : START[k]; };
    return { go: of('go'), back: of('back') };
  });
  const [mode, setMode] = useState<Mode>('all');
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const d = drafts[leg], go = drafts.go;
  const set = (p: Partial<Draft>) => setDrafts(x => ({ ...x, [leg]: { ...x[leg], ...p } }));
  const busAll = useFavorites() ?? [], subwayAll = useSubwayFavorites() ?? [];
  const bus = mode === 'subway' ? [] : busAll, subway = mode === 'bus' ? [] : subwayAll;
  const choices = useChoices(step === 2 ? d.place : null);

  async function save(withBack: boolean) {
    setBusy(true); setError(null);
    const r = await fetch(edit ? `/api/routines/sets/${edit[0].setNo}` : '/api/routines/sets', { method: edit ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ go: body(drafts.go), back: withBack ? body(drafts.back) : null }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) { buzz(); onSaved(); return; }
    const j = await r?.json().catch(() => null);
    setError({ text: j?.error ?? '저장하지 못했어요.', upgrade: j?.upgrade === true });
  }
  const pickPlace = (p: Place) => set({ place: p, what: null, walk: p.f.walkMin ?? d.walk });
  const same = (w: What) => (d.what?.kind === 'bus' && w.kind === 'bus' ? d.what.a.routeId === w.a.routeId
    : d.what?.kind === 'subway' && w.kind === 'subway' ? d.what.lineId === w.lineId && d.what.updn === w.updn : false);
  const where = (x: Draft) => x.place ? (x.place.kind === 'bus' ? favLabel(x.place.f) : subwayFavLabel(x.place.f)) : '';
  const which = (x: Draft) => x.what ? (x.what.kind === 'bus' ? `${x.what.a.routeName}번` : x.what.label) : '';
  const back = () => { setError(null); if (step > 0) setStep((step - 1) as 0 | 1); else if (leg === 'back') { setLeg('go'); setStep(2); } else onClose(); };
  const next = () => { setError(null); if (step < 2) setStep((step + 1) as 1 | 2); else if (leg === 'go') { setLeg('back'); setStep(0); } else save(true); };
  const ok = step === 0 ? !!d.days && d.startTime < d.endTime : step === 1 ? !!d.place : !!d.what;
  const title = step === 0 ? <><em>{LABEL[leg]}</em>은 언제예요?</> : step === 1 ? <><em>어디서</em> 타세요?</>
    : d.place?.kind === 'bus' ? <><em>어떤 버스</em>요?</> : <><em>어느 방면</em>이요?</>;
  const lead = step === 0 ? LEAD[leg] : step === 1 ? '즐겨찾기한 정류장·역에서 골라요' : d.place?.kind === 'bus' ? '이 정류장에 서는 노선' : '이 역의 노선과 방면';

  return (
    <Sheet label={edit ? '출퇴근 루틴 수정' : '출퇴근 루틴 만들기'} full onClose={onClose}>
      <div className="rb-hero">
        <div className="rb-brand"><MapPin size={16} aria-hidden /> Tayou</div>
        <h2>{title}</h2>
        <p>{lead}</p>
        <div className="rb-steps" aria-label={`${LABEL[leg]} ${step + 1}/3단계`}>{[0, 1, 2].map(i => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
      </div>
      <div className="rb-body">
        {step === 0 && (
          <>
            {leg === 'back' && (
              <div className="rb-card rb-sum"><Sun size={20} aria-hidden />
                <span><b>출근 · {dayText(go.days)} {go.startTime}–{go.endTime}</b>{where(go)} · {which(go)} · 걸어서 {go.walk}분</span></div>
            )}
            <div className="rb-card">
              <div className="rb-ch"><Bell size={22} aria-hidden /><b>알림 요일을 선택하세요</b>
                {leg === 'back'
                  ? <button className="rb-r" onClick={() => set({ days: go.days, skipHolidays: go.skipHolidays })}>출근과 같게 <Copy size={13} aria-hidden /></button>
                  : <button className="rb-r" onClick={() => set({ days: d.days === 127 ? 0 : 127 })}>전체 선택 <Check size={13} aria-hidden /></button>}
              </div>
              <div className="rb-days">{DAYS.map((x, i) => {
                const on = (d.days & (1 << i)) !== 0;
                return <button key={x} aria-pressed={on} onClick={() => set({ days: d.days ^ (1 << i) })}>{on && <Check size={13} aria-hidden />}{x}</button>;
              })}</div>
              <label className="rb-check"><input type="checkbox" checked={d.skipHolidays} onChange={e => set({ skipHolidays: e.target.checked })} /> 공휴일엔 쉬기</label>
            </div>
            <div className="rb-card">
              <div className="rb-ch"><Clock size={22} aria-hidden /><span><b>시간대를 설정하세요</b><small>이 시간 동안 나갈 때를 알려 드려요</small></span></div>
              <div className="rb-times">
                <label className="rb-t">{leg === 'go' ? <Sun size={20} aria-hidden /> : <Sunset size={20} aria-hidden />}<span>{ampm(d.startTime)}</span>
                  <input type="time" value={d.startTime} onChange={e => e.target.value && set({ startTime: e.target.value })} aria-label="시작 시각" /></label>
                <span>~</span>
                <label className="rb-t end"><Sunset size={20} aria-hidden /><span>{ampm(d.endTime)}</span>
                  <input type="time" value={d.endTime} onChange={e => e.target.value && set({ endTime: e.target.value })} aria-label="끝 시각" /></label>
              </div>
              {d.startTime >= d.endTime && <p className="error" style={{ margin: '8px 0 0' }}>끝 시각이 시작보다 늦어야 해요.</p>}
            </div>
            {leg === 'go' && (
              <div className="rb-card">
                <div className="rb-ch"><Briefcase size={22} aria-hidden /><span><b>무엇을 타세요?</b><small>고른 것만 다음 화면에 보여요</small></span></div>
                <div className="rb-modes">
                  <button className="subway" aria-pressed={mode === 'subway'} onClick={() => setMode('subway')}><TrainFront size={24} aria-hidden />지하철</button>
                  <button className="bus" aria-pressed={mode === 'bus'} onClick={() => setMode('bus')}><Bus size={24} aria-hidden />버스</button>
                  <button className="fav" aria-pressed={mode === 'all'} onClick={() => setMode('all')}><Star size={24} aria-hidden />즐겨찾기<br />전체</button>
                </div>
              </div>
            )}
          </>
        )}
        {step === 1 && (
          <div className="rb-card">
            <div className="rb-ch"><MapPin size={22} aria-hidden /><b>{mode === 'bus' ? '정류장' : mode === 'subway' ? '역' : '정류장·역'}</b></div>
            <div className="rb-opts">
              {bus.map(f => (
                <button key={`b${f.region}:${f.id}`} className="rb-opt" aria-pressed={d.place?.kind === 'bus' && d.place.f.id === f.id} onClick={() => pickPlace({ kind: 'bus', f })}>
                  <span className="rb-oic bus"><Bus size={20} aria-hidden /></span><span className="grow"><b>{favLabel(f)}</b><small>{f.mobile_no?.trim() || f.name}</small></span><i className="rb-radio" />
                </button>
              ))}
              {subway.map(f => (
                <button key={`s${f.name}`} className="rb-opt" aria-pressed={d.place?.kind === 'subway' && d.place.f.name === f.name} onClick={() => pickPlace({ kind: 'subway', f })}>
                  <span className="rb-oic subway"><TrainFront size={20} aria-hidden /></span><span className="grow"><b>{subwayFavLabel(f)}</b><small>{f.lines?.join(' · ')}</small></span><i className="rb-radio" />
                </button>
              ))}
            </div>
            {!bus.length && !subway.length && <p className="muted" style={{ margin: '10px 2px 0' }}>
              {busAll.length || subwayAll.length ? '이 종류로 즐겨찾기한 곳이 없어요. 앞에서 "즐겨찾기 전체"를 골라 보세요.' : '즐겨찾기가 없어요. 정류장·역 화면의 ☆ 즐겨찾기로 먼저 추가해 주세요.'}</p>}
          </div>
        )}
        {step === 2 && (
          <>
            <div className="rb-card">
              <div className="rb-ch"><Route size={22} aria-hidden /><span><b>{d.place?.kind === 'bus' ? '노선을 고르세요' : '방면을 고르세요'}</b><small>{where(d)}</small></span></div>
              {choices === null ? <div className="skeleton card-skel" style={{ marginTop: 12 }} /> : !choices.length ? <p className="muted">지금 정보를 불러오지 못했어요. 잠시 뒤 다시 해 주세요.</p> : (
                <div className="rb-chips">
                  {choices.map(w => (
                    <button key={w.kind === 'bus' ? `${w.a.routeId}` : `${w.lineId}${w.updn}`} aria-pressed={same(w)} onClick={() => set({ what: w })}>
                      {w.kind === 'bus' ? w.a.routeName : w.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="rb-card">
              <div className="rb-ch"><Footprints size={22} aria-hidden /><span><b>걸어서 몇 분이에요?</b><small>{d.place?.kind === 'bus' ? '버스' : '열차'}가 이만큼 남았을 때 나가라고 알려 드려요</small></span></div>
              <div className="rb-walk">
                <button onClick={() => set({ walk: Math.max(1, d.walk - 1) })} aria-label="1분 줄이기">−</button>
                <b>{d.walk}분</b>
                <button onClick={() => set({ walk: Math.min(30, d.walk + 1) })} aria-label="1분 늘리기">＋</button>
              </div>
            </div>
          </>
        )}
        {error && <p className="error">{error.text}</p>}
        {error?.upgrade && <UpgradeLink />}
      </div>
      <div className="sheet-actions rb-acts">
        {leg === 'back' && step === 0
          ? <button className="btn ghost" disabled={busy} onClick={() => save(false)}>출근만 저장</button>
          : <button className="btn ghost" onClick={back}>{step === 0 ? '취소' : '이전'}</button>}
        <button className="btn rb-go" disabled={!ok || busy} onClick={next}>
          {leg === 'back' && step === 2 ? <><Bell size={18} aria-hidden /> {busy ? '저장 중…' : '설정 완료'}</> : '다음'}
        </button>
      </div>
    </Sheet>
  );
}
