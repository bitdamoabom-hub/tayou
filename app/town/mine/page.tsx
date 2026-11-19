'use client';
// 내가 쓴 글·댓글. Only I can see this list (there are no profile pages).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { agoText, snippet, type PostRow } from '@/lib/community.ts';
import PostList from '@/components/PostList.tsx';

type MyComment = { id: number; postId: number; body: string; createdAt: string; hidden: boolean; placeName: string; postBody: string };

export default function MyActivity() {
  const [data, setData] = useState<{ posts: (PostRow & { hidden: boolean })[]; comments: MyComment[] } | null | false>(null);
  useEffect(() => { fetch('/api/community/activity').then(r => (r.ok ? r.json() : false)).then(setData, () => setData(false)); }, []);
  const now = Date.now();
  return (
    <div className="page">
      <div className="cm-top"><Link href="/me">‹ 내 정보</Link></div>
      <h1>내가 쓴 글·댓글</h1>
      {data === null ? <div className="skeleton card-skel" /> : data === false ? (
        <div className="card"><p className="muted" style={{ marginTop: 0 }}>로그인하면 볼 수 있어요.</p><a className="btn block google" href="/login?go=1">Google로 시작하기</a></div>
      ) : (
        <>
          <div className="section-title"><span>글 {data.posts.length}</span></div>
          <PostList posts={data.posts} empty="아직 쓴 글이 없어요." />
          {data.posts.some(p => p.hidden) && <p className="muted" style={{ fontSize: 12 }}>신고가 쌓여 숨겨진 글은 운영자가 확인할 때까지 다른 사람에게 보이지 않아요.</p>}
          <div className="section-title"><span>댓글 {data.comments.length}</span></div>
          {data.comments.length ? (
            <div className="card cm-posts">
              {data.comments.map(c => (
                <Link key={c.id} className="cm-post" href={`/town/${c.postId}`}>
                  <div className="cm-pm"><b>{c.placeName}</b> · {snippet(c.postBody, 24)} · {agoText(Date.parse(c.createdAt), now)}{c.hidden ? ' · 숨김' : ''}</div>
                  <div className="cm-pt">{snippet(c.body, 90)}</div>
                </Link>
              ))}
            </div>
          ) : <div className="card"><p className="muted" style={{ margin: 0 }}>아직 쓴 댓글이 없어요.</p></div>}
        </>
      )}
    </div>
  );
}
