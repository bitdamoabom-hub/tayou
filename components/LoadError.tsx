// "X을 불러오지 못했어요 · 다시 시도": where a screen's own data failed to load (not "logged out", not "nothing here").
'use client';
import { useT } from '@/lib/i18n/client.tsx';

export default function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  const t = useT();
  return (
    <div className="card load-err" role="alert">
      <span>{t('common.loadError', { what })}</span>
      <button className="btn ghost" onClick={onRetry}>{t('common.retry')}</button>
    </div>
  );
}
