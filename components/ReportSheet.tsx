'use client';
// 📣 제보: one tap on what's happening, anonymous, gone in an hour or so. And the list of a place's reports (저도요, 신고).
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §2
import { useState } from 'react';
import { agoText, KINDS, kindsOf, reportLabel, type Mode, type ReportGroup } from '@/lib/community.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import Sheet from './Sheet.tsx';
import { track } from '@/lib/track.ts';

export type Target = { id: string; name: string };
type Props = { place: string; placeName: string; mode: Mode; targets: Target[]; target?: string | null; onClose: () => void; onSaved: () => void };

export default function ReportSheet({ place, placeName, mode, targets, target, onClose, onSaved }: Props) {
  const tr = useT();
  const [tid, setTid] = useState<string | null>(target ?? targets[0]?.id ?? null);
  const [kind, setKind] = useState('');
  const [car, setCar] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = targets.find(x => x.id === tid) ?? null;

  async function send() {
    if (!kind) return setError(tr('town.rs.pickKind'));
    setBusy(true); setError(null);
    const r = await fetch('/api/community/reports', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ place, placeName, targetId: t?.id ?? null, targetName: t?.name ?? null, kind, car: KINDS[kind].car && car ? car : null, note: note.trim() || null }),
    }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('login.why.report');
    if (r?.ok) { track('report_create', { kind }); buzz(); return onSaved(); }
    setError((await r?.json().catch(() => null))?.error ?? tr('town.rs.sendFail'));
  }

  return (
    <Sheet label={tr('town.rs.title')} full onClose={onClose}>
      <h2>{tr('town.rs.title')}</h2>
      <div className="muted">{placeName} · {tr('town.rs.anon')}</div>
      <div className="field">
        <label>{tr(mode === 'bus' ? 'town.rs.whichBus' : 'town.rs.whichDir')}</label>
        <div className="seg rp-targets">
          {targets.map(x => <button key={x.id} aria-pressed={tid === x.id} onClick={() => setTid(x.id)}>{x.name}</button>)}
          {mode === 'bus' && <button aria-pressed={tid === null} onClick={() => setTid(null)}>{tr('town.rs.wholeStop')}</button>}
        </div>
      </div>
      <div className="field">
        <label>{tr('town.rs.how')}</label>
        <div className="rp-kinds">
          {kindsOf(mode).map(([k, v]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}><span aria-hidden="true">{v.emoji}</span>{reportLabel(k, tr)}</button>)}
        </div>
      </div>
      {kind && KINDS[kind].car && (
        <div className="field">
          <label htmlFor="rp-car">{tr('town.rs.car')}</label>
          <input id="rp-car" className="rp-input" value={car} onChange={e => setCar(e.target.value)} placeholder={tr('town.rs.carPh')} maxLength={4} inputMode="numeric" />
        </div>
      )}
      <div className="field">
        <label htmlFor="rp-note">{tr('town.rs.note')}</label>
        <input id="rp-note" className="rp-input" value={note} onChange={e => setNote(e.target.value)} maxLength={60} placeholder={tr('town.rs.notePh')} />
      </div>
      <p className="muted" style={{ fontSize: 12 }}>{tr('town.rs.foot')}</p>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>{tr('town.cancel')}</button>
        <button className="btn" onClick={send} disabled={busy} style={{ flex: 2 }}>{tr(busy ? 'town.rs.sending' : 'town.rs.send')}</button>
      </div>
    </Sheet>
  );
}

/** A place's reports, one line per kind and target, with 저도요 and 신고. */
export function ReportList({ groups, onChange }: { groups: ReportGroup[]; onChange: () => void }) {
  const t = useT();
  const [msg, setMsg] = useState<string | null>(null);
  const now = Date.now();
  async function post(url: string, body?: object) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => null);
    if (r?.status === 401) { requestLogin('login.why.confirm'); return false; }
    const d = await r?.json().catch(() => null);
    if (!r?.ok) { setMsg(d?.error ?? t('town.rl.sendFail')); return false; }
    return true;
  }
  const vote = async (g: ReportGroup) => { if (await post(`/api/community/reports/${g.id}/vote`)) { buzz(); setMsg(t('town.rl.voted')); onChange(); } };
  const flag = async (g: ReportGroup) => {
    if (!confirm(t('town.rl.flagConfirm'))) return;
    if (await post('/api/community/flag', { type: 'report', id: g.id, reason: 'false' })) setMsg(t('town.rl.flagged'));
  };
  if (!groups.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>{t('town.rl.empty')}</p></div>;
  return (
    <>
      <div className="card rp-list">
        {groups.map(g => (
          <div className="rp-row" key={g.id}>
            {g.targetName ? <span className="rp-target">{g.targetName}</span> : <span className="rp-target all">{t('town.rl.stop')}</span>}
            <div className="grow">
              <div className="t">{KINDS[g.kind]?.emoji} {reportLabel(g.kind, t)}{g.car ? ` · ${t('town.car', { car: g.car })}` : ''}</div>
              <div className="m">{[g.note, t('town.people', { n: g.count }), agoText(Date.parse(g.at), now, t)].filter(Boolean).join(' · ')}</div>
            </div>
            <button className="pill tap-pill" onClick={() => vote(g)}>{t('town.rl.metoo')}</button>
            <button className="link-btn rp-flag" onClick={() => flag(g)} aria-label={t('town.flag')}>⋯</button>
          </div>
        ))}
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
    </>
  );
}
