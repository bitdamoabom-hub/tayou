'use client';
// 길 위 이야기: a list of posts — who (닉네임), when · where, the first line bold and two more, category · 도움됐어요 · 댓글, and a
// category tile where a photo would sit (no photos: spec 2026-11-20-town-map-design.md). A tap opens /town/<id>.
import Link from 'next/link';
import { agoText, CATEGORIES, type PostRow } from '@/lib/community.ts';
import { CircleHelp, Megaphone, MessageCircle, Search, ShieldAlert, ThumbsUp, Utensils, type LucideIcon } from 'lucide-react';

export const CAT_ICON: Record<string, LucideIcon> = { food: Utensils, news: Megaphone, question: CircleHelp, lost: Search, safety: ShieldAlert };

/** The extra line a 분실물 or 맛집·카페 post carries. */
export function postTag(p: PostRow): string | null {
  if (p.category === 'lost') return [p.routeName, p.happenedAt ? `${p.happenedAt}쯤` : null].filter(Boolean).join(' · ') || null;
  if (p.category === 'food' && p.walkMin !== null) return p.place.startsWith('dong:') ? `🚶 걸어서 ${p.walkMin}분` : `🚶 정류장에서 ${p.walkMin}분`;
  return null;
}

const tone = (key: string) => [...key].reduce((n, c) => n + c.charCodeAt(0), 0) % 6;

export default function PostList({ posts, showPlace = true, empty, more }: { posts: PostRow[]; showPlace?: boolean; empty?: string; more?: React.ReactNode }) {
  const now = Date.now();
  if (!posts.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>{empty ?? '아직 이야기가 없어요. 첫 글을 남겨 보세요.'}</p></div>;
  return (
    <div className="card cm-posts">
      {posts.map(p => {
        const c = CATEGORIES[p.category], tag = postTag(p), Icon = CAT_ICON[p.category] ?? MessageCircle;
        const [first, ...rest] = p.body.trim().split('\n');
        return (
          <Link key={p.id} className="cm-post tw-post" href={`/town/${p.id}`}>
            <div className="tw-main">
              <div className="tw-who"><span className={`tw-av t${tone(p.author)}`} aria-hidden>{p.handle?.[0] ?? '?'}</span><b>{p.handle}</b></div>
              <div className="cm-pm">{agoText(Date.parse(p.createdAt), now)}{showPlace && <> · {p.placeName}</>}</div>
              <div className="tw-pt">{first}</div>
              {rest.join(' ').trim() && <div className="tw-pb">{rest.join(' ').trim()}</div>}
              <div className="cm-pf">
                <span aria-label={`도움됐어요 ${p.helpful}`}><ThumbsUp size={13} aria-hidden /> {p.helpful}</span>
                <span aria-label={`댓글 ${p.comments}`}><MessageCircle size={13} aria-hidden /> {p.comments}</span>
                <span className={`tw-cat ${p.category}`}>{c?.label ?? '이야기'}</span>
                {tag && <span className="pill">{tag}</span>}
              </div>
            </div>
            <span className={`tw-thumb ${p.category}`} aria-hidden><Icon size={24} /></span>
          </Link>
        );
      })}
      {more}
    </div>
  );
}
