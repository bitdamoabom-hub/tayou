'use client';
// My Page scout tier profile card + interactive tabs for my saved (가볼게요), recommended (+1), and submitted tips.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, Bookmark, ChevronRight, Plus, ShieldCheck, ThumbsUp } from 'lucide-react';
import GemDetailSheet from '@/components/GemDetailSheet.tsx';
import TipSheet from '@/components/TipSheet.tsx';
import type { HiddenGemPick, ScoutLeaderRow } from '@/lib/food-tier.ts';

type MyTip = {
  id: number;
  name: string;
  address: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  approvedPickId: number | null;
  adminNote: string | null;
  createdAt: string;
};

const TIP_STATUS: Record<MyTip['status'], { label: string; cls: string }> = {
  pending: { label: '검토 중', cls: 'pend' },
  approved: { label: '공식 채택!', cls: 'ok' },
  rejected: { label: '미채택', cls: 'no' },
};

export default function ScoutCard({ loggedIn, isAdmin }: { loggedIn: boolean; isAdmin: boolean }) {
  const [scout, setScout] = useState<ScoutLeaderRow | null>(null);
  const [saved, setSaved] = useState<HiddenGemPick[]>([]);
  const [voted, setVoted] = useState<HiddenGemPick[]>([]);
  const [tips, setTips] = useState<MyTip[]>([]);
  const [tab, setTab] = useState<'saved' | 'voted' | 'tips'>('saved');
  const [openPick, setOpenPick] = useState<HiddenGemPick | null>(null);
  const [tipOpen, setTipOpen] = useState(false);

  const load = () => {
    if (!loggedIn) return;
    fetch('/api/picks/leaderboard').then(r => (r.ok ? r.json() : null)).then(d => { if (d?.me) setScout(d.me); }, () => {});
    fetch('/api/picks?bookmarked=1').then(r => (r.ok ? r.json() : null)).then(d => { if (d?.picks) setSaved(d.picks); }, () => {});
    fetch('/api/picks?voted=1').then(r => (r.ok ? r.json() : null)).then(d => { if (d?.picks) setVoted(d.picks); }, () => {});
    fetch('/api/picks/tips').then(r => (r.ok ? r.json() : null)).then(d => { if (d?.tips) setTips(d.tips); }, () => {});
  };

  useEffect(load, [loggedIn]);

  if (!loggedIn) {
    return (
      <section className="me-card sc-box">
        <div className="sc-top">
          <Award size={20} className="sc-ic" aria-hidden />
          <div className="grow">
            <b>내 미식가 티어 시작하기</b>
            <small className="muted">로그인하면 찜한 맛집, 추천(+1), 제보 채택 티어가 쌓여요.</small>
          </div>
        </div>
      </section>
    );
  }

  const list = tab === 'saved' ? saved : voted;

  return (
    <>
      <section className="me-card sc-box">
        {scout && (
          <div className="sc-tier-head">
            <div className="sc-tier-row">
              <span className="gd-tier" style={{ background: scout.tier.color }}>
                {scout.tier.emoji} {scout.tier.label}
              </span>
              <b className="sc-score">{scout.score.toLocaleString()}점</b>
            </div>
            <div className="gd-prog">
              <div className="gd-prog-row">
                <span>채택 {scout.approvedCount}곳 · 받은 추천 +{scout.receivedVotes.toLocaleString()}</span>
                <span className="muted">
                  {scout.tier.next !== null ? `다음 티어까지 ${scout.tier.toNext?.toLocaleString()}점` : '최고 티어!'}
                </span>
              </div>
              <div className="gd-bar" aria-hidden="true">
                <span style={{ width: `${Math.max(4, Math.round(scout.tier.progress * 100))}%`, background: scout.tier.color }} />
              </div>
            </div>
          </div>
        )}

        <div className="sc-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'saved'} onClick={() => setTab('saved')}>
            <Bookmark size={14} aria-hidden /> 가볼게요 ({saved.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'voted'} onClick={() => setTab('voted')}>
            <ThumbsUp size={14} aria-hidden /> 추천함 ({voted.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'tips'} onClick={() => setTab('tips')}>
            <Award size={14} aria-hidden /> 내 제보 ({tips.length})
          </button>
        </div>

        {tab === 'tips' ? (
          <div className="sc-list">
            {tips.length === 0 ? (
              <p className="muted sc-empty">아직 제보한 숨은 맛집이 없어요.</p>
            ) : tips.map(tp => (
              <div key={tp.id} className="sc-tip-row">
                <div className="grow">
                  <div className="sc-tip-top">
                    <b>{tp.name}</b>
                    <span className={`sc-st ${TIP_STATUS[tp.status].cls}`}>{TIP_STATUS[tp.status].label}</span>
                  </div>
                  <small className="muted">{tp.reason}</small>
                  {tp.adminNote && <small className="sc-note">주인장 메모: {tp.adminNote}</small>}
                </div>
              </div>
            ))}
            <button type="button" className="btn block sc-tip-btn" onClick={() => setTipOpen(true)}>
              <Plus size={16} aria-hidden /> 숨은 맛집 제보하기
            </button>
          </div>
        ) : (
          <div className="sc-list">
            {list.length === 0 ? (
              <p className="muted sc-empty">
                {tab === 'saved' ? '가보고 싶은 숨은 맛집을 찜해 두세요.' : '다녀온 숨은 맛집에 추천(+1)을 남겨보세요.'}
              </p>
            ) : list.slice(0, 8).map(p => (
              <button key={p.id} type="button" className="sc-pick-row" onClick={() => setOpenPick(p)}>
                <span className="sc-em">{p.tier.emoji}</span>
                <span className="grow">
                  <b>{p.name}</b>
                  <small className="muted">{p.tier.label} · 추천 +{p.votesCount.toLocaleString()}</small>
                </span>
                <ChevronRight size={16} aria-hidden />
              </button>
            ))}
          </div>
        )}

        {isAdmin && (
          <Link href="/admin/picks" className="sc-admin-link">
            <ShieldCheck size={16} aria-hidden />
            <span className="grow">운영자 · 숨은 맛집 & 제보 관리 (/admin/picks)</span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        )}
      </section>

      {openPick && (
        <GemDetailSheet
          pick={openPick}
          onUpdated={() => { load(); }}
          onClose={() => setOpenPick(null)}
        />
      )}
      {tipOpen && <TipSheet onSubmitted={load} onClose={() => setTipOpen(false)} />}
    </>
  );
}
