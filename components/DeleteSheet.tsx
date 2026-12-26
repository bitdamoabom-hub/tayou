'use client';
// "글 지우기" / "댓글 지우기" / "제보 지우기" confirm sheet. Design: the user's 글 삭제 모달 (11-23).
import { FileText, Megaphone, MessageSquare, Trash2 } from 'lucide-react';
import ConfirmSheet from './ConfirmSheet.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type Props = { type: 'post' | 'comment' | 'report'; comments?: number; onDelete: () => Promise<unknown>; onClose: () => void };

export default function DeleteSheet({ type, comments = 0, onDelete, onClose }: Props) {
  const t = useT();
  const Icon = { post: FileText, comment: MessageSquare, report: Megaphone }[type];
  const what = type === 'post' && comments ? t('alerts.del.postWithComments', { n: comments }) : t(`alerts.del.${type}`);
  return (
    <ConfirmSheet title={t(`alerts.del.${type}Title`)} lead={t(`alerts.del.${type}Lead`)} icon={Trash2} go={t('alerts.del.go')} going={t('alerts.deleting')} onGo={onDelete} onClose={onClose}>
      <div className="dl-box">
        <span className="dl-ic" aria-hidden><Icon size={22} strokeWidth={1.8} /></span>
        <span>{what}</span>
      </div>
    </ConfirmSheet>
  );
}
