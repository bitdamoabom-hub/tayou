'use client';
// "노선 보기": one direction of the whole line drawn top (where trains come from) → bottom, trains moving between stations every second.
// Data: /api/subway/line (position feed, server memory 5 s). Movement between stations is estimated from the timetable
// (lib/subway-motion.ts). Plan: docs/superpowers/plans/2026-11-17-subway-moving-trains.md
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Sheet from './Sheet.tsx';
import { useLineView, type LineTrain } from './useLineView.ts';
import { kindText, secondsLeft, statusText, type SubwayDirection } from '@/lib/subway.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { stationLabel, stationShort } from '@/lib/station-names.ts';

const ROW = 56; // px per station row (keep in sync with .ls-row in globals.css)

type Props = { lineId: string; color: string; station: string; directions: SubwayDirection[]; updn: string; onClose: () => void };

export default function LineSheet({ lineId, color, station, directions, updn: first, onClose }: Props) {
  const tr = useT();
  const lang = useLang();
  // rows are 56 px: translated names drop their "(…)" part (English ones run long); Korean stays as it was
  const nm = (n: string) => stationShort(n, lang);
  const [updn, setUpdn] = useState(first);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const { view, error, place: placeAt } = useLineView(lineId, station, updn, tick);
  // the whole line is drawn (2026-11-27 user): bring my station to the middle when a direction loads, not on every poll
  const mineRow = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!view) { scrolled.current = false; return; }
    if (!scrolled.current) { mineRow.current?.scrollIntoView({ block: 'center' }); scrolled.current = true; }
  }, [view]);

  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()); }, 1000);
    return () => clearInterval(t);
  }, []);

  const dir = directions.find(d => d.updn === updn);
  const arrivals = (dir?.trains ?? []).map(t => ({ t, s: secondsLeft(t, now) })).filter(x => !x.s.stale);
  const place = (t: LineTrain) => placeAt(t, now);

  return (
    <Sheet label={tr('subway.ls.label', { name: stationLabel(station, lang) })} onClose={onClose} full>
      <div className="seg ls-tabs" role="tablist">
        {directions.map(d => (
          <button key={d.updn} role="tab" aria-pressed={d.updn === updn} onClick={() => setUpdn(d.updn)}>{tr('subway.toward', { name: nm(d.heading) })}</button>
        ))}
      </div>
      {error && !view && <p className="error">{error}</p>}
      {!view && !error && <div className="skeleton card-skel" />}
      {view && (
        <div className="ls" style={{ '--c': color, height: view.rows.length * ROW } as CSSProperties}>
          {view.rows.map((name, i) => (
            <div key={name + i} ref={i === view.mine ? mineRow : undefined} className={`ls-row${i === view.mine ? ' mine' : ''}`} style={{ top: i * ROW }}>
              <span className="ls-dot" />
              <span className="ls-name">
                <b>{nm(name)}{view.express?.includes(i) && <span className="ls-ex" aria-label={tr('subway.ls.exStop')}>{tr('subway.ls.exMark')}</span>}</b>
                {i === view.mine && arrivals.map(({ t, s }) => (
                  <span key={(t.no || t.rawSec) + t.dest} className="ls-arr">
                    <em>{s.sec === null ? statusText(t.status, tr, nm) : s.sec < 60 ? tr('subway.soon') : tr(s.estimated ? 'subway.minAbout' : 'subway.min', { n: Math.round(s.sec / 60) })}</em> {tr('subway.bound', { name: nm(t.dest) })}{t.kind && t.kind !== '일반' && ` ${kindText(t.kind, tr)}`}
                  </span>
                ))}
                {view.branches.filter(b => b.at === i).map(b => <span key={b.from} className="ls-branch">{tr('subway.ls.merge', { name: nm(b.from) })}</span>)}
              </span>
            </div>
          ))}
          {view.trains.map(t => {
            const p = place(t);
            if (p < -0.5 || p > view.rows.length - 0.5) return null;
            return (
              <div key={t.no} className="ls-train" style={{ transform: `translateY(${p * ROW + ROW / 2}px)` }}
                aria-label={tr('subway.ls.trainAria', { dest: nm(t.dest), no: t.no })}>
                <span className="ls-badge">{nm(t.dest)}{t.express && ` ${tr('subway.kind.express')}`}{t.itx && ' ITX'}{t.last && ` ${tr('subway.last')}`}<small>{t.no}</small></span>
                <i aria-hidden>🚇</i>
              </div>
            );
          })}
        </div>
      )}
      {view && !view.trains.length && <p className="muted">{tr('subway.ls.empty')}</p>}
      {view && (
        <button className="refresh" onClick={() => setTick(x => x + 1)}>
          {tr('subway.asOf', { time: new Date(view.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) })}
        </button>
      )}
      {view?.express && <p className="muted ls-note"><span className="ls-ex" aria-hidden>{tr('subway.ls.exMark')}</span> {tr('subway.ls.exNote')}{view.special && ` ${tr('subway.ls.specialNote')}`}</p>}
      <p className="muted ls-note">{tr('subway.ls.posNote')}</p>
    </Sheet>
  );
}
