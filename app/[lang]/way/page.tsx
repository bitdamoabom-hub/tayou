import { redirect } from 'next/navigation';

/** The 방면 screen (2026-12-02~04) is gone: its addresses go to the home. */
export default function WayPage() {
  redirect('/');
}
