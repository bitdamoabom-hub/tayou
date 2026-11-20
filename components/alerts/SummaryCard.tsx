// 모든 알림을 한눈에: shown instead of the 출퇴근 card when there's no routine.
import { Bell } from 'lucide-react';
import SettingsLink from './SettingsLink.tsx';

export default function SummaryCard({ counts }: { counts: string | null }) {
  return (
    <section className="af-sum" aria-label="알림 요약">
      <span className="af-sum-ic"><Bell size={20} aria-hidden /></span>
      <span className="grow"><b>모든 알림을 한눈에</b><small>{counts ? `켜진 알림 · ${counts}` : '아직 켜 둔 알림이 없어요'}</small></span>
      <SettingsLink />
    </section>
  );
}
