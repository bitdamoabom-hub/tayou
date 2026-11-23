'use client';
// 📣 제보: one tap on what's happening, anonymous, gone in an hour or so. And the list of a place's reports (저도요, 신고).
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §2
import { useState } from 'react';
import { agoText, KINDS, kindsOf, type Mode, type ReportGroup } from '@/lib/community.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import Sheet from './Sheet.tsx';
import { track } from '@/lib/track.ts';

export type Target = { id: string; name: string };
type Props = { place: string; placeName: string; mode: Mode; targets: Target[]; target?: string | null; onClose: () => void; onSaved: () => void };

export default function ReportSheet({ place, placeName, mode, targets, target, onClose, onSaved }: Props) {
  const [tid, setTid] = useState<string | null>(target ?? targets[0]?.id ?? null);
  const [kind, setKind] = useState('');
  const [car, setCar] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = targets.find(x => x.id === tid) ?? null;

  async function send() {
    if (!kind) return setError('어떤 상황인지 골라 주세요.');
    setBusy(true); setError(null);
    const r = await fetch('/api/community/reports', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ place, placeName, targetId: t?.id ?? null, targetName: t?.name ?? null, kind, car: KINDS[kind].car && car ? car : null, note: note.trim() || null }),
    }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('제보는 로그인하고 남길 수 있어요');
    if (r?.ok) { track('report_create', { kind }); buzz(); return onSaved(); }
    setError((await r?.json().catch(() => null))?.error ?? '보내지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <Sheet label="지금 상황 제보" full onClose={onClose}>
      <h2>지금 상황 제보</h2>
      <div className="muted">{placeName} · 익명으로 보내져요</div>
      <div className="field">
        <label>{mode === 'bus' ? '어떤 버스요?' : '어느 방향이요?'}</label>
        <div className="seg rp-targets">
          {targets.map(x => <button key={x.id} aria-pressed={tid === x.id} onClick={() => setTid(x.id)}>{x.name}</button>)}
          {mode === 'bus' && <button aria-pressed={tid === null} onClick={() => setTid(null)}>정류장 전체</button>}
        </div>
      </div>
      <div className="field">
        <label>어땠나요?</label>
        <div className="rp-kinds">
          {kindsOf(mode).map(([k, v]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}><span aria-hidden="true">{v.emoji}</span>{v.label}</button>)}
        </div>
      </div>
      {kind && KINDS[kind].car && (
        <div className="field">
          <label htmlFor="rp-car">몇 번 칸이요? (선택)</label>
          <input id="rp-car" className="rp-input" value={car} onChange={e => setCar(e.target.value)} placeholder="예: 4-2" maxLength={4} inputMode="numeric" />
        </div>
      )}
      <div className="field">
        <label htmlFor="rp-note">한 줄 메모 (선택 · 60자)</label>
        <input id="rp-note" className="rp-input" value={note} onChange={e => setNote(e.target.value)} maxLength={60} placeholder="예: 뒷문 쪽은 조금 여유 있어요" />
      </div>
      <p className="muted" style={{ fontSize: 12 }}>1시간쯤 뒤 저절로 사라져요. 전화번호·링크는 쓸 수 없어요.</p>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={send} disabled={busy} style={{ flex: 2 }}>{busy ? '보내는 중…' : '익명으로 보내기'}</button>
      </div>
    </Sheet>
  );
}

/** A place's reports, one line per kind and target, with 저도요 and 신고. */
export function ReportList({ groups, onChange }: { groups: ReportGroup[]; onChange: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const now = Date.now();
  async function post(url: string, body?: object) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => null);
    if (r?.status === 401) { requestLogin('로그인하고 함께 확인해 주세요'); return false; }
    const d = await r?.json().catch(() => null);
    if (!r?.ok) { setMsg(d?.error ?? '보내지 못했어요.'); return false; }
    return true;
  }
  const vote = async (g: ReportGroup) => { if (await post(`/api/community/reports/${g.id}/vote`)) { buzz(); setMsg('저도요를 보냈어요'); onChange(); } };
  const flag = async (g: ReportGroup) => {
    if (!confirm('이 제보를 신고할까요? 거짓이거나 광고·욕설이면 신고해 주세요.')) return;
    if (await post('/api/community/flag', { type: 'report', id: g.id, reason: 'false' })) setMsg('신고했어요. 3명이 신고하면 숨겨져요.');
  };
  if (!groups.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>지난 1시간 동안 올라온 제보가 없어요.</p></div>;
  return (
    <>
      <div className="card rp-list">
        {groups.map(g => (
          <div className="rp-row" key={g.id}>
            {g.targetName ? <span className="rp-target">{g.targetName}</span> : <span className="rp-target all">정류장</span>}
            <div className="grow">
              <div className="t">{KINDS[g.kind]?.emoji} {KINDS[g.kind]?.label}{g.car ? ` · ${g.car}칸` : ''}</div>
              <div className="m">{[g.note, `${g.count}명`, agoText(Date.parse(g.at), now)].filter(Boolean).join(' · ')}</div>
            </div>
            <button className="pill tap-pill" onClick={() => vote(g)}>저도요</button>
            <button className="link-btn rp-flag" onClick={() => flag(g)} aria-label="신고">⋯</button>
          </div>
        ))}
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
    </>
  );
}
