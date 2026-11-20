import { redirect } from 'next/navigation';

// 알림 설정 is part of the 알림 tab again (one page, 2026-11-20): old links land there.
export default function AlertSettingsPage() {
  redirect('/alerts');
}
