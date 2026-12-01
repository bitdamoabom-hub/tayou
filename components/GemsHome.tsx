'use client';
// Editorial Magazine + 5-Tier Ranking Home ("나만 알고 싶은 숨은 맛집 도감"):
// Search + keyword/area filters → tier-ranked hidden gems → owner belief stories → scout leaderboard → submit CTA.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Award, Bookmark, ChevronRight, HeartHandshake, Map as MapIcon, Plus, Search, Sparkles, Star, ThumbsUp, Trophy, X } from 'lucide-react';
import GemDetailSheet, { toFoodPick } from './GemDetailSheet.tsx';
import TipSheet from './TipSheet.tsx';
import { parsePickMenu } from '@/lib/food-order.ts';
import {
  PICK_KEYWORDS,
  SHOP_TIERS,
  type HiddenGemPick,
  type PickKeywordId,
  type ScoutLeaderRow,
} from '@/lib/food-tier.ts';
import { useLang } from '@/lib/i18n/client.tsx';

const KW_MAP = new Map<string, (typeof PICK_KEYWORDS)[number]>(PICK_KEYWORDS.map(k => [k.id, k]));
const AREA_LABEL: Record<string, string> = {
  all: '전체 지역',
  namdaemun: '남대문·명동',
  gyeongdong: '경동시장',
  etc: '서울 기타',
};

export default function GemsHome() {
  const lang = useLang();
  const [picks, setPicks] = useState<HiddenGemPick[] | null>(null);
  const [leaders, setLeaders] = useState<ScoutLeaderRow[]>([]);
  const [err, setErr] = useState(false);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<PickKeywordId | 'all'>('all');
  const [area, setArea] = useState<string>('all');
  const [sort, setSort] = useState<'votes' | 'rating' | 'recent'>('votes');
  const [selected, setSelected] = useState<HiddenGemPick | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = () => {
    setErr(false);
    fetch('/api/picks')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d?.picks) setErr(true);
        else setPicks(d.picks);
      }, () => setErr(true));
    fetch('/api/picks/leaderboard')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.leaders) setLeaders(d.leaders); }, () => {});
  };

  useEffect(() => { load(); }, []);

  const areas = useMemo(() => {
    if (!picks) return ['all', 'namdaemun', 'gyeongdong'];
    const set = new Set<string>(picks.map(p => p.area));
    return ['all', ...[...set].sort()];
  }, [picks]);

  const filtered = useMemo(() => {
    if (!picks) return [];
    const needle = q.trim().toLowerCase();
    let list = picks.filter(p => {
      if (area !== 'all' && p.area !== area) return false;
      if (tag !== 'all' && !p.editorTags.includes(tag) && !p.topKeywords.some(k => k.id === tag)) return false;
      if (needle) {
        const hay = [p.name, p.category, p.address, p.ownerBelief ?? '', p.story, p.submitterHandle ?? '', ...p.menus].join(' ').toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    list = [...list];
    if (sort === 'rating') list.sort((a, b) => b.rating - a.rating || b.votesCount - a.votesCount || a.id - b.id);
    else if (sort === 'recent') list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id);
    else list.sort((a, b) => b.votesCount - a.votesCount || b.rating - a.rating || a.id - b.id);
    return list;
  }, [picks, q, tag, area, sort]);

  // Featured owner-belief / authentic old-timer stories for the magazine rail.
  const stories = useMemo(() => {
    if (!picks) return [];
    const withBelief = picks.filter(p => p.ownerBelief);
    if (withBelief.length >= 3) return withBelief.slice(0, 6);
    const rest = picks.filter(p => !p.ownerBelief && p.story).slice(0, 6 - withBelief.length);
    return [...withBelief, ...rest];
  }, [picks]);

  function onPickUpdated(next: HiddenGemPick) {
    setPicks(prev => (prev ? prev.map(p => (p.id === next.id ? next : p)) : prev));
    setSelected(cur => (cur?.id === next.id ? next : cur));
  }

  const visibleList = showAll || q.trim() || tag !== 'all' || area !== 'all' ? filtered : filtered.slice(0, 8);

  return (
    <div className="page gh-page">
      <header className="gh-top">
        <span className="hh-brand" aria-label="Tayou">
          <span className="hh-brand-pin" aria-hidden>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C7.58 2 4 5.58 4 10c0 5.5 8 12 8 12s8-6.5 8-12c0-4.42-3.58-8-8-8zm0 10.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" /></svg>
          </span>
          <b>Tayou</b>
          <span className="gh-tag">숨은 맛집 도감</span>
        </span>
        <div className="gh-top-acts">
          <Link href="/map" className="gh-map-btn" aria-label="지도로 보기"><MapIcon size={17} aria-hidden /></Link>
          <button type="button" className="gh-tip-pill" onClick={() => setTipOpen(true)}>
            <Plus size={15} aria-hidden /> 제보
          </button>
        </div>
      </header>

      <section className="gh-hero">
        <h1>나만 알고 싶은<br />진짜 동네 찐맛집</h1>
        <p>광고 없이 주인장이 직접 찾은 <b>사장님의 신념 · 가성비 · 진심</b>.<br />추천(+1)이 쌓일수록 식당과 제보자의 티어가 올라가요.</p>
        <div className="gh-tier-strip" aria-label="5단계 티어 안내">
          {SHOP_TIERS.map(tr => (
            <span key={tr.id} className="gh-tchip" title={`${tr.label} (${tr.min.toLocaleString()}+)`}>
              {tr.emoji} {tr.min === 0 ? '0' : tr.min >= 10000 ? `${tr.min / 10000}만` : tr.min.toLocaleString()}
            </span>
          ))}
        </div>
      </section>

      <div className="gh-search">
        <Search size={18} aria-hidden />
        <input
          type="search"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="가게 이름, 메뉴, 동네로 숨은 맛집 찾기"
          aria-label="숨은 맛집 검색"
        />
        {q && (
          <button type="button" className="gh-clear" onClick={() => setQ('')} aria-label="검색어 지우기">
            <X size={16} aria-hidden />
          </button>
        )}
      </div>

      <div className="gh-chips" role="group" aria-label="키워드 필터">
        <button type="button" aria-pressed={tag === 'all'} onClick={() => setTag('all')}>전체</button>
        {PICK_KEYWORDS.map(k => (
          <button key={k.id} type="button" aria-pressed={tag === k.id} onClick={() => setTag(tag === k.id ? 'all' : k.id)}>
            {k.emoji} {k.label}
          </button>
        ))}
      </div>

      <div className="gh-subbar">
        <div className="gh-areas" role="group" aria-label="권역 선택">
          {areas.map(a => (
            <button key={a} type="button" aria-pressed={area === a} onClick={() => setArea(a)}>
              {AREA_LABEL[a] ?? a}
            </button>
          ))}
        </div>
        <select className="gh-sort" value={sort} onChange={e => setSort(e.target.value as 'votes' | 'rating' | 'recent')} aria-label="정렬">
          <option value="votes">추천·티어순</option>
          <option value="rating">별점순</option>
          <option value="recent">최신순</option>
        </select>
      </div>

      {err && (
        <div className="card load-err">
          <span>맛집 목록을 불러오지 못했어요.</span>
          <button type="button" className="btn" onClick={load}>다시 시도</button>
        </div>
      )}

      <section className="gh-sec">
        <div className="gh-sec-head">
          <h2>🔥 숨은 맛집 티어 랭킹 <small>{filtered.length}곳</small></h2>
          <Link href="/map">지도로 보기 <ChevronRight size={14} aria-hidden /></Link>
        </div>

        {picks === null ? (
          <div className="gh-list">
            <div className="skeleton gh-skel" />
            <div className="skeleton gh-skel" />
            <div className="skeleton gh-skel" />
          </div>
        ) : visibleList.length === 0 ? (
          <div className="card gh-empty">
            <p className="muted">조건에 맞는 맛집이 아직 없어요. 알고 계신 숨은 찐맛집이 있다면 제보해 주세요!</p>
            <button type="button" className="btn" onClick={() => setTipOpen(true)}>숨은 맛집 제보하기</button>
          </div>
        ) : (
          <div className="gh-list">
            {visibleList.map(p => {
              const firstDish = parsePickMenu(toFoodPick(p), lang)[0] ?? null;
              const displayTags = p.topKeywords.length > 0
                ? p.topKeywords.slice(0, 3).map(k => ({ id: k.id, count: k.count }))
                : p.editorTags.slice(0, 3).map(id => ({ id, count: 0 }));
              return (
                <button key={p.id} type="button" className="card gh-card" onClick={() => setSelected(p)}>
                  <div className="gh-card-top">
                    <span className="gd-tier sm" style={{ background: p.tier.color }}>
                      {p.tier.emoji} {p.tier.label}
                    </span>
                    <span className={`gh-votes${p.myVote ? ' on' : ''}`}>
                      <ThumbsUp size={12} aria-hidden fill={p.myVote ? 'currentColor' : 'none'} /> +{p.votesCount.toLocaleString()}
                    </span>
                    {p.bookmarked && <Bookmark size={14} className="gh-bm-ic" fill="currentColor" aria-hidden />}
                  </div>

                  <div className="gh-card-title">
                    <b>{p.name}</b>
                    {p.rating > 0 && <span className="gh-star"><Star size={12} fill="currentColor" aria-hidden /> {p.rating}</span>}
                  </div>
                  <div className="gh-card-meta">
                    <span>{AREA_LABEL[p.area] ?? p.area}</span>
                    {p.category && <span>· {p.category}</span>}
                    {p.submitterHandle && <span className="gh-by">· {p.submitterHandle}님 제보</span>}
                  </div>

                  {p.ownerBelief ? (
                    <p className="gh-quote">“{p.ownerBelief}”</p>
                  ) : (
                    <p className="gh-story">{p.story}</p>
                  )}

                  <div className="gh-card-foot">
                    <div className="gh-kws">
                      {displayTags.map(k => {
                        const def = KW_MAP.get(k.id);
                        return def ? <span key={k.id}>{def.emoji} {def.label}</span> : null;
                      })}
                    </div>
                    {firstDish && <span className="gh-dish">{firstDish.koName}{firstDish.priceText ? ` · ${firstDish.priceText}` : ''}</span>}
                  </div>
                </button>
              );
            })}
            {!showAll && filtered.length > visibleList.length && (
              <button type="button" className="btn ghost block" onClick={() => setShowAll(true)}>
                숨은 맛집 {filtered.length - visibleList.length}곳 더 보기
              </button>
            )}
          </div>
        )}
      </section>

      {stories.length > 0 && (
        <section className="gh-sec">
          <div className="gh-sec-head">
            <h2><HeartHandshake size={17} aria-hidden /> 사장님의 진심 · 주인장 노트</h2>
          </div>
          <div className="gh-rail">
            {stories.map(p => (
              <button key={p.id} type="button" className="gh-scard" onClick={() => setSelected(p)}>
                <span className="gh-sarea">{AREA_LABEL[p.area] ?? p.area}</span>
                <b>{p.name}</b>
                <p>{p.ownerBelief ? `“${p.ownerBelief}”` : p.story}</p>
                <span className="gh-sgo">스토리 & 메뉴 보기 <ChevronRight size={13} aria-hidden /></span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="gh-sec">
        <div className="gh-sec-head">
          <h2><Trophy size={17} aria-hidden /> 명예 제보자(미식가) TOP</h2>
        </div>
        {leaders.length > 0 ? (
          <div className="card gh-leaders">
            {leaders.slice(0, 5).map((l, i) => (
              <div key={l.handle} className="gh-lrow">
                <span className={`gh-rank r${i + 1}`}>{i + 1}</span>
                <div className="grow">
                  <div className="gh-lname">
                    <b>{l.handle}</b>
                    <span className="gh-ltier" style={{ color: l.tier.color }}>{l.tier.emoji} {l.tier.label}</span>
                  </div>
                  <small className="muted">
                    채택 {l.approvedCount}곳 · 받은 추천 +{l.receivedVotes.toLocaleString()}
                    {l.latestPickName ? ` · 최근 ${l.latestPickName}` : ''}
                  </small>
                </div>
                <b className="gh-lscore">{l.score.toLocaleString()}점</b>
              </div>
            ))}
          </div>
        ) : (
          <div className="card gh-first-scout">
            <Award size={24} className="gh-fs-ic" aria-hidden />
            <div className="grow">
              <b>첫 번째 명예 제보자가 되어보세요!</b>
              <p className="muted">나만 알고 싶은 동네 찐맛집을 제보해 채택되면 내 닉네임 크레딧과 미식가 티어가 시작돼요.</p>
            </div>
          </div>
        )}
      </section>

      <section className="gh-cta">
        <div className="grow">
          <span className="gh-cta-eyebrow"><Sparkles size={14} aria-hidden /> 광고 0% · 진짜 단골 제보</span>
          <h3>열심히 장사하시는 동네 사장님을 알려주세요</h3>
          <p>주인장이 직접 확인 후 채택하면 <b>내 닉네임 제보</b>로 소개돼요.</p>
        </div>
        <button type="button" className="btn block" onClick={() => setTipOpen(true)}>
          숨은 맛집 제보하기
        </button>
      </section>

      {selected && (
        <GemDetailSheet
          pick={selected}
          onUpdated={onPickUpdated}
          onClose={() => setSelected(null)}
        />
      )}
      {tipOpen && (
        <TipSheet
          onSubmitted={load}
          onClose={() => setTipOpen(false)}
        />
      )}
    </div>
  );
}
