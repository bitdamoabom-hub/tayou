'use client';
// Realistic North-Up 2D architectural indoor floorplan for Incheon Airport T1 & T2 (1F Arrivals + B1 Transit Center).
// Styled after official Incheon Airport terminal diagrams (curved crescent T1 + swept-wing T2 + oval B1 Transit Dome).
// Tap any Arrival Hall (F..A) to move your location; tap any Transit/SIM/ATM/Store pin to draw a curved route & details.
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Maximize2, Navigation } from 'lucide-react';
import type { TerminalId } from '@/lib/travel/geo-zone.ts';
import type { GateAnchorId, WayfindTarget } from '@/lib/travel/icn-wayfinder.ts';
import {
  buildMapRoute,
  terminalMapSpec,
  type AirportFloor,
  type AirportPoiId,
  type MapPoiCategory,
  type TerminalPoi,
} from '@/lib/travel/icn-map-data.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';
import Sheet from '../Sheet.tsx';

function poiLabelKey(id: AirportPoiId): Key {
  return `icn.map.poi.${id}` as Key;
}

function poiTipKey(id: AirportPoiId, terminal: TerminalId): Key {
  if (id === 'arex_express') return 'icn.how.pay.arex_express';
  if (id === 'arex_allstop') return 'icn.how.pay.arex_allstop';
  if (id === 'taxi') return 'icn.how.pay.taxi';
  if (id === 'bus_6001' || id === 'bus_6702' || id === 'bus_n6701') {
    return terminal === 'T1' ? 'icn.how.pay.bus_T1' : 'icn.how.pay.bus_T2';
  }
  if (id === 'sim') return 'icn.ess.sim.s';
  if (id === 'atm') return 'icn.ess.atm.s';
  if (id === 'card') return 'icn.cardSpot.body';
  if (id === 'store') return 'icn.ess.store.s';
  if (id === 'bag') return 'icn.ess.bag.s';
  return 'icn.nightRestNote';
}

function isWayfindTarget(id: AirportPoiId): id is WayfindTarget {
  return id === 'arex_express' || id === 'arex_allstop' || id === 'bus_6001' || id === 'bus_6702' || id === 'bus_n6701' || id === 'taxi';
}

export default function AirportTerminalMap({
  terminal,
  anchor,
  selectedPoi,
  lateNight = false,
  onPickAnchor,
  onSelectPoi,
  onCompareCards,
  compact = false,
}: {
  terminal: TerminalId;
  anchor: GateAnchorId;
  selectedPoi: AirportPoiId;
  lateNight?: boolean;
  onPickAnchor: (id: GateAnchorId) => void;
  onSelectPoi: (id: AirportPoiId) => void;
  onCompareCards?: () => void;
  compact?: boolean;
}) {
  const t = useT();
  const spec = useMemo(() => terminalMapSpec(terminal), [terminal]);
  const activePoiObj = useMemo(() => spec.pois.find(p => p.id === selectedPoi) ?? spec.pois[0], [spec, selectedPoi]);

  const [floor, setFloor] = useState<AirportFloor>(activePoiObj.floor);
  const [filter, setFilter] = useState<'all' | MapPoiCategory>('all');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setFloor(activePoiObj.floor);
  }, [activePoiObj.id, activePoiObj.floor, terminal]);

  const route = useMemo(
    () => buildMapRoute(terminal, anchor, selectedPoi, floor),
    [terminal, anchor, selectedPoi, floor],
  );

  const visiblePois: readonly TerminalPoi[] = useMemo(
    () => spec.pois.filter(p => {
      if (p.floor !== floor) return false;
      // Show night-only N6701 pin in late-night mode (or when explicitly selected), and daytime 6702 in day mode so 3B/Gate 18 never collide!
      if (p.id === 'bus_n6701' && !lateNight && selectedPoi !== 'bus_n6701') return false;
      if (p.id === 'bus_6702' && lateNight && selectedPoi !== 'bus_6702') return false;
      return filter === 'all' || p.category === filter || p.id === selectedPoi;
    }),
    [spec, floor, filter, selectedPoi, lateNight],
  );

  const otherFloorPoi = route.poi.floor !== floor;

  const renderT1Floor1F = () => (
    <>
      {/* Subtle Background Boarding Concourse Piers (iconic T1 bird-wing silhouette!) */}
      <g className="tr-tmap-pier">
        {/* West & East northern boarding fingers */}
        <path d="M185,110 L146,32 Q144,24 156,22 L176,20 Q186,20 190,30 L226,104 Z" />
        <path d="M455,110 L494,32 Q496,24 484,22 L464,20 Q454,20 450,30 L414,104 Z" />
        {/* Outer left & right wing tips */}
        <path d="M88,164 L22,202 Q14,208 20,218 L34,234 Q42,240 52,234 L106,206 Z" />
        <path d="M552,164 L618,202 Q626,208 620,218 L606,234 Q598,240 588,234 L534,206 Z" />
        {/* Subtle aircraft gate stubs along piers */}
        <line x1="150" y1="54" x2="128" y2="50" /><line x1="160" y1="74" x2="138" y2="70" />
        <line x1="490" y1="54" x2="512" y2="50" /><line x1="480" y1="74" x2="502" y2="70" />
      </g>

      {/* 3D Extruded Shadow under Main Crescent Terminal */}
      <path
        d="M78,194 Q320,104 562,194 L584,264 Q320,180 56,264 Z"
        className="tr-tmap-extrude"
      />

      {/* Restricted Baggage Claim Arc (Upper warm-sand zone matching official diagram) */}
      <path
        d="M84,178 Q320,92 556,178 L568,218 Q320,136 72,218 Z"
        className="tr-tmap-baggage"
      />
      {/* Stylized Yellow Baggage Carousels inside Restricted Zone */}
      {[128, 178, 232, 286, 354, 408, 462, 512].map(bx => {
        const u = (bx - 320) / 250;
        const by = Math.round(134 + 40 * u * u);
        return <rect key={bx} x={bx - 11} y={by - 3.5} width="22" height="7" rx="3.5" className="tr-tmap-belt" />;
      })}
      <text x="320" y="108" textAnchor="middle" className="tr-tmap-zone-lbl">{t('icn.map.zoneCustoms')}</text>

      {/* Public 1F Arrivals Crescent Hall (Bright marble indoor concourse) */}
      <path
        d="M72,216 Q320,134 568,216 L582,258 Q320,178 58,258 Z"
        className="tr-tmap-hall"
      />
      {/* Subtle Indoor Curved Walking Path Guide Line */}
      <path d="M84,236 Q320,156 556,236" fill="none" className="tr-tmap-hall-guide" />

      {/* Curved Asphalt Curbside Roadway + Center Dashed Lane */}
      <path
        d="M46,270 Q320,188 594,270 L608,314 Q320,232 32,314 Z"
        className="tr-tmap-road"
      />
      <path d="M40,292 Q320,210 600,292" fill="none" className="tr-tmap-lane" strokeDasharray="10 8" />

      {/* Zebra Crosswalk Stripes across the curved road */}
      {[146, 236, 320, 404, 474].map(cx => {
        const u = (cx - 320) / 250;
        const cy = Math.round(256 + 48 * u * u);
        return (
          <g key={cx} transform={`translate(${cx}, ${cy})`}>
            <rect x="-8" y="-2" width="16" height="3" rx="1" className="tr-tmap-zebra" />
            <rect x="-8" y="4" width="16" height="3" rx="1" className="tr-tmap-zebra" />
            <rect x="-8" y="10" width="16" height="3" rx="1" className="tr-tmap-zebra" />
          </g>
        );
      })}

      {/* Outer Curved Bus / Taxi Platform Island */}
      <path
        d="M32,316 Q320,234 608,316 L614,344 Q320,264 26,344 Z"
        className="tr-tmap-curb"
      />
      <text x="116" y="346" textAnchor="start" className="tr-tmap-road-lbl">{t('icn.map.zoneOutside')}</text>

      {/* Subtle South Preview of B1 Transportation Center Glass Dome */}
      <path d="M236,378 Q320,336 404,378 Z" className="tr-tmap-dome-hint" />

      {/* Central Skybridge / B1 Escalator Connector (between Exits 7 & 8) */}
      <g
        role="button"
        tabIndex={0}
        className="tr-tmap-hub"
        transform={`translate(${spec.hub1F.x}, ${spec.hub1F.y})`}
        onClick={() => setFloor('B1')}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFloor('B1'); } }}
        aria-label={t('icn.map.goB1')}
      >
        <rect x="-56" y="-14" width="112" height="28" rx="14" className={`tr-tmap-hub-bg${route.needsB1 ? ' pulse' : ''}`} />
        <text x="0" y="4" textAnchor="middle" className="tr-tmap-hub-txt">⬇ {t('icn.map.b1Esc')}</text>
      </g>
    </>
  );

  const renderT2Floor1F = () => (
    <>
      {/* Symmetric Modern H-Wing Boarding Piers (real T2 silhouette!) */}
      <g className="tr-tmap-pier">
        <path d="M138,128 L108,28 Q106,20 118,20 L144,20 Q152,20 156,28 L184,122 Z" />
        <path d="M502,128 L532,28 Q534,20 522,20 L496,20 Q488,20 484,28 L456,122 Z" />
        <path d="M72,150 L24,186 Q18,192 24,202 L40,218 Q48,224 58,218 L92,196 Z" />
        <path d="M568,150 L616,186 Q622,192 616,202 L600,218 Q592,224 582,218 L548,196 Z" />
      </g>

      {/* 3D Extruded Shadow under T2 Swept-Wing Building */}
      <path d="M72,148 Q320,122 568,148 L582,262 Q320,240 58,262 Z" className="tr-tmap-extrude" />

      {/* Restricted Baggage Claim Band */}
      <path d="M76,136 Q320,114 564,136 L572,188 Q320,168 68,188 Z" className="tr-tmap-baggage" />
      {[138, 198, 258, 382, 442, 502].map(bx => (
        <rect key={bx} x={bx - 13} y={146} width="26" height="7" rx="3.5" className="tr-tmap-belt" />
      ))}
      <text x="320" y="110" textAnchor="middle" className="tr-tmap-zone-lbl">{t('icn.map.zoneCustoms')}</text>

      {/* Public 1F Arrivals Great Hall */}
      <path d="M68,186 Q320,166 572,186 L580,256 Q320,236 60,256 Z" className="tr-tmap-hall" />
      <path d="M84,218 Q320,200 556,218" fill="none" className="tr-tmap-hall-guide" />

      {/* Curbside Roadway + Crosswalks (T2 Taxi Curb) */}
      <path d="M48,266 Q320,246 592,266 L602,312 Q320,292 38,312 Z" className="tr-tmap-road" />
      <path d="M44,289 Q320,269 596,289" fill="none" className="tr-tmap-lane" strokeDasharray="10 8" />
      {[160, 248, 320, 404, 486].map(cx => (
        <g key={cx} transform={`translate(${cx}, 272)`}>
          <rect x="-8" y="-2" width="16" height="3" rx="1" className="tr-tmap-zebra" />
          <rect x="-8" y="4" width="16" height="3" rx="1" className="tr-tmap-zebra" />
          <rect x="-8" y="10" width="16" height="3" rx="1" className="tr-tmap-zebra" />
        </g>
      ))}
      <path d="M38,314 Q320,294 602,314 L608,342 Q320,322 32,342 Z" className="tr-tmap-curb" />
      <text x="580" y="336" textAnchor="end" className="tr-tmap-road-lbl">{t('icn.map.zoneOutside')}</text>

      {/* Central Great Hall B1 Escalator Atrium (AREX + Indoor Bus Terminal!) */}
      <g
        role="button"
        tabIndex={0}
        className="tr-tmap-hub"
        transform={`translate(${spec.hub1F.x}, ${spec.hub1F.y})`}
        onClick={() => setFloor('B1')}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFloor('B1'); } }}
        aria-label={t('icn.map.goB1')}
      >
        <rect x="-64" y="-14" width="128" height="28" rx="14" className={`tr-tmap-hub-bg${route.needsB1 ? ' pulse' : ''}`} />
        <text x="0" y="4" textAnchor="middle" className="tr-tmap-hub-txt">⬇ {t('icn.map.b1Esc')}</text>
      </g>
    </>
  );

  const renderFloorB1 = () => (
    <>
      {/* Moving-Walkway Tunnel from 1F Arrivals (North) */}
      <rect x="276" y="12" width="88" height="92" rx="12" className="tr-tmap-tunnel" />
      <line x1="304" y1="22" x2="304" y2="88" className="tr-tmap-lane" strokeDasharray="5 5" />
      <line x1="336" y1="22" x2="336" y2="88" className="tr-tmap-lane" strokeDasharray="5 5" />

      {/* Iconic Oval / Curved Glass-Roof Transportation Center Great Hall */}
      <path
        d="M54,142 Q320,44 586,142 L604,242 Q320,362 36,242 Z"
        className="tr-tmap-extrude"
      />
      <path
        d="M58,136 Q320,40 582,136 L598,236 Q320,352 42,236 Z"
        className="tr-tmap-b1"
      />
      {/* Architectural Glass Skylight Ribs */}
      <g className="tr-tmap-ribs">
        <path d="M124,116 Q320,66 516,116" fill="none" />
        <path d="M84,186 Q320,152 556,186" fill="none" />
      </g>

      {/* Upper B1 Zone: T2 Indoor Bus Terminal Bays vs T1 Concourse / Rest Lounge */}
      {terminal === 'T2' ? (
        <>
          <path d="M92,126 Q320,58 548,126 L532,156 Q320,104 108,156 Z" className="tr-tmap-b1-bus" />
          <text x="320" y="76" textAnchor="middle" className="tr-tmap-zone-lbl">{t('icn.map.zoneBusB1')}</text>
        </>
      ) : (
        <>
          <text x="320" y="74" textAnchor="middle" className="tr-tmap-zone-lbl">{t('icn.map.zoneWalkB1')}</text>
        </>
      )}

      {/* Lower B1 Zone: AREX Railway Station (Orange Express Track + Blue All-Stop Track!) */}
      <path d="M68,236 Q320,210 572,236 L556,314 Q320,356 84,314 Z" className="tr-tmap-arex-zone" />
      <text x="320" y="346" textAnchor="middle" className="tr-tmap-zone-lbl">{t('icn.map.zoneArexB1')}</text>
      {/* Orange Express Track (West/Left) & Blue All-Stop Track (East/Right) */}
      <line x1="94" y1="316" x2="306" y2="316" stroke="#f26522" strokeWidth="5" strokeLinecap="round" opacity="0.82" />
      <line x1="334" y1="316" x2="546" y2="316" stroke="#0090D2" strokeWidth="5" strokeLinecap="round" opacity="0.82" />

      {/* Central 1F Escalator Landing Hub */}
      <g
        role="button"
        tabIndex={0}
        className="tr-tmap-hub"
        transform={`translate(${spec.hubB1.x}, ${spec.hubB1.y})`}
        onClick={() => setFloor('1F')}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFloor('1F'); } }}
        aria-label={t('icn.map.go1F')}
      >
        <rect x="-70" y="-14" width="140" height="28" rx="14" className="tr-tmap-hub-bg" />
        <text x="0" y="4" textAnchor="middle" className="tr-tmap-hub-txt">⬆ {t('icn.map.from1F')}</text>
      </g>
    </>
  );

  const renderSvg = (large: boolean) => (
    <div className={`tr-tmap-frame${large ? ' large' : ''}`}>
      <svg
        viewBox={`0 0 ${spec.width} ${spec.height}`}
        className="tr-tmap-svg"
        role="img"
        aria-label={t('icn.map.aria', { term: terminal, floor })}
      >
        <defs>
          <marker id={`arr-${terminal}-${large ? 'l' : 's'}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1 L 9 5 L 1 9 z" fill="var(--accent)" />
          </marker>
        </defs>

        {/* Soft architectural blueprint canvas background */}
        <rect x="0" y="0" width={spec.width} height={spec.height} className="tr-tmap-canvas" />

        {/* Terminal Badge + Compass (West <- -> East, North-Up matching real airport maps!) */}
        <g transform="translate(18, 22)" opacity="0.85">
          <rect x="0" y="-12" width="84" height="22" rx="7" className="tr-tmap-tag-bg" />
          <text x="42" y="3" textAnchor="middle" className="tr-tmap-tag-txt">ICN {terminal} · {floor}</text>
        </g>
        <g transform="translate(596, 22)" opacity="0.72">
          <text x="0" y="-2" textAnchor="middle" className="tr-tmap-compass">N ▲</text>
          <text x="0" y="10" textAnchor="middle" className="tr-tmap-compass-sub">W · E</text>
        </g>

        {/* Architectural Floorplan */}
        {floor === '1F'
          ? (terminal === 'T1' ? renderT1Floor1F() : renderT2Floor1F())
          : renderFloorB1()}

        {/* Exit Door Number Badges along the 1F curved facade (14..1 for T1, 10..1 for T2) */}
        {floor === '1F' && spec.exitTicks.map(tk => (
          <g key={tk.n} transform={`translate(${tk.x}, ${tk.y})`}>
            <rect x="-10.5" y="-8" width="21" height="16" rx="5" className="tr-tmap-exit-pill" />
            <text x="0" y="3.5" textAnchor="middle" className="tr-tmap-exit-txt">{tk.n}</text>
          </g>
        ))}

        {/* Curved Animated Walking Path (with crisp halo so it pops over roads & marble!) */}
        {route.svgPath && (
          <>
            <path d={route.svgPath} fill="none" className="tr-tmap-route-halo" />
            <path
              d={route.svgPath}
              fill="none"
              className="tr-tmap-route"
              markerEnd={`url(#arr-${terminal}-${large ? 'l' : 's'})`}
            />
          </>
        )}

        {/* Touchable Arrival Hall Anchor Badges on 1F (official emerald green A-F signage -> pulsing blue when selected!) */}
        {floor === '1F' && spec.anchors.map(a => {
          const isMe = a.id === anchor;
          const bw = a.hall.length > 2 ? 70 : 54;
          return (
            <g
              key={a.id}
              role="button"
              tabIndex={0}
              transform={`translate(${a.x}, ${a.y})`}
              className={`tr-tmap-anchor${isMe ? ' me' : ''}`}
              onClick={() => onPickAnchor(a.id)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPickAnchor(a.id); } }}
              aria-label={`${a.hall} (${a.exits})`}
            >
              {isMe && <circle r="24" className="tr-tmap-me-ring" />}
              <rect x={-bw / 2} y="-14" width={bw} height="28" rx="9" className="tr-tmap-anchor-bg" />
              <text x="0" y="-1" textAnchor="middle" className="tr-tmap-anchor-hall">{isMe ? `📍 ${a.hall}` : a.hall}</text>
              <text x="0" y="10" textAnchor="middle" className="tr-tmap-anchor-ex">{a.exits}</text>
            </g>
          );
        })}

        {/* Touchable Facility & Boarding POI Pins */}
        {visiblePois.map(p => {
          const isSel = p.id === selectedPoi;
          const label = t(poiLabelKey(p.id));
          const w = Math.min(108, Math.max(58, label.length * 9 + 14));
          return (
            <g
              key={p.id}
              role="button"
              tabIndex={0}
              transform={`translate(${p.x}, ${p.y})`}
              className={`tr-tmap-poi${isSel ? ' sel' : ''}`}
              onClick={() => onSelectPoi(p.id)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectPoi(p.id); } }}
              aria-label={label}
            >
              {isSel && <circle r="25" fill={p.color} opacity="0.24" />}
              <circle r={isSel ? 17 : 13.5} fill={p.color} stroke="#fff" strokeWidth={isSel ? 3 : 2.2} />
              <text x="0" y="5" textAnchor="middle" fontSize={isSel ? 14 : 11.5}>{p.icon}</text>
              <rect
                x={-w / 2}
                y={isSel ? 19 : 16}
                width={w}
                height="16"
                rx="6"
                className={`tr-tmap-poi-lblbg${isSel ? ' sel' : ''}`}
              />
              <text x="0" y={isSel ? 30.5 : 27.5} textAnchor="middle" className={`tr-tmap-poi-lbl${isSel ? ' sel' : ''}`}>
                {label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );

  const mapContent = (large: boolean) => (
    <div className="tr-tmap">
      <div className="tr-tmap-bar">
        <div className="tr-tmap-floors" role="tablist" aria-label={t('icn.map.floorLabel')}>
          <button
            type="button"
            role="tab"
            className={floor === '1F' ? 'on' : ''}
            aria-selected={floor === '1F'}
            onClick={() => setFloor('1F')}
          >
            {t('icn.map.floor1F')}
          </button>
          <button
            type="button"
            role="tab"
            className={floor === 'B1' ? 'on' : ''}
            aria-selected={floor === 'B1'}
            onClick={() => setFloor('B1')}
          >
            {t('icn.map.floorB1')}
          </button>
        </div>

        <div className="tr-tmap-actions">
          {!large && !compact && (
            <button type="button" className="tr-tmap-exp" onClick={() => setExpanded(true)}>
              <Maximize2 size={13} aria-hidden /> {t('icn.map.expand')}
            </button>
          )}
        </div>
      </div>

      <div className="tr-chips tr-chips-sm" role="group" aria-label={t('icn.map.filterLabel')}>
        {([
          ['all', 'icn.map.catAll'],
          ['transit', 'icn.map.catTransit'],
          ['service', 'icn.map.catService'],
        ] as const).map(([val, key]) => (
          <button
            key={val}
            type="button"
            className={`tr-chip sm${filter === val ? ' on' : ''}`}
            aria-pressed={filter === val}
            onClick={() => setFilter(val)}
          >
            {t(key)}
          </button>
        ))}
      </div>

      <div className="tr-tmap-hint">{t('icn.map.tapHint')}</div>

      {renderSvg(large)}

      <div className="tr-tmap-detail">
        <div className="tr-tmap-detail-top">
          <span className="tr-tmap-detail-ico" style={{ background: route.poi.color }}>{route.poi.icon}</span>
          <div className="grow">
            <b>{t(poiLabelKey(route.poi.id))} · {route.poi.floor} ({route.poi.exitLabel})</b>
            <span className="muted">
              <Navigation size={11} aria-hidden style={{ verticalAlign: '-1px', marginRight: 3 }} />
              {t('icn.wf.walkSummary', { m: route.walkM, min: route.walkMin })}
            </span>
          </div>
          {otherFloorPoi && (
            <button
              type="button"
              className="btn tr-tmap-jump"
              onClick={() => setFloor(route.poi.floor)}
            >
              {route.poi.floor === 'B1' ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden />}
              {route.poi.floor}
            </button>
          )}
        </div>
        <p className="tr-tmap-detail-tip">{t(poiTipKey(route.poi.id, terminal))}</p>
        {!isWayfindTarget(route.poi.id) && (
          <div className="tr-tmap-detail-links">
            {route.poi.id === 'card' && onCompareCards && (
              <button type="button" className="tr-bus-live-link" onClick={() => { setExpanded(false); onCompareCards(); }}>
                💳 {t('icn.cardSpot.cmpBtn')} ›
              </button>
            )}
            <a className="tr-wf-naver" href={route.naverUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={13} aria-hidden /> {t('icn.wf.naverIndoor')}
            </a>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {mapContent(false)}
      {expanded && (
        <Sheet label={t('icn.map.aria', { term: terminal, floor })} onClose={() => setExpanded(false)} full>
          <h2>🗺️ {terminal} · {t('icn.map.title')}</h2>
          {mapContent(true)}
        </Sheet>
      )}
    </>
  );
}
