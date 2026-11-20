// [⚙ 알림 설정] on the cards above the feed.
import Link from 'next/link';
import { Settings } from 'lucide-react';

export default function SettingsLink({ light = false }: { light?: boolean }) {
  return <Link href="/alerts/settings" className={`af-set${light ? ' light' : ''}`}><Settings size={14} aria-hidden /> 알림 설정</Link>;
}
