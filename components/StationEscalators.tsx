'use client';
// Station escalators (국토교통부 전국 도시광역철도 역사 에스컬레이터 현황 + OSM exit coords):
// exit chips first (tapping opens them on the map), platform & transfer escalators expandable below.
import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, Map as MapIcon } from 'lucide-react';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName, stationName } from '@/lib/station-names.ts';
import { LINES } from '@/lib/subway.ts';
import { escArrow } from '@/lib/map-view.ts';
import type { InsideEscalator, StationEscalators as EscalatorData } from '@/lib/escalators.ts';

const same = (a: string, b?: string) => !!b && a.replace(/선$/, '') === b.replace(/선$/, '');
const lineColor = (name: string) => Object.values(LINES).find(l => l.name === name)?.color ?? 'var(--c-subway)';
const KIND_KEY = {
  platform: 'subway.esc.kind.platform',
  transfer: 'subway.esc.kind.transfer',
  exit_way: 'subway.esc.kind.exitWay',
  concourse: 'subway.esc.kind.concourse',
} as const;

export default function StationEscalators({ data, station, line }: { data: EscalatorData; station: string; line?: string }) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(data.exits.length === 0);

  if (!data.exits.length && !data.inside.length) return null;

  const hasGeo = data.exits.some(e => e.lat != null && e.lng != null);
  const exitLines = [...new Set(data.exits.map(e => e.line))];
  const hasUpOnly = data.exits.some(e => e.dir === 'up');
  const hasDownOnly = data.exits.some(e => e.dir === 'down');
  const insideSorted = [...data.inside].sort((a, b) => Number(same(b.line, line)) - Number(same(a.line, line)));
  const insideLines = new Set(insideSorted.map(x => x.line));

  const insideDetail = (row: InsideEscalator) => {
    if (row.doors?.length) {
      return row.doors.map(d => `${t('alerts.toward', { name: stationName(d.toward, lang) })} ${d.door}`).join(' · ');
    }
    if (row.toLine) return t('subway.esc.toLine', { line: lineName(row.toLine, lang) });
    if (row.exit) return t('subway.esc.exitWay', { n: row.exit });
    return null;
  };

  return (
    <section className="card toilets esc-card" aria-label={t('subway.esc.title')}>
      <div className="esc-head">
        <div className="toilets-h">
          {t('subway.esc.title')}
          {data.exits.length > 0 && <span className="esc-count">{t('subway.esc.exitCount', { n: data.exits.length })}</span>}
        </div>
        {hasGeo ? (
          <Link className="link-btn esc-map-link" href={`/map?station=${encodeURIComponent(station)}`}>
            <MapIcon size={14} aria-hidden /> {t('subway.esc.mapView')}
          </Link>
        ) : data.exits.length === 0 ? (
          <span className="pill">{t('subway.esc.insideOnly')}</span>
        ) : null}
      </div>

      {data.exits.length > 0 ? (
        <>
          <div className="esc-chips">
            {data.exits.map(ex => {
              const one = ex.dir !== 'both';
              const body = (
                <>
                  <i className="esc-dot" style={{ background: lineColor(ex.line) }} />
                  <span>{t('subway.esc.exitShort', { n: ex.no })}</span>
                  <b className="esc-arr">{ex.dir === 'both' ? escArrow(ex.dir) : t(ex.dir === 'up' ? 'subway.esc.upShort' : 'subway.esc.downShort')}</b>
                </>
              );
              return ex.lat != null && ex.lng != null ? (
                <Link key={ex.no} className={`esc-chip${one ? ' one' : ''}`}
                  href={`/map?station=${encodeURIComponent(station)}&exit=${encodeURIComponent(ex.no)}`}>
                  {body}
                </Link>
              ) : (
                <span key={ex.no} className={`esc-chip${one ? ' one' : ''}`}>{body}</span>
              );
            })}
          </div>
          <div className="esc-legend">
            {exitLines.length > 1 && exitLines.map(ln => (
              <span key={ln} className="esc-leg-item">
                <i className="esc-dot" style={{ background: lineColor(ln) }} />{lineName(ln, lang)}
              </span>
            ))}
            <span>{t('subway.esc.legendBoth')}</span>
            {hasUpOnly && <span className="esc-warn">{t('subway.esc.legendUp')}</span>}
            {hasDownOnly && <span className="esc-warn">{t('subway.esc.legendDown')}</span>}
          </div>
        </>
      ) : (
        <div className="esc-empty">
          <b>{t('subway.esc.noExit')}</b>
          <span className="muted">{t('subway.esc.noExitSub')}</span>
        </div>
      )}

      {insideSorted.length > 0 && (
        <div className="esc-inside">
          <button type="button" className="link-btn esc-toggle" onClick={() => setOpen(v => !v)} aria-expanded={open}>
            <span>{t(open ? 'subway.esc.insideHide' : 'subway.esc.insideShow', { n: insideSorted.length })}</span>
            {open ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
          </button>
          {open && (
            <div className="esc-rows">
              {insideSorted.map((row, i) => {
                const detail = insideDetail(row);
                const floors = row.from && row.to && row.from !== row.to ? `${row.from}↔${row.to}` : row.from || row.to;
                return (
                  <div className="toilet" key={i}>
                    {floors && <span className="pill esc-fl">{floors}</span>}
                    <div className="toilet-main">
                      <b>
                        <i className="esc-dot" style={{ background: lineColor(row.line) }} />{' '}
                        {t(KIND_KEY[row.kind])}
                        {insideLines.size > 1 && ` · ${lineName(row.line, lang)}`}
                        {' '}
                        <span className={`esc-dir-inline${row.dir !== 'both' ? ' one' : ''}`}>
                          {row.dir === 'both' ? escArrow(row.dir) : t(row.dir === 'up' ? 'subway.esc.upShort' : 'subway.esc.downShort')}
                        </span>
                      </b>
                      {detail && <span className="muted">{detail}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="toilets-src">{t('subway.esc.source')}</div>
    </section>
  );
}
