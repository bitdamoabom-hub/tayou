import type { AlertStatus } from '@/lib/alert-logic.ts';
import { STATUS_TEXT } from '@/lib/alerts-client.ts';

export default function StatusPill({ status }: { status: AlertStatus }) {
  return (
    <span className={`pill${status === 'watching' || status === 'sent' ? ' on' : ''}`}>
      {status === 'watching' && <span className="live-dot" aria-hidden />}
      {status === 'sent' && '✓ '}
      {STATUS_TEXT[status]}
    </span>
  );
}
