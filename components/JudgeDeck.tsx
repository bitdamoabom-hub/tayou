'use client';
// 판정해 줘 (시안 D 카드 더미): 근처 사람들이 꽂은 집을 한 장씩 — 나랑 안 맞음 · 안 가봄·찜 · 가봤는데 인정. 하루 3건.
import { useEffect, useState } from 'react';
import { Bookmark, Check, X } from 'lucide-react';
import Sheet from './Sheet.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { walkMinutes, type HiddenGemPick, type Judgment, type PickNoteRow } from '@/lib/food-tier.ts';
import type { LatLng } from '@/lib/geo.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

type Card = HiddenGemPick & { dist: number };

export default function JudgeDeck({ at, onClose, onDone }: { at: LatLng | null; onClose: () => void; onDone?: (left: number) => void }) {
  const t = useT();
  const [cards, setCards] = useState<Card[] | null>(null);
  const [left, setLeft] = useState(0);
  const [i, setI] = useState(0);
  const [note, setNote] = useState<PickNoteRow | null>(null);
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
      .then(d => { if (alive) setNote(d?.notes?.[0] ?? null); }, () => {});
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
          <h1>{t('judge.title')}</h1>
          {cards !== null && <span className="jd-left">{t('judge.left', { n: Math.max(0, left) })}</span>}
        </div>
        <p className="jd-sub" aria-live="polite">{result ? t(result) : t('judge.sub')}</p>

        {cards === null ? <div className="skeleton card-skel" /> : !card || left <= 0 ? (
          <div className="empty"><p>{t('judge.empty')}</p><button className="btn ghost" onClick={onClose}>{t('common.close')}</button></div>
        ) : (<>
          <div className="jd-stack">
            <div className="jd-back g" aria-hidden />
            <div className="jd-back y" aria-hidden />
            <article className="jd-card">
              <div className="jd-meta">
                <span>{[card.category, t('today.walk', { n: walkMinutes(card.dist) })].filter(Boolean).join(' · ')}</span>
                <span>{t('judge.people', { n: card.trust })}</span>
              </div>
              <div className="jd-body">
                <h3 className="jd-name">{card.name}</h3>
                {card.needs.length > 0 && <div className="jd-tags">{card.needs.map(id => <span key={id}>{t(`need.${id}`)}</span>)}</div>}
                {note && (
                  <div className="jd-quote">
                    <span className="jd-av" aria-hidden>{note.handle.slice(0, 1)}</span>
                    <div><small>{t('mymap.whose', { name: note.handle })}</small><p>{note.note}</p></div>
                  </div>
                )}
                <p className="jd-again">{[card.againRate !== null ? t('gem.again', { n: card.againRate }) : null, t('judge.trustUp')].filter(Boolean).join(' · ')}</p>
              </div>
            </article>
          </div>
          <div className="jd-btns">
            <button disabled={busy} onClick={() => act('nope')}><X size={18} strokeWidth={2.6} aria-hidden />{t('gem.nope')}</button>
            <button disabled={busy} onClick={() => act('later')}><Bookmark size={18} strokeWidth={2.4} aria-hidden />{t('judge.later')}</button>
            <button className="yes" disabled={busy} onClick={() => act('agree')}><Check size={18} strokeWidth={2.8} aria-hidden />{t('gem.agree')}</button>
          </div>
        </>)}
      </div>
    </Sheet>
  );
}
