'use client';
// 판정해 줘 (시안 D): 근처 사람들이 꽂은 집을 한 장씩 — 나랑 안 맞음 · 안 가봄·찜 · 가봤는데 인정. 하루 3건.
import { useEffect, useState } from 'react';
import Sheet from './Sheet.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { NEEDS, walkMinutes, type HiddenGemPick, type Judgment } from '@/lib/food-tier.ts';
import type { LatLng } from '@/lib/geo.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

type Card = HiddenGemPick & { dist: number };
const NEED_COLOR = new Map(NEEDS.map(n => [n.id, n.color]));

export default function JudgeDeck({ at, onClose, onDone }: { at: LatLng | null; onClose: () => void; onDone?: (left: number) => void }) {
  const t = useT();
  const [cards, setCards] = useState<Card[] | null>(null);
  const [left, setLeft] = useState(0);
  const [i, setI] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<Key | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!at) return setCards([]);
    fetch(`/api/picks/judge-queue?at=${at.lng},${at.lat}`)
      .then(r => r.status === 401 ? (requestLogin('gem.login'), null) : r.ok ? r.json() : null)
      .then(d => { setCards(d?.cards ?? []); setLeft(d?.left ?? 0); }, () => setCards([]));
  }, [at]);

  const card = cards?.[i];
  useEffect(() => { // the first public note, if any
    setNote(null);
    if (!card) return;
    let alive = true;
    fetch(`/api/picks/${card.id}`).then(r => r.ok ? r.json() : null)
      .then(d => { if (alive) setNote(d?.notes?.[0]?.note ?? null); }, () => {});
    return () => { alive = false; };
  }, [card?.id]);

  async function act(kind: Judgment | 'later') {
    if (!card || busy) return;
    setBusy(true);
    const r = kind === 'later'
      ? await fetch(`/api/picks/${card.id}/bookmark`, { method: 'POST' }).catch(() => null)
      : await fetch(`/api/picks/${card.id}/judge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ verdict: kind }) }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('gem.login');
    if (!r?.ok) return;
    setResult(kind === 'agree' ? 'judge.doneAgree' : kind === 'nope' ? 'judge.doneNope' : 'judge.doneLater');
    setLeft(n => { onDone?.(n - 1); return n - 1; });
    setI(n => n + 1);
  }

  return (
    <Sheet label={t('judge.title')} onClose={onClose} full>
      <div className="jd">
        <div className="jd-h">
          <b>{t('judge.title')}</b>
          {cards !== null && <span className="jd-left">{t('judge.left', { n: Math.max(0, left) })}</span>}
        </div>
        <p className="muted">{t('judge.sub')}</p>
        <p className="jd-result" aria-live="polite">{result ? t(result) : ''}</p>

        {cards === null ? <div className="skeleton card-skel" /> : !card || left <= 0 ? (
          <div className="empty"><p>{t('judge.empty')}</p><button className="btn ghost" onClick={onClose}>{t('common.close')}</button></div>
        ) : (
          <article className="jd-card">
            <div className="jd-meta">
              <span>{[card.category, t('today.walk', { n: walkMinutes(card.dist) })].filter(Boolean).join(' · ')}</span>
              <span>{t('judge.people', { n: card.trust })}</span>
            </div>
            <h3 className="jd-name">{card.name}</h3>
            {card.needs.length > 0 && (
              <div className="gd-badges">
                {card.needs.map(id => <span key={id} className="need-badge" style={{ '--c': NEED_COLOR.get(id) } as React.CSSProperties}>{t(`need.${id}`)}</span>)}
              </div>
            )}
            {note && <p className="jd-note">“{note}”</p>}
            {card.againRate !== null && <p className="jd-again">{t('gem.again', { n: card.againRate })}</p>}
            <div className="jd-btns">
              <button className="btn ghost" disabled={busy} onClick={() => act('nope')}>{t('gem.nope')}</button>
              <button className="btn ghost" disabled={busy} onClick={() => act('later')}>{t('judge.later')}</button>
              <button className="btn" disabled={busy} onClick={() => act('agree')}>{t('gem.agree')}</button>
            </div>
          </article>
        )}
      </div>
    </Sheet>
  );
}
