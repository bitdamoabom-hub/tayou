'use client';
// 길 위 이야기: a list of posts — who (닉네임), when · where, the first line bold and two more, category · 도움됐어요 · 댓글, and a
// the first photo (or a category tile). Map reports past their time get 지난 제보. A tap opens /town/<id>.
import Link from 'next/link';
import { agoText, BOARD, kindLabel, photoUrl, spotPast, type PostRow } from '@/lib/community.ts';
import type { Tr } from '@/lib/i18n/index.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { BusFront, Car, CircleHelp, Construction, Dog, Heart, Megaphone, MessageCircle, Search, ShieldAlert, ShoppingBag, Siren, ThumbsUp, Utensils, Wallet,
  type LucideIcon } from 'lucide-react';

export const CAT_ICON: Record<string, LucideIcon> = { food: Utensils, life: ShoppingBag, daily: Heart, news: Megaphone, question: CircleHelp,
  lost: Search, safety: ShieldAlert, parking: Siren, hazard: Construction, animal: Dog, found: Wallet, stop_issue: BusFront, boarding: Car };

/** The extra line a 분실물 or 맛집·카페 post carries. */
export function postTag(p: PostRow, t: Tr): string | null {
  if (p.category === 'lost') return [p.routeName, p.happenedAt ? t('town.tagAround', { time: p.happenedAt }) : null].filter(Boolean).join(' · ') || null;
  if (p.category === 'food' && p.walkMin !== null) return t(p.place.startsWith('dong:') ? 'town.tagWalk' : 'town.tagFromStop', { n: p.walkMin });
  return null;
}

const tone = (key: string) => [...key].reduce((n, c) => n + c.charCodeAt(0), 0) % 6;

export default function PostList({ posts, showPlace = true, empty, more }: { posts: PostRow[]; showPlace?: boolean; empty?: string; more?: React.ReactNode }) {
  const t = useT();
  const now = Date.now();
  if (!posts.length) return <div className="card"><p className="muted" style={{ margin: 0 }}>{empty ?? t('town.listEmpty')}</p></div>;
  return (
    <div className="card cm-posts">
      {posts.map(p => {
        const tag = postTag(p, t), Icon = CAT_ICON[p.category] ?? MessageCircle, photo = p.photos?.[0];
        const lines = p.body.trim().split('\n');
        const first = p.title ?? lines[0], rest = p.title ? lines : lines.slice(1);
        return (
          <Link key={p.id} className="cm-post tw-post" href={`/town/${p.id}`}>
            <div className="tw-main">
              <div className="tw-who"><span className={`tw-av t${tone(p.author)}`} aria-hidden>{p.handle?.[0] ?? '?'}</span><b>{p.handle}</b></div>
              <div className="cm-pm">{agoText(Date.parse(p.createdAt), now, t)}{showPlace && <> · {p.place === BOARD.key ? t('town.board.name') : p.placeName}</>}</div>
              <div className="tw-pt">{first}</div>
              {rest.join(' ').trim() && <div className="tw-pb">{rest.join(' ').trim()}</div>}
              <div className="cm-pf">
                <span aria-label={t('town.helpful', { n: p.helpful })}><ThumbsUp size={13} aria-hidden /> {p.helpful}</span>
                <span aria-label={t('town.comments', { n: p.comments })}><MessageCircle size={13} aria-hidden /> {p.comments}</span>
                <span className={`tw-cat ${p.category}`}>{kindLabel(p.category, t)}</span>
                {spotPast(p, now) && <span className="pill">{t('town.past')}</span>}
                {tag && <span className="pill">{tag}</span>}
              </div>
            </div>
            {photo ? <img className="tw-thumb" src={photoUrl(photo)} loading="lazy" alt="" />
              : <span className={`tw-thumb ${p.category}`} aria-hidden><Icon size={24} /></span>}
          </Link>
        );
      })}
      {more}
    </div>
  );
}
