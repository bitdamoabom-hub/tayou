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

export default function BoardPage() {
  const router = useRouter();
  const { me } = useCommunityMe();
  const [posts, setPosts] = useState<PostRow[] | null | false>(null);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    fetch(`/api/community/place?key=${encodeURIComponent(BOARD.key)}`).then(r => (r.ok ? r.json() : null))
      .then(d => setPosts(d?.posts ?? false), () => setPosts(false));
  }, []);
  const write = () => (me ? setWriting(true) : requestLogin('문의·건의는 로그인하고 남길 수 있어요'));

  return (
    <div className="page">
      <div className="cm-top"><Link href="/me">‹ 내 정보</Link></div>
      <h1>{BOARD.name}</h1>
      <p className="muted bd-lead">불편한 점, 고쳐 줬으면 하는 것, 있었으면 하는 기능을 남겨 주세요. 운영자가 댓글로 답해요.
        <b> 누구나 볼 수 있는 글</b>이라 전화번호·이메일 같은 개인정보는 쓰지 마세요.</p>
      <button className="btn block bd-write" onClick={write}><MessageSquarePlus size={18} aria-hidden /> 문의·건의 쓰기</button>
      {posts === null ? <div className="skeleton card-skel" />
        : posts === false ? <p className="error">글을 불러오지 못했어요.</p>
        : <PostList posts={posts} showPlace={false} empty="아직 올라온 문의가 없어요. 첫 글을 남겨 주세요." />}
      {writing && (
        <WriteSheet board places={[{ key: BOARD.key, name: BOARD.name, mode: 'dong' }]} place={BOARD.key} category="question"
          onClose={() => setWriting(false)} onSaved={id => { setWriting(false); router.push(`/town/${id}`); }} />
      )}
    </div>
  );
}
