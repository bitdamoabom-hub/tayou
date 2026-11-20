'use client';
import { isNativeApp } from '@/lib/native.ts';
import { Bell } from 'lucide-react';
import { usePush } from './usePush.ts';

/** "휴대폰 알림 켜기": registers the service worker and saves this device's push subscription (logic: usePush).
 * quiet (alert forms): renders nothing once push is on, and shows its own messages. */
export default function PushButton({ onMessage, quiet = false }: { onMessage?: (m: string) => void; quiet?: boolean }) {
  const { state, devices, msg: ownMsg, enable, disable, keepOnly } = usePush({ onMessage, devices: !quiet });
  if (state === 'loading') return null;
  if (quiet && state === 'on') return ownMsg ? <p className="muted">{ownMsg}</p> : null;
  if (state === 'ios-home') return (
    <div className="banner">아이폰은 Safari 아래 <b>공유 버튼 → 홈 화면에 추가</b>로 앱을 설치한 뒤, 설치된 앱에서 휴대폰 알림을 켤 수 있어요. (iOS 16.4 이상)</div>
  );
  if (state === 'unsupported') return <div className="banner">이 브라우저는 휴대폰 알림을 지원하지 않아요. 크롬이나 사파리로 열어 주세요.</div>;
  if (state === 'denied') return isNativeApp()
    ? <div className="banner">알림이 차단되어 있어요. 휴대폰 <b>설정 → 앱 → 타유 → 알림</b>에서 허용해 주세요.</div>
    : <div className="banner">알림이 차단되어 있어요. 브라우저 설정에서 이 사이트의 <b>알림 허용</b>을 켜 주세요.</div>;
  if (state === 'on') return (
    <>
      <button className="btn ghost block" onClick={disable}><Bell size={16} aria-hidden /> 휴대폰 알림 켜짐 (끄기)</button>
      {devices > 1 && (
        <div className="banner" style={{ margin: 0 }}>
          알림 받는 곳이 <b>{devices}곳</b>이에요. 같은 알림이 여러 번 온다면{' '}
          <button className="link-btn" style={{ padding: 0, fontWeight: 700 }} onClick={keepOnly}>이 기기만 남기기 ›</button>
        </div>
      )}
      {ownMsg && <p className="muted">{ownMsg}</p>}
    </>
  );
  return (
    <>
      {quiet && <div className="banner">휴대폰 알림이 꺼져 있어서 알림이 오지 않아요. 아래 버튼으로 켜 주세요.</div>}
      {ownMsg && <p className="muted">{ownMsg}</p>}
      <button className="btn block" onClick={enable}><Bell size={16} aria-hidden /> 휴대폰 알림 켜기</button>
    </>
  );
}
