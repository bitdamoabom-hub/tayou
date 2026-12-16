'use client';
import { useEffect, useMemo, useState } from 'react';
import { Compass, ExternalLink, Navigation, Search } from 'lucide-react';
import type { LatLng } from '@/lib/geo.ts';
import type { TerminalId } from '@/lib/travel/geo-zone.ts';
import { matchAirline } from '@/lib/travel/icn-data.ts';
import {
  anchorsFor,
  estimateAnchorFromGps,
  guideFromGate,
  type GateAnchorId,
  type WayfindTarget,
} from '@/lib/travel/icn-wayfinder.ts';
import { useT } from '@/lib/i18n/client.tsx';

export default function IndoorGateFinder({
  terminal,
  pos,
  accuracy,
  lateNight,
  savedAnchor,
  preferredTarget,
  onPickAnchor,
  onSwitchTerminal,
}: {
  terminal: TerminalId;
  pos: LatLng | null;
  accuracy: number | null;
  lateNight: boolean;
  savedAnchor: GateAnchorId | null;
  preferredTarget?: WayfindTarget;
  onPickAnchor: (id: GateAnchorId) => void;
  onSwitchTerminal: (t: TerminalId) => void;
}) {
  const t = useT();
  const anchors = anchorsFor(terminal);
  const gpsEst = useMemo(() => estimateAnchorFromGps(terminal, pos, accuracy), [terminal, pos, accuracy]);

  const defaultAnchor: GateAnchorId = useMemo(() => {
    if (savedAnchor && anchors.some(a => a.id === savedAnchor)) return savedAnchor;
    if (gpsEst) return gpsEst.anchor.id;
    return terminal === 'T1' ? 'T1_C' : 'T2_CENTER';
  }, [savedAnchor, gpsEst, anchors, terminal]);

  const [anchor, setAnchor] = useState<GateAnchorId>(defaultAnchor);
  useEffect(() => { setAnchor(defaultAnchor); }, [defaultAnchor]);

  const [target, setTarget] = useState<WayfindTarget>(preferredTarget ?? (lateNight ? 'bus_n6701' : 'arex_express'));
  useEffect(() => {
    if (preferredTarget) setTarget(preferredTarget);
  }, [preferredTarget]);

  const [airlineQ, setAirlineQ] = useState('');
  const matchedAirline = useMemo(() => matchAirline(airlineQ), [airlineQ]);

  const plan = useMemo(() => guideFromGate(terminal, anchor, target), [terminal, anchor, target]);
  const isGpsSource = !savedAnchor && gpsEst?.anchor.id === anchor;

  const targetList: { id: WayfindTarget; label: string }[] = lateNight
    ? [
        { id: 'bus_n6701', label: t('icn.wf.targetNight') },
        { id: 'taxi', label: t('icn.wf.targetTaxi') },
        { id: 'arex_allstop', label: t('icn.wf.targetArexA') },
      ]
    : [
        { id: 'arex_express', label: t('icn.wf.targetArexE') },
        { id: 'arex_allstop', label: t('icn.wf.targetArexA') },
        { id: 'bus_6001', label: t('icn.wf.targetBus') },
        { id: 'bus_6702', label: t('icn.wf.targetBus6702') },
        { id: 'taxi', label: t('icn.wf.targetTaxi') },
      ];

  const dirStep = plan.hallDirection === 'here'
    ? t('icn.wf.stepHere')
    : plan.hallDirection === 'lower_exit'
      ? t('icn.wf.stepLower')
      : t('icn.wf.stepHigher');

  const floorStep = plan.goDownToB1
    ? t('icn.wf.stepB1')
    : t('icn.wf.step1F', { exit: plan.useExit, platform: plan.finalPlatform });

  return (
    <section className="tr-card tr-wf" aria-label={t('icn.wf.title')}>
      <div className="tr-wf-head">
        <div>
          <h3 className="tr-wf-title"><Compass size={16} aria-hidden /> {t('icn.wf.title')}</h3>
          <p className="tr-wf-sub">{t('icn.wf.sub')}</p>
        </div>
        <span className={`pill${isGpsSource ? ' on' : ''}`}>
          {isGpsSource ? t('icn.wf.gpsAuto') : t('icn.wf.manual')}
        </span>
      </div>

      {/* Airline -> Terminal quick check (2026 Asiana OZ -> T2) */}
      <div className="tr-airline">
        <Search size={14} aria-hidden />
        <input
          type="text"
          value={airlineQ}
          onChange={e => setAirlineQ(e.target.value)}
          placeholder={t('icn.wf.airlinePh')}
          aria-label={t('icn.wf.airlinePh')}
        />
        {matchedAirline && (
          <button
            type="button"
            className="tr-airline-hit"
            onClick={() => onSwitchTerminal(matchedAirline.terminal)}
          >
            {t('icn.wf.airlineMatch', { name: matchedAirline.name, code: matchedAirline.code, term: matchedAirline.terminal })}
          </button>
        )}
      </div>

      {/* Layer 2: 1-tap Arrival Hall / Exit anchor strip */}
      <div className="tr-chips" role="group" aria-label={t('icn.wf.sub')}>
        {anchors.map(a => (
          <button
            key={a.id}
            type="button"
            className={`tr-chip${anchor === a.id ? ' on' : ''}`}
            aria-pressed={anchor === a.id}
            onClick={() => { setAnchor(a.id); onPickAnchor(a.id); }}
          >
            <b>{a.hall}</b> <span>({a.exits})</span>
          </button>
        ))}
      </div>

      {/* Target transport chips */}
      <div className="tr-chips tr-chips-sm" role="group">
        {targetList.map(item => (
          <button
            key={item.id}
            type="button"
            className={`tr-chip sm${target === item.id ? ' on' : ''}`}
            aria-pressed={target === item.id}
            onClick={() => setTarget(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Visual 1D terminal corridor progress bar */}
      <div className="tr-bar-wrap" aria-hidden>
        <div className="tr-bar-labels">
          <span>1 (E)</span>
          <span>{terminal === 'T1' ? '6–8' : '4–5'}</span>
          <span>{terminal === 'T1' ? '14 (W)' : '10 (W)'}</span>
        </div>
        <div className="tr-bar-track">
          <div
            className="tr-bar-seg"
            style={{
              left: `${Math.min(plan.fromPct, plan.destPct)}%`,
              width: `${Math.max(6, Math.abs(plan.destPct - plan.fromPct))}%`,
            }}
          />
          <span className="tr-bar-you" style={{ left: `${plan.fromPct}%` }} />
          <span className="tr-bar-dest" style={{ left: `${plan.destPct}%` }} />
        </div>
      </div>

      {/* Exact door & floor instructions */}
      <div className="tr-wf-result">
        <div className="tr-wf-banner">
          <div>
            <span className="tr-wf-door"><Navigation size={14} aria-hidden /> {t('icn.wf.exitDoor', { exit: plan.useExit })}</span>
            <strong>{plan.finalPlatform}</strong>
          </div>
          <span className="tr-wf-dist">{t('icn.wf.walkSummary', { m: plan.walkM, min: plan.walkMin })}</span>
        </div>
        <ol className="tr-wf-steps">
          <li>{dirStep}</li>
          <li>{floorStep}</li>
          <li>{t('icn.wf.ticket', { hint: plan.ticketHint })}</li>
        </ol>
        <a className="tr-wf-naver" href={plan.naverUrl} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={14} aria-hidden /> {t('icn.wf.naverIndoor')}
        </a>
      </div>
    </section>
  );
}
