'use client';
// Android app: FCM notifications can't carry action buttons, so a tapped alert opens /bus?…&again=<alert id> and this button
// does what the web push's "놓쳤어요, 다음 차도 알려줘" action does (POST /api/alerts/<id>/again, paid plan only).
import { useState } from 'react';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { useT } from '@/lib/i18n/client.tsx';

export default function AgainButton({ alertId, plate }: { alertId: string; plate: string | null }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);

  async function again() {
    setState('busy'); setError(null);
    const r = await fetch(`/api/alerts/${alertId}/again`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plate }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (r?.ok) return setState('done');
    setState('idle');
    setError({ text: d?.error ?? t('alerts.again.err'), upgrade: d?.upgrade === true });
  }

  if (state === 'done') return <p className="muted">{t('alerts.again.done')}</p>;
  return (
    <div style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
      <button className="btn ghost block" onClick={again} disabled={state === 'busy'}>{t('alerts.again.btn')}</button>
      {error && <p className="error">{error.text}</p>}
      {error?.upgrade && <UpgradeLink />}
    </div>
  );
}
