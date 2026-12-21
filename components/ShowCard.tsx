'use client';
// 큰 글씨 한글 보여주기 카드: 버스·택시 기사님이나 주변 사람에게 목적지·하차 정류장을 한눈에 보여 줄 때 사용.
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';

export type ShowCardData = { ko: string; sub?: string | null; prompt?: string };

export default function ShowCard({ ko, sub, prompt, onClose }: ShowCardData & { onClose: () => void }) {
  const t = useT();
  const [closing, setClosing] = useState(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  // closes faster (120 ms) than it opens (180 ms), see .showcard-bg.closing
  const close = () => { setClosing(true); setTimeout(() => onCloseRef.current(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 120); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={`showcard-bg${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label={t('route.showCard')} onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="showcard">
        <button type="button" className="showcard-x" onClick={close} aria-label={t('common.close')}><X size={24} aria-hidden /></button>
        {prompt && <p className="showcard-prompt" lang="ko">{prompt}</p>}
        <div className="showcard-ko" lang="ko">{ko}</div>
        {sub && <p className="showcard-sub">{sub}</p>}
        <button type="button" className="btn block showcard-close" onClick={close}>{t('common.close')}</button>
      </div>
    </div>
  );
}
