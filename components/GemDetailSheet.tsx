'use client';
// Hidden Gem detail & voting sheet: 5-tier badge + progress, submitter credit, owner belief quote,
// existing star rating + situation/value poll + keyword tags, 1-user-1-vote (+1) drawer, bookmark,
// directions (with escalator routing), and interactive menu → Korean OrderCard.
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Bookmark, HeartHandshake, Maximize2, MessageCircleHeart, Navigation, Star, ThumbsUp, Trash2 } from 'lucide-react';
import Sheet from './Sheet.tsx';
import ShowCard from './ShowCard.tsx';
import PickInfo from './PickInfo.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { agoText } from '@/lib/community.ts';
import type { FoodPick, PickText } from '@/lib/food-picks.ts';
import {
  MAX_NOTE_LEN,
  MAX_VOTE_KEYWORDS,
  PICK_KEYWORDS,
  PICK_SITUATIONS,
  VALUE_FEELS,
  type HiddenGemPick,
  type PickKeywordId,
  type PickNoteRow,
  type PickSituationId,
  type ValueFeelId,
} from '@/lib/food-tier.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

const KW_MAP = new Map<string, (typeof PICK_KEYWORDS)[number]>(PICK_KEYWORDS.map(k => [k.id, k]));
const SIT_MAP = new Map<string, (typeof PICK_SITUATIONS)[number]>(PICK_SITUATIONS.map(s => [s.id, s]));
const VAL_MAP = new Map<string, (typeof VALUE_FEELS)[number]>(VALUE_FEELS.map(v => [v.id, v]));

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
    t: {
      ko,
      en: p.i18n?.en ?? ko,
      zh: p.i18n?.zh ?? ko,
      ja: p.i18n?.ja ?? ko,
    },
  };
}

export default function GemDetailSheet({
  pick: initial,
  onUpdated,
  onDirections,
  onClose,
}: {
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
  const [voteOpen, setVoteOpen] = useState(false);
  const [selKw, setSelKw] = useState<PickKeywordId[]>(initial.myVote?.keywords ?? []);
  const [selSit, setSelSit] = useState<PickSituationId | null>(initial.myVote?.situation ?? null);
  const [selVal, setSelVal] = useState<ValueFeelId | null>(initial.myVote?.valueFeel ?? null);
  const [note, setNote] = useState(initial.myVote?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showBig, setShowBig] = useState(false);

  useEffect(() => {
    setPick(initial);
    setSelKw(initial.myVote?.keywords ?? []);
    setSelSit(initial.myVote?.situation ?? null);
    setSelVal(initial.myVote?.valueFeel ?? null);
    setNote(initial.myVote?.note ?? '');
    setVoteOpen(false);
    setMsg(null);
    let alive = true;
    fetch(`/api/picks/${initial.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!alive || !d?.pick) return;
        setPick(d.pick);
        setNotes(d.notes ?? []);
        setSelKw(d.pick.myVote?.keywords ?? []);
        setSelSit(d.pick.myVote?.situation ?? null);
        setSelVal(d.pick.myVote?.valueFeel ?? null);
        setNote(d.pick.myVote?.note ?? '');
      }, () => {});
    return () => { alive = false; };
  }, [initial.id]);

  const foodPick = useMemo(() => toFoodPick(pick), [pick]);
  const loc = foodPick.t[lang];

  function toggleKw(id: PickKeywordId) {
    setSelKw(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (prev.length >= MAX_VOTE_KEYWORDS) return [...prev.slice(1), id];
      return [...prev, id];
    });
  }

  async function submitVote() {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/picks/${pick.id}/vote`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keywords: selKw, situation: selSit, valueFeel: selVal, note: note.trim() || null }),
      });
      if (r.status === 401) {
        requestLogin('추천(+1)과 키워드 투표는 로그인 후 남길 수 있어요.');
        return;
      }
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.pick) {
        setMsg(d?.error ?? '저장에 실패했어요. 잠시 후 다시 시도해 주세요.');
        return;
      }
      setPick(d.pick);
      setNotes(d.notes ?? []);
      onUpdated?.(d.pick);
      setVoteOpen(false);
      setMsg('추천(+1)이 반영됐어요!');
    } finally {
      setBusy(false);
    }
  }

  async function withdrawVote() {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/picks/${pick.id}/vote`, { method: 'DELETE' });
      if (r.status === 401) return requestLogin('로그인 후 이용할 수 있어요.');
      const d = await r.json().catch(() => null);
      if (r.ok && d?.pick) {
        setPick(d.pick);
        setNotes(d.notes ?? []);
        setSelKw([]); setSelSit(null); setSelVal(null); setNote('');
        onUpdated?.(d.pick);
        setVoteOpen(false);
        setMsg('추천을 취소했어요.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggleBookmark() {
    const r = await fetch(`/api/picks/${pick.id}/bookmark`, { method: 'POST' }).catch(() => null);
    if (!r) return;
    if (r.status === 401) return requestLogin('가볼게요 찜은 로그인 후 저장할 수 있어요.');
    const d = await r.json().catch(() => null);
    if (r.ok && typeof d?.bookmarked === 'boolean') {
      const next = { ...pick, bookmarked: d.bookmarked };
      setPick(next);
      onUpdated?.(next);
    }
  }

  function handleDirections() {
    if (onDirections) {
      onDirections(pick);
    } else {
      router.push(`/map?pick=${encodeURIComponent(pick.slug ?? String(pick.id))}`);
    }
  }

  const totalSitVotes = pick.situations.reduce((a, b) => a + b.count, 0);
  const totalValVotes = pick.valueFeels.reduce((a, b) => a + b.count, 0);
  const displayKeywords = pick.topKeywords.length > 0
    ? pick.topKeywords
    : pick.editorTags.map(id => ({ id, count: 0 }));

  const now = Date.now();

  return (
    <>
      <Sheet label={loc.name} onClose={onClose}>
        <div className="gd-top">
          <div className="gd-badges">
            <span className="gd-tier" style={{ background: pick.tier.color }}>
              {pick.tier.emoji} {pick.tier.label}
            </span>
            {pick.submitterHandle && (
              <span className="gd-scout"><Award size={12} aria-hidden /> {pick.submitterHandle}님 제보</span>
            )}
          </div>
          <h2 className="gd-name">{loc.name}</h2>
          <div className="gd-meta">
            <span>{loc.cat}</span>
            {pick.rating > 0 && (
              <span className="gd-star">
                <Star size={13} fill="currentColor" aria-hidden /> {pick.rating}
                {pick.reviews > 0 && <small>({pick.reviews.toLocaleString()})</small>}
              </span>
            )}
          </div>

          <div className="gd-prog">
            <div className="gd-prog-row">
              <b>추천 +{pick.votesCount.toLocaleString()}</b>
              <span className="muted">
                {pick.tier.next !== null
                  ? `다음 티어(${pick.tier.next.toLocaleString()})까지 ${pick.tier.toNext?.toLocaleString()}표`
                  : '최고 티어 달성!'}
              </span>
            </div>
            <div className="gd-bar" aria-hidden="true">
              <span style={{ width: `${Math.max(4, Math.round(pick.tier.progress * 100))}%`, background: pick.tier.color }} />
            </div>
          </div>
        </div>

        <div className="gd-acts">
          <button
            type="button"
            className={`btn gd-vote-btn${pick.myVote ? ' voted' : ''}`}
            onClick={() => setVoteOpen(v => !v)}
          >
            <ThumbsUp size={17} aria-hidden fill={pick.myVote ? 'currentColor' : 'none'} />
            <span>{pick.myVote ? `추천함 (+${pick.votesCount.toLocaleString()})` : `나도 추천 (+1)`}</span>
          </button>
          <button
            type="button"
            className={`btn ghost gd-bm-btn${pick.bookmarked ? ' on' : ''}`}
            onClick={toggleBookmark}
            aria-pressed={pick.bookmarked}
            aria-label="가볼게요 찜"
          >
            <Bookmark size={17} aria-hidden fill={pick.bookmarked ? 'currentColor' : 'none'} />
          </button>
          <button type="button" className="btn ghost gd-dir-btn" onClick={handleDirections} aria-label={t('route.directions')} title={t('route.directions')}>
            <Navigation size={17} aria-hidden />
          </button>
          <button type="button" className="btn ghost gd-dir-btn" onClick={() => setShowBig(true)} aria-label={t('route.showCard')} title={t('route.showCard')}>
            <Maximize2 size={17} aria-hidden />
          </button>
        </div>

        {msg && <p className="gd-msg" role="status">{msg}</p>}

        {voteOpen && (
          <div className="gd-vform">
            <div className="gd-vhead">
              <b>이 가게, 어떤 점이 좋았나요?</b>
              <small className="muted">1인 1표 · 추천 +1이 티어에 바로 반영돼요</small>
            </div>

            <div className="gd-vq">
              <label>핵심 키워드 (최대 {MAX_VOTE_KEYWORDS}개)</label>
              <div className="gd-chips">
                {PICK_KEYWORDS.map(k => (
                  <button key={k.id} type="button" aria-pressed={selKw.includes(k.id)} onClick={() => toggleKw(k.id)}>
                    {k.emoji} {k.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="gd-vq">
              <label>누구랑·언제 가면 딱인가요?</label>
              <div className="gd-chips">
                {PICK_SITUATIONS.map(s => (
                  <button key={s.id} type="button" aria-pressed={selSit === s.id} onClick={() => setSelSit(selSit === s.id ? null : s.id)}>
                    {s.emoji} {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="gd-vq">
              <label>체감 가성비는 어땠나요?</label>
              <div className="gd-chips">
                {VALUE_FEELS.map(v => (
                  <button key={v.id} type="button" aria-pressed={selVal === v.id} onClick={() => setSelVal(selVal === v.id ? null : v.id)}>
                    {v.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="gd-vq">
              <label htmlFor="gd-note">사장님 응원 / 다녀온 한마디 (선택)</label>
              <textarea
                id="gd-note"
                className="gd-ta"
                rows={2}
                maxLength={MAX_NOTE_LEN}
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="예: 사장님이 너무 친절하시고 가성비 최고였어요!"
              />
            </div>

            <div className="gd-vfoot">
              <button type="button" className="btn grow" disabled={busy} onClick={submitVote}>
                {busy ? '저장 중…' : pick.myVote ? '내 추천 수정하기' : '추천 +1 등록하기'}
              </button>
              {pick.myVote && (
                <button type="button" className="btn ghost gd-del-btn" disabled={busy} onClick={withdrawVote} aria-label="추천 취소">
                  <Trash2 size={16} aria-hidden />
                </button>
              )}
            </div>
          </div>
        )}

        {pick.ownerBelief && (
          <div className="gd-belief">
            <div className="gd-belief-h"><HeartHandshake size={16} aria-hidden /> 사장님의 장사 신념</div>
            <blockquote>“{pick.ownerBelief}”</blockquote>
          </div>
        )}

        {loc.intro && <p className="pk-intro">{loc.intro}</p>}

        {displayKeywords.length > 0 && (
          <div className="gd-sec">
            <h3 className="ps-h">사람들이 꼽은 키워드</h3>
            <div className="gd-kw-row">
              {displayKeywords.map(k => {
                const def = KW_MAP.get(k.id);
                if (!def) return null;
                return (
                  <span key={k.id} className="gd-kw-pill">
                    {def.emoji} {def.label}{k.count > 0 ? ` ${k.count}` : ''}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {(totalSitVotes > 0 || totalValVotes > 0) && (
          <div className="gd-sec">
            <h3 className="ps-h">상황 · 가성비 매칭 투표</h3>
            <div className="gd-polls">
              {pick.situations.slice(0, 3).map(s => {
                const def = SIT_MAP.get(s.id);
                if (!def || !totalSitVotes) return null;
                const pct = Math.round((s.count / totalSitVotes) * 100);
                return (
                  <div key={s.id} className="gd-poll-row">
                    <span>{def.emoji} {def.label}</span>
                    <div className="gd-poll-bar"><i style={{ width: `${pct}%` }} /></div>
                    <b>{pct}%</b>
                  </div>
                );
              })}
              {totalValVotes > 0 && (
                <div className="gd-val-pills">
                  {pick.valueFeels.map(v => {
                    const def = VAL_MAP.get(v.id);
                    if (!def) return null;
                    const pct = Math.round((v.count / totalValVotes) * 100);
                    return <span key={v.id} className="gd-val-chip">{def.label} <b>{pct}%</b></span>;
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        <PickInfo pick={foodPick} compact />

        {notes.length > 0 && (
          <div className="gd-sec">
            <h3 className="ps-h"><MessageCircleHeart size={14} aria-hidden /> 다녀온 응원 한마디 ({notes.length})</h3>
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
