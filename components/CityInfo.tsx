'use client';
// 서울 실시간 도시데이터 on a stop's / station's header: the 혼잡 chip and the 도로 chip (next to the weather chip), and the sheet
// they open (12-hour forecast, last 10 minutes' riders, incidents nearby). Spec: docs/superpowers/specs/2026-11-25-seoul-citydata-design.md §3-1, 3-2.
import { Car, TriangleAlert, Users } from 'lucide-react';
import { accName, clearText, congestTone, fcstSummary, flowHint, kstHm, peopleText, ridersHidden, roadSlow, startText, type CityAnswer } from '@/lib/city.ts';
import { formatDist } from '@/lib/geo.ts';
import Sheet from './Sheet.tsx';

const IC = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const;

/** Chips for `.sub-meta`; nothing when the place is unknown or stale. Road only on bus screens and only when slow. */
export function CityChips({ city, bus, onOpen }: { city: CityAnswer | null; bus: boolean; onOpen: () => void }) {
  const p = city?.place;
  if (!p) return null;
  return (
    <>
      {p.congest && (
        <button className={`city-chip ${congestTone(p.congest)}`} onClick={onOpen} aria-label={`${p.name} 일대 ${p.congest}, 자세히 보기`}>
          <Users {...IC} /> {p.congest}<small>서울시</small>
        </button>
      )}
      {bus && p.road && roadSlow(p.road.idx) && (
        <span className={`city-chip ${p.road.idx === '정체' ? 'bad' : 'warn'}`}>
          <Car {...IC} /> 주변 도로 {p.road.idx}{p.road.spd ? ` ${p.road.spd}km/h` : ''}
        </span>
      )}
    </>
  );
}

/** Incidents nearby, rolled first in PlaceTicker: "교통사고 · 500m" + "21:00 해제 예정". */
export const incidentTicks = (city: CityAnswer | null, now: number) =>
  (city?.near ?? []).map(i => ({ emoji: '⚠️', text: `${accName(i.type)} · ${formatDist(i.dist)}`, meta: clearText(i, now) ?? '서울시' }));

export function CitySheet({ city, bus, onClose }: { city: CityAnswer; bus: boolean; onClose: () => void }) {
  const now = Date.now();
  const p = city.place?.congest ? city.place : null;
  const bars = p ? [{ t: p.at ?? now, lvl: p.congest!, max: p.ppltnMax ?? 0, now: true }, ...p.fcst.map(f => ({ ...f, now: false }))] : [];
  const top = Math.max(1, ...bars.map(b => b.max));
  const summary = p ? fcstSummary(p.congest!, p.fcst) : null;
  const riders = city.place && !ridersHidden(now) && city.place.on10 !== null && city.place.off10 !== null ? city.place : null;
  const hour = (t: number) => `${new Date(t + 9 * 3600_000).getUTCHours()}시`;
  return (
    <Sheet label={p ? `${p.name} 혼잡도` : '근처 사고·통제'} onClose={onClose}>
      {p ? (
        <>
          <h2>{p.name} 일대 · <span className={`city-t ${congestTone(p.congest!)}`}>{p.congest}</span></h2>
          <div className="muted">
            {[p.ppltnMin !== null && p.ppltnMax !== null && `${peopleText(p.ppltnMin)}~${peopleText(p.ppltnMax)}명`, p.at !== null && `${kstHm(p.at)} 기준`, '서울시'].filter(Boolean).join(' · ')}
          </div>
          {bars.length > 1 && (
            <div className="city-fc">
              <div className="city-bars" role="img" aria-label={`앞으로 12시간: ${bars.slice(1).map(b => `${hour(b.t)} ${b.lvl}`).join(', ')}`}>
                {bars.map(b => <i key={b.t} className={`${congestTone(b.lvl)}${b.now ? ' cur' : ''}`} style={{ height: `${Math.max(8, (b.max / top) * 100)}%` }} />)}
              </div>
              <div className="city-hours" aria-hidden="true">
                {bars.map((b, i) => <span key={b.t}>{b.now ? '지금' : i % 2 === 0 ? hour(b.t) : ''}</span>)}
              </div>
              {summary && <p className="city-sum">{summary}</p>}
            </div>
          )}
        </>
      ) : <h2>근처 사고·통제</h2>}
      {riders && (
        <div className="city-card">
          <b>최근 10분 {bus ? '버스' : '지하철'} 승하차</b>
          <div className="city-flow">
            <span>타는 사람 <strong>약 {riders.on10!.toLocaleString('ko-KR')}명</strong></span>
            <span>내리는 사람 <strong>약 {riders.off10!.toLocaleString('ko-KR')}명</strong></span>
          </div>
          {flowHint(riders.on10, riders.off10) && <p>{flowHint(riders.on10, riders.off10)}</p>}
          <small>장소 전체 기준 · 서울시</small>
        </div>
      )}
      {!!city.near.length && (
        <ul className="city-accs" aria-label="근처 사고·통제">
          {city.near.map(i => (
            <li key={i.id}>
              <div className="city-acc-h"><TriangleAlert {...IC} /><b>{accName(i.type)}</b><span>{i.clearAt !== null && i.clearAt > now && clearText(i, now)}</span></div>
              <p>{i.info}</p>
              <small>{[formatDist(i.dist), startText(i.startedAt), '서울시'].filter(Boolean).join(' · ')}</small>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
