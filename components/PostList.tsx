'use client';
// 길 위 이야기: a list of posts (place · category · when, the text, 💬 and 도움됐어요). A tap opens /town/<id>.
import Link from 'next/link';
import { agoText, CATEGORIES, snippet, type PostRow } from '@/lib/community.ts';

/** The extra line a 분실물 or 맛집·카페 post carries. */
export function postTag(p: PostRow): string | null {
  if (p.category === 'lost') return [p.routeName, p.happenedAt ? `${p.happenedAt}쯤` : null].filter(Boolean).join(' · ') || null;
  if (p.category === 'food' && p.walkMin !== null) return `🚶 정류장에서 ${p.walkMin}분`;
  return null;
}

export default function PostList({ posts, showPlace = true, empty, more }: { posts: PostRow[]; showPlace?: boolean; empty?: string; more?: React.ReactNode }) {
  const now = Date.now();
  if (!posts.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>{empty ?? '아직 이야기가 없어요. 첫 글을 남겨 보세요.'}</p></div>;
  return (
    <div className="card cm-posts">
      {posts.map(p => {
        const c = CATEGORIES[p.category], tag = postTag(p);
        return (
          <Link key={p.id} className="cm-post" href={`/town/${p.id}`}>
            <div className="cm-pm">{showPlace && <><b>{p.placeName}</b> · </>}<span className={`cm-cat ${p.category}`}>{c?.label ?? '이야기'}</span> · {agoText(Date.parse(p.createdAt), now)}</div>
            <div className="cm-pt">{snippet(p.body, 90)}</div>
            <div className="cm-pf">{tag && <span className="pill">{tag}</span>}<span>💬 {p.comments}</span><span>도움됐어요 {p.helpful}</span></div>
          </Link>
        );
      })}
      {more}
    </div>
  );
}
