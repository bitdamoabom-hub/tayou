'use client';
// 운영자 · 신고된 글: everything flagged, newest first. Hide / show / delete it, or stop its writer (쓰기 정지).
// Only ADMIN_USER_IDS get data from /api/admin/community; everyone else sees "운영자만".
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { agoText, snippet } from '@/lib/community.ts';

type Item = { type: 'report' | 'post' | 'comment'; id: number; flags: number; at: string; reasons: string[]; text: string; place: string | null;
  hidden: boolean; userId: number; postId: number | null; banned: boolean; photos: string[] | null };
const TYPE = { report: '제보', post: '글', comment: '댓글' };
const REASON: Record<string, string> = { spam: '광고', abuse: '욕설', privacy: '개인정보', false: '거짓', etc: '기타' };

export default function AdminCommunity() {
  const [items, setItems] = useState<Item[] | null | false>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => fetch('/api/admin/community').then(r => (r.ok ? r.json() : null)).then(d => setItems(d ? d.items : false), () => setItems(false));
  useEffect(() => { load(); }, []);

  async function act(body: object, label: string) {
    const r = await fetch('/api/admin/community', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    setMsg(r?.ok ? label : '하지 못했어요.');
    load();
  }

  const now = Date.now();
  return (
    <div className="page">
      <div className="cm-top"><Link href="/me">‹ 내 정보</Link></div>
      <h1>신고된 글</h1>
      {msg && <p className="muted" role="status">{msg}</p>}
      {items === null ? <div className="skeleton card-skel" /> : items === false ? <p className="muted">운영자만 볼 수 있어요.</p>
        : !items.length ? <div className="card"><p className="muted" style={{ margin: 0 }}>신고된 것이 없어요.</p></div> : (
          <div className="card cm-posts">
            {items.map(it => (
              <div className="cm-post" key={`${it.type}-${it.id}`}>
                <div className="cm-pm">
                  <b>{TYPE[it.type]}</b> · {it.place ?? ''} · 신고 {it.flags} ({it.reasons.map(r => REASON[r] ?? r).join(', ')}) · {agoText(Date.parse(it.at), now)}
                  {it.hidden ? ' · 숨김' : ''}{it.banned ? ' · 쓰기 정지됨' : ''}
                </div>
                <div className="cm-pt">{snippet(it.text, 200)}</div>
                {it.photos && <div className="pv-photos">{it.photos.map(k => <img key={k} src={`/api/admin/community/photo?key=${k}`} alt="신고된 글의 사진" />)}</div>}
                <div className="cm-pf">
                  {it.postId && it.type !== 'report' && <Link href={`/town/${it.postId}`}>글 열기</Link>}
                  {it.hidden ? <button className="link-btn" onClick={() => act({ type: it.type, id: it.id, action: 'show' }, '다시 보이게 했어요')}>보이기</button>
                    : <button className="link-btn" onClick={() => act({ type: it.type, id: it.id, action: 'hide' }, '숨겼어요')}>숨기기</button>}
                  <button className="link-btn" style={{ color: 'var(--danger)' }}
                    onClick={() => confirm('지울까요? 되돌릴 수 없어요.') && act({ type: it.type, id: it.id, action: 'delete' }, '지웠어요')}>지우기</button>
                  <button className="link-btn" onClick={() => act({ userId: it.userId, action: it.banned ? 'unban' : 'ban' }, it.banned ? '쓰기 정지를 풀었어요' : '쓰기를 정지했어요')}>
                    {it.banned ? '정지 풀기' : '쓰기 정지'}</button>
                  <button className="link-btn" onClick={() => confirm('이 사람의 닉네임을 자동 이름으로 바꿀까요?') && act({ userId: it.userId, action: 'rename' }, '닉네임을 자동 이름으로 바꿨어요')}>닉네임 바꾸기</button>
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  );
}
