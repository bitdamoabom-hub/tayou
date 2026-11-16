'use client';
// Android app: FCM notifications can't carry action buttons, so a tapped alert opens /bus?…&again=<alert id> and this button
// does what the web push's "놓쳤어요, 다음 차도 알려줘" action does (POST /api/alerts/<id>/again, paid plan only).
import { useState } from 'react';
import UpgradeLink from '@/components/UpgradeLink.tsx';

export default function AgainButton({ alertId, plate }: { alertId: string; plate: string | null }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);

  async function again() {
    setState('busy'); setError(null);
    const r = await fetch(`/api/alerts/${alertId}/again`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plate }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (r?.ok) return setState('done');
    setState('idle');
    setError({ text: d?.error ?? '다시 시도해 주세요.', upgrade: d?.upgrade === true });
  }

  if (state === 'done') return <p className="muted">1시간 안에 오는 다음 버스를 지켜볼게요.</p>;
  return (
    <div style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
      <button className="btn ghost block" onClick={again} disabled={state === 'busy'}>놓쳤어요, 다음 차도 알려줘</button>
      {error && <p className="error">{error.text}</p>}
      {error?.upgrade && <UpgradeLink />}
    </div>
  );
}
