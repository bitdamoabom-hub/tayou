'use client';
// 휴대폰 알림 on 내 정보: a switch when this device can get alerts, else what to do (blocked, iPhone not on the home screen,
// unsupported). Several devices getting my alerts: 이 기기만 남기기. Logic: components/usePush.ts.
import { Bell, BellOff } from 'lucide-react';
import { isNativeApp } from '@/lib/native.ts';
import { usePush } from '../usePush.ts';

const HELP: Record<'denied' | 'ios-home' | 'unsupported', [string, string]> = {
  denied: ['휴대폰 알림이 차단돼 있어요', '브라우저 설정에서 이 사이트의 알림 허용을 켜 주세요'],
  'ios-home': ['아이폰은 홈 화면에 추가해야 알림이 와요', 'Safari 아래 공유 버튼 → 홈 화면에 추가 후, 설치된 앱에서 켜 주세요 (iOS 16.4 이상)'],
  unsupported: ['이 브라우저는 알림을 지원하지 않아요', '크롬이나 사파리로 열어 주세요'],
};

export default function PushCard({ onMessage }: { onMessage: (m: string) => void }) {
  const { state, devices, enable, disable, keepOnly } = usePush({ onMessage, devices: true });
  if (state === 'loading') return <div className="skeleton me-push-skel" />;
  if (state === 'denied' || state === 'ios-home' || state === 'unsupported') {
    const [title, sub] = state === 'denied' && isNativeApp() ? [HELP.denied[0], '휴대폰 설정 → 앱 → 타유 → 알림에서 허용해 주세요'] : HELP[state];
    return (
      <section className="me-push blocked">
        <span className="me-push-ic"><BellOff size={22} aria-hidden /></span>
        <span className="me-tx"><b>{title}</b><small>{sub}</small></span>
      </section>
    );
  }
  const on = state === 'on';
  return (
    <>
      <section className={`me-push${on ? '' : ' off'}`}>
        <span className="me-push-ic">{on ? <Bell size={22} aria-hidden /> : <BellOff size={22} aria-hidden />}</span>
        <span className="me-tx" id="push-label">
          <b>휴대폰 알림 {on ? '켜짐' : '꺼짐'}</b>
          <small>{on ? '이 기기로 버스·지하철 알림을 받고 있어요' : '켜면 버스·지하철이 다가올 때 알려 드려요'}</small>
        </span>
        <button className="switch" role="switch" aria-checked={on} aria-labelledby="push-label" onClick={on ? disable : enable} />
      </section>
      {on && devices > 1 && (
        <div className="me-info">
          <span className="grow">알림 받는 곳이 <b>{devices}곳</b>이에요. 같은 알림이 여러 번 온다면</span>
          <button className="link-btn" onClick={keepOnly}>이 기기만 남기기 ›</button>
        </div>
      )}
    </>
  );
}
