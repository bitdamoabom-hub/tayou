// Shown under an alert-limit error (API answered { upgrade: true }): free plan → the subscription card on 내 정보.
import { plansOn } from '@/lib/plan.ts';

export default function UpgradeLink() {
  if (!plansOn()) return null; // nothing to subscribe to before launch
  return <a className="btn ghost block" href="/me#plan">구독 알아보기</a>;
}
