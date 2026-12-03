'use client';
// "글 지우기" / "댓글 지우기" / "제보 지우기" confirm sheet (replaces the browser confirm()). Design: the user's 글 삭제 모달 (11-23).
import { FileText, Megaphone, MessageSquare, Trash2 } from 'lucide-react';
import Sheet from './Sheet.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type Props = { type: 'post' | 'comment' | 'report'; comments?: number; busy: boolean; onDelete: () => void; onClose: () => void };

export default function DeleteSheet({ type, comments = 0, busy, onDelete, onClose }: Props) {
  const t = useT();
  const Icon = { post: FileText, comment: MessageSquare, report: Megaphone }[type];
  const what = type === 'post' && comments ? t('alerts.del.postWithComments', { n: comments }) : t(`alerts.del.${type}`);
  const title = t(`alerts.del.${type}Title`);
  return (
    <Sheet label={title} onClose={onClose}>
      <div className="dl">
        <h2>{title}</h2>
        <p className="dl-lead">{t(`alerts.del.${type}Lead`)}</p>
        <div className="dl-box">
          <span className="dl-ic" aria-hidden><Icon size={22} strokeWidth={1.8} /></span>
          <span>{what}</span>
        </div>
        <button className="btn block dl-go" disabled={busy} onClick={onDelete}>
          <Trash2 size={20} aria-hidden /> {busy ? t('alerts.deleting') : t('alerts.del.go')}
        </button>
        <button className="btn ghost block dl-close" disabled={busy} onClick={onClose}>{t('common.close')}</button>
      </div>
    </Sheet>
  );
}
