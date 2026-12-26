'use client';
// 알림 tab as a departure board (전광판): the next one in big flaps, then every alert in the order it rings, turned off ones last. A row opens to 오늘만 쉬기, 수정
// and 삭제. Alerts are made on the home, bus and subway screens, never here (user 2026-12-26); only a 출퇴근 루틴 is. Design: docs/design/alerts-check-samples-2026-12-26 (1).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, Moon, Pencil, Plus, Trash2, X } from 'lucide-react';
import { boardOf, type BoardItem, type Next } from '@/lib/alerts-board.ts';
import { DAY_KEYS, dayText, scheduleText, subwayScheduleText, subwayWhenText, whenText, type AlertItem, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { kstNow, LAST_MIN } from '@/lib/alert-logic.ts';
import { busNames, legName, legWhat, legWhere } from '@/lib/alerts-summary.ts';
import { josa } from '@/lib/bus-ride.ts';
import { transferWhat } from '@/lib/routine-transfer.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { stationFace } from '@/lib/stop-face.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { LINES } from '@/lib/subway.ts';
import { serviceDay } from '@/lib/subway-tt.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { MyAlerts } from './useMyAlerts.ts';

export type Editing = { bus: AlertItem } | { subway: SubwayAlertItem } | { set: number };

/** Split-flap digits; each turns over when its character changes. */
const Flap = ({ text }: { text: string }) => (
  <span className={`al-fl${text.length < 4 ? ' word' : ''}`} role="img" aria-label={text}>
    {[...text].map((c, i) => (c === ':' ? <u key={i}>:</u> : <i key={i + c} style={{ '--i': i } as CSSProperties}>{c}</i>))}
  </span>
);

/** Rows glide to their new place when the order changes. */
function useGlide() {
  const box = useRef<HTMLOListElement>(null), was = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const at = new Map<string, number>(), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const e of (box.current?.children ?? []) as Iterable<HTMLElement>) {
      const key = e.dataset.k!, y = e.offsetTop, old = was.current.get(key);
      at.set(key, y);
      if (old !== undefined && old !== y && !still) e.animate([{ transform: `translateY(${old - y}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    was.current = at;
  });
  return box;
}

const wayOf = (a: SubwayAlertItem) => `name=${encodeURIComponent(a.name)}&line=${a.line_id}&updn=${encodeURIComponent(a.updn)}`;

/** Today's last trains for my 막차 alerts, from the stored timetable (not the live arrivals). */
function useLastTrains(subway: SubwayAlertItem[], now: Date) {
  const day = serviceDay(now).date, ways = [...new Set(subway.filter(a => a.kind === 'last' && a.active).map(wayOf))].sort().join(' ');
  const [last, setLast] = useState<Record<string, string | null>>({});
  useEffect(() => {
    let on = true;
    for (const w of ways ? ways.split(' ') : []) fetch(`/api/subway/last?${w}`).then(r => (r.ok ? r.json() : null)).then(d => { if (on && d) setLast(l => ({ ...l, [day + w]: d.last?.time ?? null })); }).catch(() => {}); // without it the row says 막차
    return () => { on = false; };
  }, [ways, day]);
  return (a: SubwayAlertItem) => last[day + wayOf(a)] ?? null;
}

export default function AlertBoard({ m, pausedUntil, now, onEdit, onMake }: { m: MyAlerts; pausedUntil: string | null; now: Date; onEdit: (e: Editing) => void; onMake: () => void }) {
  const t = useT(), lang = useLang();
  const [open, setOpen] = useState<string | null>(null);
  const box = useGlide();
  const lastTrain = useLastTrains(m.subAlerts ?? [], now);
  const { rows, off } = boardOf({ bus: m.alerts ?? [], subway: m.subAlerts ?? [], legs: m.sets.legs, pausedUntil, now, lastTrain });
  const today = kstNow(now).date, sets = new Set(m.sets.legs.map(l => l.setNo));
  const ahead = (date: string) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);

  const dayLabel = (date: string) => {
    const n = ahead(date), d = t(DAY_KEYS[(new Date(date).getUTCDay() + 6) % 7]);
    return n <= 0 ? t('alerts.card.today') : n === 1 ? t('alerts.card.tomorrow') : n < 7 ? t('alerts.board.weekday', { d }) : t('alerts.board.date', { m: Number(date.slice(5, 7)), n: Number(date.slice(8)), d });
  };
  const inText = (n: Next) => {
    const h = Math.floor(n.min / 60), min = n.min % 60;
    return n.min >= 1440 ? t('alerts.board.inDay', { n: ahead(n.date) }) : !h ? t('alerts.board.inMin', { n: Math.max(1, min) }) : min ? t('alerts.board.inHourMin', { h, m: min }) : t('alerts.board.inHour', { h });
  };

  /** What a row says: its sign, name and place, and the lines it opens to. what: named in the headline. */
  function words(i: BoardItem): { sign: ReactNode; name: string; sub: string; lines: string[]; what: string } {
    const bus = (n: string) => <b className="al-no">{n}</b>, line = (id: string) => <span className="al-ln" dangerouslySetInnerHTML={{ __html: stationFace([id]) }} />;
    if (i.kind === 'leg') {
      const l = i.leg, x = l.transfer, isBus = l.kind === 'bus';
      return { sign: isBus ? bus(l.routeName ?? '') : line(l.lineId ?? ''), name: legName(l, t), sub: isBus ? stopLabel(l.stationName ?? '') : stationLabel(l.target, lang),
        what: isBus ? busNames(l.routeName ?? '', null, t) : lineName(LINES[l.lineId ?? '']?.name ?? '', lang),
        lines: [`${legWhat(l, t)}, ${legWhere(l, t)}`, `${dayText(l.days, t)} ${l.startTime}–${l.endTime}${l.walkMin ? `, ${t('alerts.when.walk', { n: l.walkMin })}` : ''}`,
          x ? t('alerts.routine.xfer', { off: stopLabel(x.off.name), what: transferWhat(x.next, t, lang) }) : '',
          m.sets.legs.filter(o => o.setNo === l.setNo).length > 1 ? t('alerts.board.both') : ''] };
    }
    if (i.kind === 'bus') {
      const a = i.a, what = t('alerts.busNo', { n: a.route_name }), stop = stopLabel(a.station_name);
      const kind = a.once_on ? t('alerts.board.once') : a.kind === 'last' ? t('alerts.kind.last') : null;
      return { sign: bus(a.route_name), name: kind ?? stop, sub: kind ? stop : `${dayText(a.days, t)}, ${whenText(a, t)}`, what, lines: [`${what}, ${stop}`, `${scheduleText(a, t)}, ${whenText(a, t)}`] };
    }
    const a = i.a, what = lineName(LINES[a.line_id]?.name ?? '', lang), at = stationLabel(a.name, lang), toward = t('alerts.toward', { name: stationName(a.heading, lang) });
    const kind = a.once_on ? t('alerts.board.once') : a.kind === 'last' ? t('alerts.kind.lastTrain') : a.kind === 'first' ? t('alerts.kind.first') : null;
    return { sign: line(a.line_id), name: kind ?? at, sub: kind ? at : toward, what, lines: [`${at}, ${what} ${toward}`, `${subwayScheduleText(a, t)}, ${subwayWhenText(a, t)}`] };
  }

  const row = (i: BoardItem, first: boolean) => {
    const n = i.next, w = words(i), shown = open === i.key, once = i.kind !== 'leg' && !!i.a.once_on, rested = i.kind === 'leg' && i.leg.pausedOn === today;
    const text = !n ? '--:--' : n.live ? t('alerts.today.now') : n.word ? t(n.word === 'last' ? 'alerts.kind.last' : 'alerts.kind.first') : n.time;
    const state = !n ? t(once ? 'alerts.board.ended' : 'alerts.board.off') : rested ? t('alerts.routine.restToday') : n.live && !first ? t('alerts.board.live') : null;
    const remove = () => (i.kind === 'leg' ? m.setSetToDelete(i.leg.setNo) : i.kind === 'bus' ? m.remove(i.a) : m.removeSubway(i.a));
    return (
      <li key={i.key} data-k={i.key} className={`al-item${first ? ' first' : ''}${n ? '' : ' off'}`}>
        <button type="button" className="al-main" aria-expanded={shown} onClick={() => setOpen(shown ? null : i.key)}>
          <Flap text={text} />{w.sign}
          <span className="al-tx"><b><span>{w.name}</span><ChevronDown size={15} aria-hidden /></b><small>{n?.live && !first && !rested && <i className="al-lamp" />}{state ?? w.sub}</small></span>
        </button>
        {once ? <button type="button" className="al-x" aria-label={t('alerts.board.stop', { name: w.what })} onClick={remove}><X size={20} aria-hidden /></button>
          : i.kind === 'bus' ? <button type="button" className="switch" role="switch" aria-checked={i.on} aria-label={t('alerts.switchBus', { name: i.a.route_name })} onClick={() => m.toggle(i.a)} />
          : i.kind === 'subway' && <button type="button" className="switch" role="switch" aria-checked={i.on} aria-label={t('alerts.switchSubway', { name: stationLabel(i.a.name, lang) })} onClick={() => m.toggleSubway(i.a)} />}
        {shown && (
          <div className="al-open">
            {w.lines.filter(Boolean).map(l => <p key={l}>{l}</p>)}
            {!once && (
              <div>
                {i.kind === 'leg' ? (rested || n?.today) && <button type="button" aria-pressed={rested} onClick={() => m.restSet(i.leg.setNo, !rested)}><Moon size={16} aria-hidden />{t(rested ? 'alerts.turnOn' : 'alerts.routine.skipToday')}</button>
                  : n?.today && <button type="button" onClick={() => { setOpen(null); if (i.kind === 'bus') m.rest(i.a); else m.restSubway(i.a); }}><Moon size={16} aria-hidden />{t('alerts.routine.skipToday')}</button>}
                <button type="button" onClick={() => onEdit(i.kind === 'leg' ? { set: i.leg.setNo } : i.kind === 'bus' ? { bus: i.a } : { subway: i.a })}><Pencil size={16} aria-hidden />{t('alerts.edit')}</button>
                <button type="button" onClick={remove}><Trash2 size={16} aria-hidden />{t('alerts.delete')}</button>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  if (!rows.length && !off.length) return (
    <div className="al-blank">
      <p className="al-next">{t('alerts.board.none')}</p>
      <Flap text="--:--" />
      <p>{t('alerts.board.empty')}</p>
      <Link className="al-go" href="/">{t('alerts.board.home')}</Link>
      {m.sets.max > 0 && <button type="button" className="al-mk" onClick={onMake}>{t('alerts.routine.makeLabel')}</button>}
    </div>
  );

  const top = rows[0]?.next, what = rows[0] && words(rows[0]).what;
  let day = today;
  return (
    <>
      <p className="al-next">
        {top && !top.live && top.date !== today && <small>{dayLabel(top.date)}</small>}
        {!top ? t('alerts.board.none') : top.live ? <><i className="al-lamp" />{t('alerts.board.watching', { what: what + josa(what) })}</>
          : top.word ? t(top.word === 'last' ? 'alerts.board.last' : 'alerts.board.first', { n: LAST_MIN }) : t(top.rings ? 'alerts.board.at' : 'alerts.board.from', { in: inText(top) })}
      </p>
      <ol className="al-rows" ref={box}>
        {rows.flatMap((i, k) => {
          const d = i.next!.live ? today : i.next!.date, head = k > 0 && d !== day;
          day = d;
          return [head && <li key={d} data-k={d} className="al-day">{dayLabel(d)}</li>, row(i, k === 0)];
        })}
        {off.length > 0 && <li key="off" data-k="off" className="al-day">{t('alerts.board.offs')}</li>}
        {off.map(i => row(i, false))}
      </ol>
      {sets.size < m.sets.max && <button type="button" className="al-mk" onClick={onMake}><Plus size={17} aria-hidden />{t(sets.size ? 'alerts.board.makeMore' : 'alerts.routine.makeLabel')}</button>}
    </>
  );
}
