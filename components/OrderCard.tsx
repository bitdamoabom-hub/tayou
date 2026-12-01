'use client';
// Giant Korean order card (extends ShowCard's full-screen modal pattern): lets a traveler pick dishes in their own
// language and flash an unmistakable Korean order sheet to any local restaurant owner.
import { useEffect } from 'react';
import { X } from 'lucide-react';
import { formatKrw, type BuiltOrder } from '@/lib/food-order.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

export default function OrderCard({ order, onClose }: { order: BuiltOrder; onClose: () => void }) {
  const t = useT();
  const lang = useLang();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  const localSummary = lang === 'ko'
    ? null
    : order.lines.map(l => `${l.local} ×${l.qty}`).join(' · ');

  return (
    <div
      className="showcard-bg"
      role="dialog"
      aria-modal="true"
      aria-label={t('food.orderCardTitle')}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="showcard ordercard">
        <button type="button" className="showcard-x" onClick={onClose} aria-label={t('common.close')}>
          <X size={24} aria-hidden />
        </button>
        <p className="showcard-prompt" lang="ko">사장님, 이렇게 주문할게요!</p>

        <ul className="oc-list" lang="ko">
          {order.lines.map(l => (
            <li key={l.idx} className="oc-row">
              <span className="oc-name">{l.ko}</span>
              <span className="oc-qty">{l.qty}{l.unit}</span>
            </li>
          ))}
        </ul>

        {order.koRequests.length > 0 && (
          <ul className="oc-reqs" lang="ko">
            {order.koRequests.map(r => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}

        {order.totalKrw > 0 && (
          <div className="oc-total">
            <span>{t('food.estTotal')}</span>
            <b>{formatKrw(order.totalKrw)}{order.partialTotal ? '~' : ''}</b>
          </div>
        )}

        {localSummary && <p className="oc-sub">{localSummary}</p>}

        <button type="button" className="btn block showcard-close" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </div>
  );
}
