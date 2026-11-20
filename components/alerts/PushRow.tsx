'use client';
// 휴대폰 알림 at the bottom of the 알림 tab: on (→ 내 정보 for devices), off (tap to turn on), or why it can't (blocked, iPhone home screen).
import Link from 'next/link';
import { Bell, BellOff, ChevronRight } from 'lucide-react';
import { usePush } from '../usePush.ts';

export default function PushRow({ onMessage }: { onMessage: (m: string) => void }) {
  const { state, enable } = usePush({ onMessage });
  if (state === 'loading') return null;
  if (state === 'on') return <Link className="al-foot" href="/me"><span className="al-fic on"><Bell size={15} aria-hidden /></span> 휴대폰 알림 켜짐 · 이 기기<ChevronRight className="al-chev" size={16} aria-hidden /></Link>;
  if (state === 'off') return <button className="al-foot" onClick={enable}><span className="al-fic warn"><BellOff size={15} aria-hidden /></span> 휴대폰 알림이 꺼져 있어요 · <b>켜기</b><ChevronRight className="al-chev" size={16} aria-hidden /></button>;
  const why = state === 'denied' ? '알림이 차단돼 있어요 · 내 정보에서 방법 보기' : state === 'ios-home' ? '아이폰은 홈 화면에 추가해야 알림이 와요' : '이 브라우저는 알림을 지원하지 않아요';
  return <Link className="al-foot" href="/me"><span className="al-fic warn"><BellOff size={15} aria-hidden /></span> {why}<ChevronRight className="al-chev" size={16} aria-hidden /></Link>;
}
