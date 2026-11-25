// Shown under an alert-limit error (API answered { upgrade: true }): free plan → the subscription card on 내 정보.
'use client';
import { plansOn } from '@/lib/plan.ts';
import { useT } from '@/lib/i18n/client.tsx';

export default function UpgradeLink() {
  const t = useT();
  if (!plansOn()) return null; // nothing to subscribe to before launch
  return <a className="btn ghost block" href="/me#plan">{t('common.upgrade')}</a>;
}
