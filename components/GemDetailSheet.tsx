'use client';
// 가게 상세: 니즈 배지·신뢰도 ("서로 다른 N명이 인정")·또 갈래요 %·이렇게 시켜요, 내 추천 (RecForm), 가봤어요? 인정/안 맞음 판정,
// 찜, 가는 길, 크게 보여주기, 사장님 신념·소개·메뉴 (PickInfo), 공개 메모. Spec: 2026-12-02-hidden-gems-pivot-design.md.
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Bookmark, HeartHandshake, Maximize2, MessageCircleHeart, Navigation, Trash2 } from 'lucide-react';
import Sheet from './Sheet.tsx';
import ShowCard from './ShowCard.tsx';
import PickInfo from './PickInfo.tsx';
import RecForm from './RecForm.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { agoText } from '@/lib/community.ts';
import type { FoodPick, PickText } from '@/lib/food-picks.ts';
import { NEEDS, type HiddenGemPick, type Judgment, type PickNoteRow, type RecInput } from '@/lib/food-tier.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

const NEED_COLOR = new Map(NEEDS.map(n => [n.id, n.color]));

/** Convert a DB HiddenGemPick into the FoodPick shape used by PickInfo & OrderCard. */
export function toFoodPick(p: HiddenGemPick): FoodPick {
  const ko: PickText = { name: p.name, cat: p.category, addr: p.address, hours: p.hours, intro: p.story, menu: p.menus };
  return {
    id: p.slug ?? `db-${p.id}`,
    lat: p.lat,
    lng: p.lng,
    phone: p.phone,
    rating: p.rating,
    reviews: p.reviews,
    t: { ko, en: p.i18n?.en ?? ko, zh: p.i18n?.zh ?? ko, ja: p.i18n?.ja ?? ko },
  };
}

export default function GemDetailSheet({ pick: initial, onUpdated, onDirections, onClose }: {
  pick: HiddenGemPick;
  onUpdated?: (next: HiddenGemPick) => void;
  onDirections?: (p: HiddenGemPick) => void;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const [pick, setPick] = useState<HiddenGemPick>(initial);
  const [notes, setNotes] = useState<PickNoteRow[]>([]);
  const [recOpen, setRecOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showBig, setShowBig] = useState(false);

  useEffect(() => {
    setPick(initial);
    setRecOpen(false);
    setMsg(null);
    let alive = true;
    fetch(`/api/picks/${initial.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d?.pick) { setPick(d.pick); setNotes(d.notes ?? []); } }, () => {});
    return () => { alive = false; };
  }, [initial.id]);

  const foodPick = useMemo(() => toFoodPick(pick), [pick]);
  const loc = foodPick.t[lang];

  const apply = (d: { pick?: HiddenGemPick; notes?: PickNoteRow[] } | null, done: string) => {
    if (!d?.pick) return setMsg(t('add.fail'));
    setPick(d.pick);
    if (d.notes) setNotes(d.notes);
    onUpdated?.(d.pick);
    setMsg(done);
  };

  async function send(url: string, init: RequestInit, done: string, after?: () => void) {
    if (busy) return;
    setBusy(true); setMsg(null);
    const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('gem.login');
    if (!r?.ok) return setMsg(t('add.fail'));
    apply(await r.json().catch(() => null), done);
    after?.();
  }

  const saveRec = (rec: RecInput) =>
    send(`/api/picks/${pick.id}/vote`, { method: 'PUT', body: JSON.stringify(rec) }, t('gem.saved'), () => setRecOpen(false));
  const removeRec = () => send(`/api/picks/${pick.id}/vote`, { method: 'DELETE' }, t('gem.removed'), () => setRecOpen(false));
  const judge = (verdict: Judgment) =>
    send(`/api/picks/${pick.id}/judge`, { method: 'POST', body: JSON.stringify({ verdict }) }, t(verdict === 'agree' ? 'judge.doneAgree' : 'judge.doneNope'));

  async function toggleBookmark() {
    const r = await fetch(`/api/picks/${pick.id}/bookmark`, { method: 'POST' }).catch(() => null);
    if (!r) return;
    if (r.status === 401) return requestLogin('gem.login');
    const d = await r.json().catch(() => null);
    if (r.ok && typeof d?.bookmarked === 'boolean') {
      const next = { ...pick, bookmarked: d.bookmarked };
      setPick(next);
      onUpdated?.(next);
    }
  }

  const handleDirections = () => onDirections ? onDirections(pick) : router.push(`/map?pick=${encodeURIComponent(pick.slug ?? String(pick.id))}`);
  const now = Date.now();

  return (
    <>
      <Sheet label={loc.name} onClose={onClose}>
        <div className="gd-top">
          <div className="gd-badges">
            {pick.needs.map(id => (
              <span key={id} className="need-badge" style={{ '--c': NEED_COLOR.get(id) } as React.CSSProperties}>{t(`need.${id}`)}</span>
            ))}
            {!pick.verified && <span className="gd-unverified">{t('gem.unverified')}</span>}
            {pick.submitterHandle && <span className="gd-scout"><Award size={12} aria-hidden /> {t('gem.by', { name: pick.submitterHandle })}</span>}
          </div>
          <h2 className="gd-name">{loc.name}</h2>
          <div className="gd-meta">{loc.cat && <span>{loc.cat}</span>}</div>
          {pick.trust > 0 && (
            <p className="gd-trust">
              <b>{t('gem.trust', { n: pick.trust })}</b>
              {pick.againRate !== null && <span> · {t('gem.again', { n: pick.againRate })}</span>}
            </p>
          )}
          {pick.topMenu && <p className="gd-order"><b>{t('gem.order')}</b> {pick.topMenu}</p>}
        </div>

        <div className="gd-acts">
          <button type="button" className={`btn gd-vote-btn${pick.myRec ? ' voted' : ''}`} onClick={() => setRecOpen(v => !v)} aria-expanded={recOpen}>
            <span>{t(pick.myRec ? 'gem.myRec' : 'rec.save')}</span>
          </button>
          <button type="button" className={`btn ghost gd-bm-btn${pick.bookmarked ? ' on' : ''}`} onClick={toggleBookmark} aria-pressed={pick.bookmarked} aria-label={t('gem.bookmark')}>
            <Bookmark size={17} aria-hidden fill={pick.bookmarked ? 'currentColor' : 'none'} />
          </button>
          <button type="button" className="btn ghost gd-dir-btn" onClick={handleDirections} aria-label={t('gem.directions')} title={t('gem.directions')}>
            <Navigation size={17} aria-hidden />
          </button>
          <button type="button" className="btn ghost gd-dir-btn" onClick={() => setShowBig(true)} aria-label={t('route.showCard')} title={t('route.showCard')}>
            <Maximize2 size={17} aria-hidden />
          </button>
        </div>

        <p className="gd-msg" role="status" aria-live="polite">{msg}</p>

        {recOpen && (
          <div className="gd-rec">
            <RecForm initial={pick.myRec} busy={busy} onSubmit={saveRec} />
            {pick.myRec && (
              <button type="button" className="btn danger block gd-rm" disabled={busy} onClick={removeRec}><Trash2 size={16} aria-hidden /> {t('rec.remove')}</button>
            )}
          </div>
        )}

        {!pick.myRec && !pick.mine && (
          <div className="gd-judge">
            <b>{t('gem.visited')}</b>
            <div className="gd-judge-btns">
              <button type="button" className="btn ghost" aria-pressed={pick.myJudgment === 'nope'} disabled={busy} onClick={() => judge('nope')}>{t('gem.nope')}</button>
              <button type="button" className="btn ghost" aria-pressed={pick.myJudgment === 'agree'} disabled={busy} onClick={() => judge('agree')}>{t('gem.agree')}</button>
            </div>
          </div>
        )}

        {pick.ownerBelief && (
          <div className="gd-belief">
            <div className="gd-belief-h"><HeartHandshake size={16} aria-hidden /> {t('gem.belief')}</div>
            <blockquote>“{pick.ownerBelief}”</blockquote>
          </div>
        )}

        {loc.intro && <p className="pk-intro">{loc.intro}</p>}

        <PickInfo pick={foodPick} compact />

        {notes.length > 0 && (
          <div className="gd-sec">
            <h3 className="ps-h"><MessageCircleHeart size={14} aria-hidden /> {t('gem.notes', { n: notes.length })}</h3>
            <ul className="gd-notes">
              {notes.map(n => (
                <li key={n.id} className="gd-note-item">
                  <div className="gd-note-top">
                    <b>{n.handle}</b>
                    <span className="muted">{agoText(Date.parse(n.updatedAt), now, t)}</span>
                  </div>
                  <p>{n.note}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Sheet>

      {showBig && (
        <ShowCard
          ko={pick.name}
          sub={[lang !== 'ko' && loc.name !== pick.name ? loc.name : null, pick.address].filter(Boolean).join(' · ')}
          prompt={t('route.showGo')}
          onClose={() => setShowBig(false)}
        />
      )}
    </>
  );
}
