'use client';
// 글 보기: the post, 👍 도움됐어요, 신고, ⋯ (차단 · 지우기), comments, and a 300-char composer above the tab bar.
// No profile pages. Design: docs/design/community-on-app.html (글 보기). Spec: docs/superpowers/specs/2026-11-19-community-plan.md §3
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { agoText, BOARD, COMMENT_MAX, kindEmoji, kindLabel, photoUrl, spotPast, type PostRow } from '@/lib/community.ts';
import { loadCommunityMe, markTownSeen } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { postTag } from './PostList.tsx';
import Sheet from './Sheet.tsx';
import DeleteSheet from './DeleteSheet.tsx';
import { Bus, MapPin, Megaphone, ThumbsUp, TrainFront } from 'lucide-react';

type Post = PostRow & { hidden: boolean; mine: boolean };
type Comment = { id: number; body: string; createdAt: string; handle: string | null; hidden: boolean; author: string; mine: boolean };
type Data = { post: Post; comments: Comment[]; helped: boolean; admin: boolean };
type Target = { type: 'post' | 'comment'; id: number };
const REASONS: [string, string][] = [['spam', '광고·도배'], ['abuse', '욕설·혐오'], ['privacy', '개인정보 노출 (얼굴·차량번호 포함)'], ['false', '거짓 정보'], ['etc', '기타']];

export default function PostView({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [flagging, setFlagging] = useState<Target | null>(null);
  const [menu, setMenu] = useState<Target | null>(null); // ⋯ for a post or comment
  const [deleting, setDeleting] = useState<Target | null>(null); // the 지우기 confirm sheet
  const [delBusy, setDelBusy] = useState(false);
  const [big, setBig] = useState<string | null>(null); // a photo shown full screen

  async function load() {
    const r = await fetch(`/api/community/posts/${id}`).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return setError(d?.error ?? '글을 불러오지 못했어요.');
    setData(d);
    if (d.post.mine) markTownSeen(); // I've seen the replies to my post
  }
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function call(url: string, method: string, body?: object): Promise<Record<string, unknown> | null> {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => null);
    if (r?.status === 401) { requestLogin('로그인하고 참여할 수 있어요'); return null; }
    const d = await r?.json().catch(() => ({}));
    if (!r?.ok) { setMsg(d?.error ?? '하지 못했어요. 잠시 후 다시 시도해 주세요.'); return null; }
    return d ?? {};
  }

  async function helpful() {
    const d = await call(`/api/community/posts/${id}/helpful`, 'POST');
    if (d && data) { buzz(); setData({ ...data, helped: !!d.added || data.helped, post: { ...data.post, helpful: Number(d.helpful) } }); }
  }
  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    const d = await call(`/api/community/posts/${id}/comments`, 'POST', { body: text });
    setBusy(false);
    if (d) { buzz(); setText(''); setMsg(null); load(); }
  }
  async function flag(reason: string) {
    if (!flagging) return;
    const d = await call('/api/community/flag', 'POST', { ...flagging, reason });
    setFlagging(null);
    if (d) setMsg('신고했어요. 3명이 신고하면 숨겨지고 운영자가 확인해요.');
  }
  async function block(t: Target) {
    setMenu(null);
    if (!confirm('이 사람의 글과 댓글을 모두 안 보이게 할까요? 내 정보에서 풀 수 있어요.')) return;
    if (await call('/api/community/blocks', 'POST', t)) {
      await loadCommunityMe(true);
      if (t.type === 'post') router.push('/town'); else load();
    }
  }
  async function remove() {
    if (!deleting || delBusy) return;
    const t = deleting;
    setDelBusy(true);
    const url = t.type === 'post' ? `/api/community/posts/${t.id}` : `/api/community/comments/${t.id}`;
    const ok = await call(url, 'DELETE');
    setDelBusy(false); setDeleting(null);
    if (ok) { if (t.type === 'post') router.push('/town'); else load(); }
  }

  if (error) return <div className="page"><div className="cm-top"><Link href="/town">‹ 동네</Link></div><p className="muted">{error}</p></div>;
  if (!data) return <div className="page"><div className="cm-top"><Link href="/town">‹ 동네</Link></div><div className="skeleton card-skel" /></div>;
  const { post, comments } = data, now = Date.now(), tag = postTag(post);
  const menuMine = menu && (menu.type === 'post' ? post.mine : comments.find(c => c.id === menu.id)?.mine);

  return (
    <div className="page">
      <div className="cm-top">
        <Link href="/town">‹ 동네</Link>
        <button className="link-btn" aria-label="더 보기" onClick={() => setMenu({ type: 'post', id: post.id })}>⋯</button>
      </div>
      <div className="card">
        <div className="cm-pm">
          <b>{post.place.startsWith('bus_stop:') ? <Bus size={14} aria-hidden /> : post.place.startsWith('dong:') ? <MapPin size={14} aria-hidden /> : post.place === BOARD.key ? <Megaphone size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />} {post.place === BOARD.key ? <Link href="/town/board">{post.placeName}</Link> : post.placeName}</b> · <span className={`cm-cat ${post.category}`}>{kindEmoji(post.category)} {kindLabel(post.category)}</span>
          {' · '}{post.handle ?? '익명'} · {agoText(Date.parse(post.createdAt), now)}{post.hidden ? ' · 숨김' : ''}{spotPast(post, now) ? ' · 지난 제보' : ''}
        </div>
        {post.title && <h2 className="pv-title">{post.title}</h2>}
        {post.at && (
          <div className="pv-at">
            <MapPin size={14} aria-hidden /> <span className="grow">{post.spot ?? '고른 위치'}</span>
            <a href={`https://map.kakao.com/link/map/${encodeURIComponent(post.title ?? post.placeName)},${post.at.lat},${post.at.lng}`} target="_blank" rel="noopener noreferrer">카카오맵에서 보기</a>
          </div>
        )}
        {post.photos.length > 0 && (
          <div className="pv-photos">
            {post.photos.map((k, i) => (
              <button key={k} onClick={() => setBig(k)} aria-label={`사진 ${i + 1} 크게 보기`}>
                <img src={data.admin && post.hidden ? `/api/admin/community/photo?key=${k}` : photoUrl(k)} alt={`사진 ${i + 1}`} />
              </button>
            ))}
          </div>
        )}
        {post.body && <div className="cm-pt cm-body">{post.body}</div>}
        {tag && <div className="cm-pf"><span className="pill">{tag}</span></div>}
        <div className="rp-acts" style={{ marginTop: 14 }}>
          <button className="btn ghost" aria-pressed={data.helped} onClick={helpful}><ThumbsUp size={16} aria-hidden /> 도움됐어요 {post.helpful}</button>
          {!post.mine && <button className="btn ghost" style={{ flex: 'none' }} onClick={() => setFlagging({ type: 'post', id: post.id })}>신고</button>}
        </div>
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}

      <div className="section-title"><span>댓글 {comments.length}</span></div>
      <div className="card" style={{ padding: '4px 16px' }}>
        {!comments.length && <p className="muted" style={{ margin: '12px 0' }}>아직 댓글이 없어요.</p>}
        {comments.map(c => (
          <div className="cm-cmt" key={c.id}>
            <span className="cm-av" aria-hidden>{c.mine ? '🙂' : '💬'}</span>
            <div className="grow">
              <div className="n">{c.handle ?? '익명'}{c.author === post.author ? ' · 글쓴이' : ''} <span>· {agoText(Date.parse(c.createdAt), now)}{c.hidden ? ' · 숨김' : ''}</span></div>
              <div className="x">{c.body}</div>
            </div>
            <button className="link-btn rp-flag" aria-label="댓글 더 보기" onClick={() => setMenu({ type: 'comment', id: c.id })}>⋯</button>
          </div>
        ))}
      </div>
      <div style={{ height: 80 }} />

      <form className="cm-composer" onSubmit={e => { e.preventDefault(); send(); }}>
        <input className="in" value={text} onChange={e => setText(e.target.value)} maxLength={COMMENT_MAX} placeholder={`댓글 쓰기 (${COMMENT_MAX}자)`} aria-label="댓글" />
        <button className="btn" disabled={busy || !text.trim()}>{busy ? '…' : '올리기'}</button>
      </form>

      {menu && (
        <Sheet label="더 보기" onClose={() => setMenu(null)}>
          <div className="sheet-actions" style={{ flexDirection: 'column', position: 'static', margin: 0, padding: 0 }}>
            {(menuMine || data.admin) && <button className="btn ghost block" onClick={() => { setDeleting(menu); setMenu(null); }}>{menu.type === 'post' ? '글 지우기' : '댓글 지우기'}</button>}
            {!menuMine && <button className="btn ghost block" onClick={() => { setFlagging(menu); setMenu(null); }}>신고하기</button>}
            {!menuMine && <button className="btn ghost block" onClick={() => block(menu)}>이 사람 차단하기</button>}
            <button className="btn block" onClick={() => setMenu(null)}>닫기</button>
          </div>
        </Sheet>
      )}
      {deleting && (
        <DeleteSheet type={deleting.type} comments={deleting.type === 'post' ? comments.length : 0} busy={delBusy}
          onDelete={remove} onClose={() => setDeleting(null)} />
      )}
      {big && (
        <button className="pv-big" onClick={() => setBig(null)} aria-label="사진 닫기">
          <img src={data.admin && post.hidden ? `/api/admin/community/photo?key=${big}` : photoUrl(big)} alt="" />
        </button>
      )}
      {flagging && (
        <Sheet label="신고" onClose={() => setFlagging(null)}>
          <h2>왜 신고하나요?</h2>
          <p className="muted" style={{ fontSize: 13 }}>3명이 신고하면 바로 숨겨지고, 운영자가 확인해요. <Link href="/community-rules">이용규칙</Link></p>
          <div style={{ display: 'grid', gap: 8 }}>
            {REASONS.map(([k, t]) => <button key={k} className="btn ghost block" onClick={() => flag(k)}>{t}</button>)}
          </div>
        </Sheet>
      )}
    </div>
  );
}
