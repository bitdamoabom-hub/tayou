'use client';
// The card under the home's list (docs/design/home-samples-2026-12-22/10.html): alerts in one tap for the place open in the list, both ways,
// and from 21:00 when to leave for the last train of the station near me.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Bell, Check, ChevronDown } from 'lucide-react';
import { DEFAULT_STOPS, LAST_MIN } from '@/lib/alert-logic.ts';
import type { LastLine } from '@/lib/home-ask.ts';
import type { NearStation } from '@/lib/near-stops.ts';
import { lineName, stationLabel } from '@/lib/station-names.ts';
import type { LastTrain } from '@/lib/subway-last.ts';
import { clockText } from '@/lib/subway-tt.ts';
import { LINES, type SubwayDirection, type SubwayLine } from '@/lib/subway.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { hubLabel } from './HomeOut.tsx';

export type RailWayId = { name: string; lineId: string; updn: string; heading: string };
/** Subway alerts from the home: ask opens the settings sheet (walk = minutes to the platform), onceOff turns a 지금 한 번 off (null: none on), last turns tonight's alert on or off. */
export type RailAlert = {
  on: (kind: 'arrival' | 'last', w: Pick<RailWayId, 'name' | 'lineId' | 'updn'>) => boolean; onceOff: (w: Pick<RailWayId, 'name' | 'lineId' | 'updn'>) => (() => void) | null; busy: boolean;
  ask: (o: { name: string; line: SubwayLine; dir: SubwayDirection; walk?: number }) => void; last: (w: RailWayId) => void;
};

/** toggle: tapping again turns it off; else an alert that is on is changed in the 알림 tab. */
function Ring({ on, name, busy, toggle, onTap }: { on: boolean; name: string; busy?: boolean; toggle?: boolean; onTap: () => void }) {
  const t = useT();
  const say = on ? <><Check size={18} aria-hidden />{t('home.ask.on')}</> : <><Bell size={18} aria-hidden />{t('home.ask.ring')}</>;
  return on && !toggle ? <Link className="hl-ring on" href="/alerts" aria-label={`${t('home.ask.label', { name })}, ${t('home.ask.on')}`}>{say}</Link>
    : <button type="button" className={`hl-ring${on ? ' on' : ''}`} aria-pressed={on} aria-label={t('home.ask.label', { name })} disabled={busy} onClick={onTap}>{say}</button>;
}

const Row = ({ who, sub, time, children }: { who: ReactNode; sub: ReactNode; time: ReactNode; children?: ReactNode }) => (
  <div className="hl-row"><div className="hl-who">{who}<small>{sub}</small></div>{time}{children}</div>
);

export type BusAsk = { key: string; no: string; badge: ReactNode; way: string; time: ReactNode; on: boolean; toggle: boolean; onTap: () => void };
export function AskBus({ name, rows, busy }: { name: string; rows: BusAsk[]; busy: boolean }) {
  const t = useT();
  return (
    <>
      <h2>{t('home.ask.bus')}</h2>
      <p>{t('home.ask.busSub', { name, n: DEFAULT_STOPS })}</p>
      {rows.map(r => <Row key={r.key} who={r.badge} sub={r.way} time={r.time}><Ring on={r.on} toggle={r.toggle} busy={busy} name={`${r.no} ${r.way}`} onTap={r.onTap} /></Row>)}
    </>
  );
}

/** The first line's rows; the others open with a tap. */
function Lines<T extends { id: string }>({ lines, row }: { lines: T[]; row: (l: T) => ReactNode }) {
  const t = useT();
  const lang = useLang();
  const [all, setAll] = useState(false);
  return (
    <>
      {(all ? lines : lines.slice(0, 1)).map(row)}
      {lines.length > 1 && (
        <button type="button" className="hl-more" aria-expanded={all} onClick={() => setAll(v => !v)}>
          {all ? t('home.near.fold') : t('home.ask.moreLines', { lines: names(lines.slice(1), lang) })}<ChevronDown size={18} aria-hidden />
        </button>
      )}
    </>
  );
}
const names = (lines: { id: string }[], lang: ReturnType<typeof useLang>) => lines.map(l => lineName(LINES[l.id]?.name ?? l.id, lang)).join(', ');

export type TrainAsk = { line: SubwayLine; dir: SubwayDirection; time: ReactNode; ring: boolean };
export function AskTrain({ name, walk, lines, alert }: { name: string; walk: number; lines: { id: string; rows: TrainAsk[] }[]; alert: RailAlert }) {
  const t = useT();
  const lang = useLang();
  return (
    <>
      <h2>{t('home.ask.rail')}</h2>
      <p>{t('home.ask.railSub', { name: stationLabel(name, lang) })}</p>
      <Lines lines={lines} row={l => l.rows.map(({ line, dir, time, ring }) => {
        const way = t('home.toward', { dest: hubLabel(dir.heading, lang) }), id = { name, lineId: line.id, updn: dir.updn }, on = alert.on('arrival', id), off = alert.onceOff(id);
        return <Row key={`${line.id}|${dir.updn}`} who={<b>{way}</b>} sub={lineName(line.name, lang)} time={time}>
          {!line.noAlerts && (on || ring) && <Ring on={on} toggle={!!off} busy={alert.busy} name={way} onTap={() => (off ? off() : alert.ask({ name, line, dir, walk }))} />}</Row>;
      })} />
    </>
  );
}

/** Tonight's last trains of every line and way at st (undefined while loading; null: no timetable). st null: not now. */
export function useLasts(st: NearStation | null): Record<string, LastTrain | null> | undefined {
  const [got, setGot] = useState<{ name: string; lasts: Record<string, LastTrain | null> } | null>(null);
  const name = st?.name;
  useEffect(() => {
    if (!st) return;
    const c = new AbortController();
    Promise.all(Object.keys(st.to).map(async key => {
      const [line, updn] = key.split('|');
      const d = await fetch(`/api/subway/last?name=${encodeURIComponent(st.name)}&line=${line}&updn=${encodeURIComponent(updn)}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null)).catch(() => null);
      return [key, (d?.last ?? null) as LastTrain | null] as const;
    })).then(all => c.signal.aborted || setGot({ name: st.name, lasts: Object.fromEntries(all) }));
    return () => c.abort();
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps -- once per station
  return got && got.name === name ? got.lasts : undefined;
}

export function AskLast({ st, walk, lines, alert }: { st: NearStation; walk: number; lines: LastLine[]; alert: RailAlert }) {
  const t = useT();
  const lang = useLang();
  const none = lines.filter(l => !l.known);
  return (
    <>
      <h2>{t('home.ask.last')}</h2>
      <p>{t('home.ask.lastSub', { name: stationLabel(st.name, lang), n: walk, m: LAST_MIN })}</p>
      <Lines lines={lines.filter(l => l.rows.length)} row={l => l.rows.map(r => {
        const key = `${l.id}|${r.updn}`, heading = st.heads?.[key] || st.to[key]?.[0] || '', way = t('home.toward', { dest: hubLabel(heading, lang) });
        const id = { name: st.name, lineId: l.id, updn: r.updn }, on = alert.on('last', id);
        return (
          <Row key={key} who={<b>{way}</b>} sub={<>{t('home.ask.lastAt', { t: clockText(r.time) })}{r.dest && <><br />{t('home.ask.lastTo', { dest: hubLabel(r.dest, lang) })}</>}</>}
            time={<span className="hl-out">{r.now ? t('home.ask.now') : r.leave}<small>{t(r.now ? 'home.ask.go' : 'home.ask.leave')}</small></span>}>
            {(on || r.left > LAST_MIN) && <Ring on={on} toggle busy={alert.busy} name={t('home.ask.lastName', { way })} onTap={() => alert.last({ ...id, heading: hubLabel(heading, 'ko') })} />}{/* later than that it would ring at once */}
          </Row>
        );
      })} />
      {none.length > 0 && <p className="hl-more">{t('home.ask.noLast', { lines: names(none, lang) })}</p>}
    </>
  );
}
