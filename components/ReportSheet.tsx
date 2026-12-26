'use client';
// 📣 제보: one tap on what's happening, anonymous, gone in an hour or so. And the list of a place's reports
// (저도요, 신고; on my own 수정, 삭제).
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §2
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flag, MoreHorizontal } from 'lucide-react';
import { agoText, KINDS, kindsOf, myReportIn, parsePlace, reportLabel, type Mode, type MyReport, type ReportGroup } from '@/lib/community.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import Sheet from './Sheet.tsx';
import ConfirmSheet from './ConfirmSheet.tsx';
import DeleteSheet from './DeleteSheet.tsx';
import { track } from '@/lib/track.ts';

export type Target = { id: string; name: string };
type Props = { place: string; placeName: string; mode: Mode; targets: Target[]; target?: string | null;
  /** My report to change instead of sending a new one. */
  edit?: MyReport; onClose: () => void; onSaved: () => void };

export default function ReportSheet({ place, placeName, mode, targets, target, edit, onClose, onSaved }: Props) {
  const tr = useT();
  const [tid, setTid] = useState<string | null>(edit ? edit.targetId : target ?? targets[0]?.id ?? null);
  const [kind, setKind] = useState(edit?.kind ?? '');
  const [car, setCar] = useState(edit?.car ?? '');
  const [note, setNote] = useState(edit?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = targets.find(x => x.id === tid) ?? null;

  const title = tr(edit ? 'town.rs.editTitle' : 'town.rs.title');

  async function send() {
    if (!kind) return setError(tr('town.rs.pickKind'));
    setBusy(true); setError(null);
    const r = await fetch(`/api/community/reports${edit ? `/${edit.id}` : ''}`, {
      method: edit ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ place, placeName, targetId: t?.id ?? null, targetName: t?.name ?? null, kind, car: KINDS[kind].car && car ? car : null, note: note.trim() || null }),
    }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('login.why.report');
    if (r?.ok) { if (!edit) track('report_create', { kind }); buzz(); return onSaved(); }
    setError((await r?.json().catch(() => null))?.error ?? tr('town.rs.sendFail'));
  }

  return (
    <Sheet label={title} full onClose={onClose}>
      <h2>{title}</h2>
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
        <button className="btn" onClick={send} disabled={busy} style={{ flex: 2 }}>{tr(busy ? 'town.rs.sending' : edit ? 'town.rs.save' : 'town.rs.send')}</button>
      </div>
    </Sheet>
  );
}

const withOwn = (targets: Target[], r: MyReport) =>
  (r.targetId === null || targets.some(x => x.id === r.targetId) ? targets : [{ id: r.targetId, name: r.targetName ?? r.targetId }, ...targets]);

/** A place's reports, one line per kind and target, with 저도요 and 신고, or 수정 and 삭제 when one of them is mine.
 *  targets: the buses or directions 수정 can switch to (none = keep the report's own). */
export function ReportList({ groups, targets = [], onChange }: { groups: ReportGroup[]; targets?: Target[]; onChange: () => void }) {
  const t = useT();
  const [msg, setMsg] = useState<string | null>(null);
  const [mine, setMine] = useState<MyReport[] | null>(null); // null = not known yet: no buttons that could turn out wrong
  const [rev, setRev] = useState(0); // asks again after I changed one (its id stays)
  const [menu, setMenu] = useState<number | null>(null);
  const [act, setAct] = useState<{ type: 'edit' | 'delete'; report: MyReport } | null>(null);
  const [flagging, setFlagging] = useState<ReportGroup | null>(null); // the 신고 confirm sheet
  const now = Date.now();
  const ids = groups.flatMap(g => g.ids).join();
  useEffect(() => {
    if (!ids) return;
    let on = true;
    fetch('/api/community/reports').then(r => (r.ok ? r.json() : null)).catch(() => null).then(d => { if (on) setMine(m => d?.reports ?? m ?? []); });
    return () => { on = false; };
  }, [ids, rev]);
  function changed(text: string) { setAct(null); setMsg(text); setRev(n => n + 1); onChange(); }
  async function remove(id: number) {
    const r = await fetch(`/api/community/reports/${id}`, { method: 'DELETE' }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (r?.ok) return changed(t('town.rl.deleted'));
    setAct(null); setMsg(d?.error ?? t('town.pv.fail'));
  }
  async function post(url: string, body?: object) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => null);
    if (r?.status === 401) { requestLogin('login.why.confirm'); return false; }
    const d = await r?.json().catch(() => null);
    if (!r?.ok) { setMsg(d?.error ?? t('town.rl.sendFail')); return false; }
    return true;
  }
  const vote = async (g: ReportGroup) => { if (await post(`/api/community/reports/${g.id}/vote`)) { buzz(); setMsg(t('town.rl.voted')); onChange(); } };
  const flag = async (g: ReportGroup) => {
    if (await post('/api/community/flag', { type: 'report', id: g.id, reason: 'false' })) setMsg(t('town.rl.flagged'));
    setFlagging(null);
  };
  const note = msg && <p className="muted" role="status">{msg}</p>;
  if (!groups.length) return <><div className="card"><p className="muted" style={{ margin: 0 }}>{t('town.rl.empty')}</p></div>{note}</>;
  return (
    <>
      <div className="card rp-list">
        {groups.map(g => {
          const my = mine && myReportIn(g, mine);
          return (
          <div className="rp-row" key={g.id}>
            {g.targetName ? <span className="rp-target">{g.targetName}</span> : <span className="rp-target all">{t('town.rl.stop')}</span>}
            <div className="grow">
              <div className="t">{KINDS[g.kind]?.emoji} {reportLabel(g.kind, t)}{g.car ? ` · ${t('town.car', { car: g.car })}` : ''}</div>
              <div className="m">{[g.note, t('town.people', { n: g.count }), agoText(Date.parse(g.at), now, t)].filter(Boolean).join(' · ')}</div>
            </div>
            {my ? (
              <>
                <span className="rp-mine">{t('town.rl.mine')}</span>
                <span className="al-more">
                  <button className="link-btn rp-flag" onClick={() => setMenu(m => (m === g.id ? null : g.id))} aria-label={t('town.rl.more')} aria-expanded={menu === g.id}>⋯</button>
                  {menu === g.id && (
                    <span className="al-menu" role="menu">
                      <button role="menuitem" onClick={() => { setMenu(null); setAct({ type: 'edit', report: my }); }}>{t('alerts.edit')}</button>
                      <button role="menuitem" className="danger" onClick={() => { setMenu(null); setAct({ type: 'delete', report: my }); }}>{t('alerts.delete')}</button>
                    </span>
                  )}
                </span>
              </>
            ) : (
              <>
                <button className="pill tap-pill" disabled={!mine} onClick={() => vote(g)}>{t('town.rl.metoo')}</button>
                <button className="link-btn rp-flag" disabled={!mine} onClick={() => setFlagging(g)} aria-label={t('town.flag')}>⋯</button>
              </>
            )}
          </div>
          );
        })}
      </div>
      {note}
      {act && createPortal(act.type === 'delete'
        ? <DeleteSheet type="report" onDelete={() => remove(act.report.id)} onClose={() => setAct(null)} />
        : <ReportSheet place={act.report.place} placeName={act.report.placeName} mode={parsePlace(act.report.place)!.mode!} edit={act.report}
            targets={withOwn(targets, act.report)} onClose={() => setAct(null)} onSaved={() => changed(t('town.rl.edited'))} />, document.body)}
      {flagging && createPortal(<ConfirmSheet title={t('town.pv.flagIt')} lead={t('town.rl.flagConfirm')} icon={Flag} onGo={() => flag(flagging)} onClose={() => setFlagging(null)} />, document.body)}
    </>
  );
}
