'use client';
// 서울 실시간 도시데이터 on the stop and station screens: the incidents for the ticker, and the sheet the 주변 row opens
// (12-hour forecast, last 10 minutes' riders, incidents nearby). Spec: docs/superpowers/specs/2026-11-25-seoul-citydata-design.md §3-1, 3-2.
import { ChevronRight, TriangleAlert } from 'lucide-react';
import { accName, clearText, congestName, congestTone, fcstSummary, flowHint, kstHm, peopleText, ridersHidden, roadLine, startText, type CityAnswer } from '@/lib/city.ts';
import { formatDist } from '@/lib/geo.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { areaName } from '@/lib/station-names.ts';
import { tFor, type Tr } from '@/lib/i18n/index.ts';
import Sheet from './Sheet.tsx';

const IC = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const;

/** Incidents nearby, rolled first in PlaceTicker: "교통사고 · 500m" + "21:00 해제 예정". */
export const incidentTicks = (city: CityAnswer | null, now: number, t: Tr = tFor('ko')) =>
  (city?.near ?? []).map(i => ({ emoji: '⚠️', text: `${accName(i.type, t, i.kind)} · ${formatDist(i.dist)}`, meta: clearText(i, now, t) ?? t('home.city.src') }));

/** The one line on what happened near an open stop (the home and the stop sheet); onOpen: show CitySheet. Nothing near, nothing drawn. */
export function RoadLine({ near, now, onOpen }: { near: CityAnswer['near'] | undefined; now: number; onOpen: () => void }) {
  const t = useT(), line = near && roadLine(near, now, t);
  return line && (
    <button type="button" className="road-line" onClick={onOpen}>
      <TriangleAlert size={16} aria-hidden /><span><b>{line.what}</b>{line.when && ` · ${line.when}`}</span><ChevronRight size={16} aria-hidden />
    </button>
  );
}

export function CitySheet({ city, bus, onClose }: { city: CityAnswer; bus: boolean; onClose: () => void }) {
  const t = useT(), lang = useLang();
  const now = Date.now();
  const p = city.place?.congest ? city.place : null;
  const bars = p ? [{ t: p.at ?? now, lvl: p.congest!, max: p.ppltnMax ?? 0, now: true }, ...p.fcst.map(f => ({ ...f, now: false }))] : [];
  const top = Math.max(1, ...bars.map(b => b.max));
  const summary = p ? fcstSummary(p.congest!, p.fcst, t) : null;
  const riders = city.place && !ridersHidden(now) && city.place.on10 !== null && city.place.off10 !== null ? city.place : null;
  const hour = (ms: number) => t('home.city.hour', { h: new Date(ms + 9 * 3600_000).getUTCHours() });
  const src = t('home.city.src');
  return (
    <Sheet label={p ? t('home.city.sheetLabel', { name: areaName(p.name, lang) }) : t('home.city.accTitle')} onClose={onClose}>
      {p ? (
        <>
          <h2>{t('home.city.area', { name: areaName(p.name, lang) })} · <span className={`city-t ${congestTone(p.congest!)}`}>{congestName(p.congest!, t)}</span></h2>
          <div className="muted">
            {[p.ppltnMin !== null && p.ppltnMax !== null && t('home.city.people', { lo: peopleText(p.ppltnMin, t), hi: peopleText(p.ppltnMax, t) }), p.at !== null && t('home.city.asOf', { at: kstHm(p.at) }), src].filter(Boolean).join(' · ')}
          </div>
          {bars.length > 1 && (
            <div className="city-fc">
              <div className="city-bars" role="img" aria-label={t('home.city.next12', { list: bars.slice(1).map(b => `${hour(b.t)} ${congestName(b.lvl, t)}`).join(', ') })}>
                {bars.map(b => <i key={b.t} className={`${congestTone(b.lvl)}${b.now ? ' cur' : ''}`} style={{ height: `${Math.max(8, (b.max / top) * 100)}%` }} />)}
              </div>
              <div className="city-hours" aria-hidden="true">
                {bars.map((b, i) => <span key={b.t}>{b.now ? t('home.city.now') : i % 2 === 0 ? hour(b.t) : ''}</span>)}
              </div>
              {summary && <p className="city-sum">{summary}</p>}
            </div>
          )}
        </>
      ) : <h2>{t('home.city.accTitle')}</h2>}
      {riders && (
        <div className="city-card">
          <b>{t(bus ? 'home.city.ridersBus' : 'home.city.ridersSubway')}</b>
          <div className="city-flow">
            <span>{rich(t('home.city.on', { n: riders.on10!.toLocaleString('ko-KR') }))}</span>
            <span>{rich(t('home.city.off', { n: riders.off10!.toLocaleString('ko-KR') }))}</span>
          </div>
          {flowHint(riders.on10, riders.off10, t) && <p>{flowHint(riders.on10, riders.off10, t)}</p>}
          <small>{t('home.city.wholePlace')} · {src}</small>
        </div>
      )}
      {!!city.near.length && (
        <ul className="city-accs" aria-label={t('home.city.accTitle')}>
          {city.near.map(i => (
            <li key={i.id}>
              <div className="city-acc-h"><TriangleAlert {...IC} /><b>{accName(i.type, t, i.kind)}</b><span>{i.clearAt !== null && i.clearAt > now && clearText(i, now, t)}</span></div>
              <p>{i.info}</p>
              <small>{[formatDist(i.dist), startText(i.startedAt, t), src].filter(Boolean).join(' · ')}</small>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
