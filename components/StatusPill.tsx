'use client';
import type { AlertStatus } from '@/lib/alert-logic.ts';
import { useT } from '@/lib/i18n/client.tsx';

export default function StatusPill({ status }: { status: AlertStatus }) {
  const t = useT();
  return (
    <span className={`pill${status === 'watching' || status === 'sent' ? ' on' : ''}`}>
      {status === 'watching' && <span className="live-dot" aria-hidden />}
      {status === 'sent' && '✓ '}
      {t(`alerts.status.${status}`)}
    </span>
  );
}
