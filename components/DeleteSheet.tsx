'use client';
// "글 지우기" / "댓글 지우기" confirm sheet (replaces the browser confirm()). Design: the user's 글 삭제 모달 (11-23).
import { FileText, MessageSquare, Trash2 } from 'lucide-react';
import Sheet from './Sheet.tsx';

type Props = { type: 'post' | 'comment'; comments?: number; busy: boolean; onDelete: () => void; onClose: () => void };

export default function DeleteSheet({ type, comments = 0, busy, onDelete, onClose }: Props) {
  const post = type === 'post';
  const what = post ? (comments ? `게시글과 댓글 ${comments}개가 삭제됩니다.` : '게시글이 삭제됩니다.') : '댓글이 삭제됩니다.';
  return (
    <Sheet label={post ? '글 지우기' : '댓글 지우기'} onClose={onClose}>
      <div className="dl">
        <h2>{post ? '글 지우기' : '댓글 지우기'}</h2>
        <p className="dl-lead">이 {post ? '게시글' : '댓글'}을 삭제하면 복구할 수 없어요.</p>
        <div className="dl-box">
          <span className="dl-ic" aria-hidden>{post ? <FileText size={22} strokeWidth={1.8} /> : <MessageSquare size={22} strokeWidth={1.8} />}</span>
          <span>{what}</span>
        </div>
        <button className="btn block dl-go" disabled={busy} onClick={onDelete}>
          <Trash2 size={20} aria-hidden /> {busy ? '삭제하는 중…' : '삭제하기'}
        </button>
        <button className="btn ghost block dl-close" disabled={busy} onClick={onClose}>닫기</button>
      </div>
    </Sheet>
  );
}
