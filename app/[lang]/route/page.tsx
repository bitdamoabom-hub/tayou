import { redirect } from 'next/navigation';

// 길찾기 moved into the 지도 tab (2026-11-27): old links land on its search.
export default function RoutePage() {
  redirect('/map?go=1');
}
