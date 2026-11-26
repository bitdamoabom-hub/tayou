'use client';
// "집 앞까지 걸어서 N분": set per favorite stop or station (saved to the account). Drives "지금 나가세요".
import { useState } from 'react';
import Sheet from './Sheet.tsx';
import { rich, useT } from '@/lib/i18n/client.tsx';

const MIN = 1, MAX = 30;

export default function WalkSheet({ label, initial, onSave, onClose }: { label: string; initial: number | null; onSave: (min: number | null) => void; onClose: () => void }) {
  const t = useT();
  const [n, setN] = useState(initial ?? 5);
  return (
    <Sheet label={t('bus.walk.label')} full onClose={onClose}>
      <h2>{t('bus.walk.title', { name: label })}</h2>
      <div className="muted">{t('bus.walk.desc')}</div>
      <div className="stepper" role="group" aria-label={t('bus.walk.group')}>
        <button className="tap" onClick={() => setN(x => Math.max(MIN, x - 1))} disabled={n <= MIN} aria-label={t('bus.walk.less')}>−</button>
        <output aria-live="polite">{rich(t('bus.walk.n', { n }))}</output>
        <button className="tap" onClick={() => setN(x => Math.min(MAX, x + 1))} disabled={n >= MAX} aria-label={t('bus.walk.more')}>+</button>
      </div>
      <div className="sheet-actions">
        {initial !== null && <button className="btn ghost" onClick={() => { onSave(null); onClose(); }}>{t('bus.walk.clear')}</button>}
        <button className="btn block" onClick={() => { onSave(n); onClose(); }}>{t('bus.save')}</button>
      </div>
    </Sheet>
  );
}
