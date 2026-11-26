'use client';
// 내가 쓴 글·댓글. Only I can see this list (there are no profile pages).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { agoText, snippet, type PostRow } from '@/lib/community.ts';
import PostList from '@/components/PostList.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type MyComment = { id: number; postId: number; body: string; createdAt: string; hidden: boolean; placeName: string; postBody: string };

export default function MyActivity() {
  const t = useT();
  const [data, setData] = useState<{ posts: (PostRow & { hidden: boolean })[]; comments: MyComment[] } | null | false>(null);
  useEffect(() => { fetch('/api/community/activity').then(r => (r.ok ? r.json() : false)).then(setData, () => setData(false)); }, []);
  const now = Date.now();
  return (
    <div className="page">
      <div className="cm-top"><Link href="/me">‹ {t('tab.me')}</Link></div>
      <h1>{t('town.mine.title')}</h1>
      {data === null ? <div className="skeleton card-skel" /> : data === false ? (
        <div className="card"><p className="muted" style={{ marginTop: 0 }}>{t('town.mine.login')}</p><a className="btn block google" href="/login?go=1">{t('common.google')}</a></div>
      ) : (
        <>
          <div className="section-title"><span>{t('town.mine.posts', { n: data.posts.length })}</span></div>
          <PostList posts={data.posts} empty={t('town.mine.noPosts')} />
          {data.posts.some(p => p.hidden) && <p className="muted" style={{ fontSize: 12 }}>{t('town.mine.hiddenNote')}</p>}
          <div className="section-title"><span>{t('town.comments', { n: data.comments.length })}</span></div>
          {data.comments.length ? (
            <div className="card cm-posts">
              {data.comments.map(c => (
                <Link key={c.id} className="cm-post" href={`/town/${c.postId}`}>
                  <div className="cm-pm"><b>{c.placeName}</b> · {snippet(c.postBody, 24)} · {agoText(Date.parse(c.createdAt), now, t)}{c.hidden ? ` · ${t('town.hidden')}` : ''}</div>
                  <div className="cm-pt">{snippet(c.body, 90)}</div>
                </Link>
              ))}
            </div>
          ) : <div className="card"><p className="muted" style={{ margin: 0 }}>{t('town.mine.noComments')}</p></div>}
        </>
      )}
    </div>
  );
}
