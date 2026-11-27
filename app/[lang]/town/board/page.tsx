'use client';
// 타유 운영: the board for 문의·건의 (내 정보 › 문의·건의하기). Everyone's posts in one place, newest first; the operator answers
// in comments. Posts are public like any 동네 글. The place is lib/community.ts BOARD.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MessageSquarePlus } from 'lucide-react';
import { BOARD, type PostRow } from '@/lib/community.ts';
import { useCommunityMe } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import PostList from '@/components/PostList.tsx';
import WriteSheet from '@/components/WriteSheet.tsx';
import { leaveSheet } from '@/components/Sheet.tsx';
import { rich, useT } from '@/lib/i18n/client.tsx';

export default function BoardPage() {
  const t = useT();
  const router = useRouter();
  const { me } = useCommunityMe();
  const [posts, setPosts] = useState<PostRow[] | null | false>(null);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    fetch(`/api/community/place?key=${encodeURIComponent(BOARD.key)}`).then(r => (r.ok ? r.json() : null))
      .then(d => setPosts(d?.posts ?? false), () => setPosts(false));
  }, []);
  const write = () => (me ? setWriting(true) : requestLogin('login.why.ask'));

  return (
    <div className="page">
      <div className="cm-top"><Link href="/me">‹ {t('tab.me')}</Link></div>
      <h1>{t('town.board.name')}</h1>
      <p className="muted bd-lead">{rich(t('town.board.lead'))}</p>
      <button className="btn block bd-write" onClick={write}><MessageSquarePlus size={18} aria-hidden /> {t('town.board.write')}</button>
      {posts === null ? <div className="skeleton card-skel" />
        : posts === false ? <p className="error">{t('town.loadPostFail')}</p>
        : <PostList posts={posts} showPlace={false} empty={t('town.board.empty')} />}
      {writing && (
        // the name is only shown: the server stores BOARD.name for board posts
        <WriteSheet board places={[{ key: BOARD.key, name: t('town.board.name'), mode: 'dong' }]} place={BOARD.key} category="question"
          onClose={() => setWriting(false)} onSaved={id => leaveSheet(() => router.push(`/town/${id}`))} />
      )}
    </div>
  );
}
