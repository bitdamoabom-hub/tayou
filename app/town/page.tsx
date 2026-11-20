'use client';
// 동네 탭: my places (favorites + alerts) × category. Reports of the last hour on top, then posts, newest first.
// Design: docs/design/community-on-app.html (동네 탭 screens). Spec: docs/superpowers/specs/2026-11-19-community-plan.md §3
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CATEGORIES, groupByPlace, type PostRow, type ReportGroup, type ReportRow } from '@/lib/community.ts';
import { markTownSeen, useCommunityMe, useMyPlaces } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { sceneAt, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';
import PostList from '@/components/PostList.tsx';
import WriteSheet from '@/components/WriteSheet.tsx';
import { ReportList } from '@/components/ReportSheet.tsx';
import { Bus, PenLine, TrainFront } from 'lucide-react';

const CATS: [string, string][] = [['all', '전체'], ['report', '제보'], ...Object.entries(CATEGORIES).map(([k, c]) => [k, c.label] as [string, string])];
type Feed = { groups: ReportGroup[]; posts: PostRow[]; more: boolean };

function TownHero({ n }: { n: number | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const scene: Scene | null = now === null ? null : sceneAt(new Date(now));
  const svg = useMemo(() => (scene ? skySvg(scene, 'clear') : ''), [scene]);
  return (
    <header className={`hh sub-sky rh${scene ? ` sky-${scene}` : ''}`}>
      {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
      <div className="rh-body">
        <div className="rh-k">동네</div>
        <div className="rh-big">내 길 위<br />이야기</div>
        <div className="rh-sub">{n ? `즐겨찾기·알림 정류장과 역 ${n}곳에서 모았어요` : '정류장이나 역을 즐겨찾기하면 여기 모여요'}</div>
      </div>
    </header>
  );
}

export default function TownPage() {
  const router = useRouter();
  const places = useMyPlaces();
  const { me } = useCommunityMe();
  const [pick, setPick] = useState<string | null>(null); // one place, or null = all of mine
  const [cat, setCat] = useState('all');
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState(false);
  const [writing, setWriting] = useState(false);
  const keys = (pick ? [pick] : (places ?? []).map(p => p.key)).join(',');

  useEffect(() => { markTownSeen(); }, []);

  async function load(before?: number) {
    const q = new URLSearchParams({ keys, cat });
    if (before) q.set('before', String(before));
    const d = await fetch(`/api/community/feed?${q}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (!d) return setError(true);
    setError(false);
    const groups = groupByPlace(d.reports as (ReportRow & { place: string; placeName: string })[]);
    setFeed(f => (before && f ? { groups: f.groups, posts: [...f.posts, ...d.posts], more: d.more } : { groups, posts: d.posts, more: d.more }));
  }
  useEffect(() => {
    if (places === undefined) return;
    setFeed(null);
    if (keys) load(); else setFeed({ groups: [], posts: [], more: false });
    // load reads keys and cat
  }, [places === undefined, keys, cat]); // eslint-disable-line react-hooks/exhaustive-deps

  const write = () => (me === null ? requestLogin('글은 로그인하고 쓸 수 있어요') : setWriting(true));
  const showReports = cat === 'all' || cat === 'report';
  const label = CATEGORIES[cat]?.label;

  return (
    <div className="page">
      <TownHero n={places?.length ?? null} />
      <div className="sub-over">
        <div className="card" style={{ display: 'grid', gap: 10 }}>
          <div className="cm-cats place" role="group" aria-label="장소">
            <button aria-pressed={pick === null} onClick={() => setPick(null)}>내 장소 전체</button>
            {(places ?? []).map(p => (
              <button key={p.key} aria-pressed={pick === p.key} onClick={() => setPick(p.key)}>{p.mode === 'bus' ? <Bus size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />} {p.name}</button>
            ))}
          </div>
          <div className="cm-cats" role="group" aria-label="이야기 종류">
            {CATS.map(([k, t]) => <button key={k} aria-pressed={cat === k} onClick={() => setCat(k)}>{t}</button>)}
          </div>
          {!!places?.length && <button className="btn block" onClick={write}><PenLine size={16} aria-hidden /> 글쓰기</button>}
        </div>
      </div>

      {places !== undefined && !places.length && (
        <div className="card">
          <p style={{ marginTop: 0, lineHeight: 1.6 }}>정류장이나 역을 <b>즐겨찾기</b>하거나 <b>알림</b>을 만들면, 그곳의 제보와 이야기가 여기 모여요.</p>
          <Link className="btn block" href="/">홈에서 정류장 고르기</Link>
        </div>
      )}
      {error && <p className="error">불러오지 못했어요. 잠시 후 다시 열어 주세요.</p>}

      {cat === 'lost' && (
        <div className="card cm-note">🔎 잃어버린 물건은 여기 글과 함께 <b>버스 회사·역 유실물센터</b>에도 알려 보세요. 노선과 시각을 적으면 찾기 쉬워요.</div>
      )}

      {!!places?.length && (feed === null ? <div className="skeleton card-skel" /> : (
        <>
          {showReports && (
            <>
              <div className="section-title"><span>지금 내 길 제보 · 1시간</span></div>
              <ReportList groups={feed.groups} onChange={() => load()} />
            </>
          )}
          {cat !== 'report' && (
            <>
              <div className="section-title"><span>{label ?? '이야기'}{label && feed.posts.length ? ` · ${feed.posts.length}${feed.more ? '+' : ''}` : ''}</span><span className="muted" style={{ fontWeight: 500 }}>새것부터</span></div>
              <PostList posts={feed.posts} empty={label ? `아직 ${label} 글이 없어요.` : undefined}
                more={feed.more && <button className="cm-more" onClick={() => load(feed.posts[feed.posts.length - 1]?.id)}>더 보기</button>} />
            </>
          )}
        </>
      ))}

      {writing && places && (
        <WriteSheet places={places} place={pick} category={CATEGORIES[cat] ? cat : undefined}
          onClose={() => setWriting(false)} onSaved={id => { setWriting(false); router.push(`/town/${id}`); }} />
      )}
    </div>
  );
}
