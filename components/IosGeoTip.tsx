'use client';
// iPhone often forgets a website's location grant when the app closes, so the home asks again every time.
// Only the phone's settings fix that: shown once as a sheet, and always in 내 정보.
import { useEffect, useState } from 'react';
import Sheet from './Sheet.tsx';
import { ONBOARDED_KEY } from './Onboarding.tsx';
import { isIos } from '@/lib/ios.ts';

const SEEN_KEY = 'tayou.iosGeoTip';

export function IosGeoSteps() {
  return (
    <ol className="ios-geo">
      <li><b>설정 → 앱 → Safari → 위치</b>를 <b>허용</b>으로<span className="muted">iOS 17 이하는 설정 → Safari → 위치</span></li>
      <li><b>설정 → 개인정보 보호 및 보안 → 위치 서비스 → Safari 웹 사이트</b>를 <b>앱을 사용하는 동안</b>으로</li>
    </ol>
  );
}

/** Once per install, from the visit after onboarding (so the two never stack). */
export default function IosGeoTip() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      if (!isIos() || localStorage.getItem(ONBOARDED_KEY) !== '1' || localStorage.getItem(SEEN_KEY)) return;
      localStorage.setItem(SEEN_KEY, '1');
      setOpen(true);
    } catch { /* no storage: skip rather than show it every time */ }
  }, []);
  if (!open) return null;
  return (
    <Sheet label="위치 허용 유지하기" onClose={() => setOpen(false)}>
      <h2>위치를 매번 다시 묻는다면</h2>
      <p className="muted">아이폰은 앱을 닫으면 위치 허용을 잊을 때가 있어요. 아래 두 가지를 바꾸면 덜 물어봐요.</p>
      <IosGeoSteps />
      <p className="muted">이 안내는 내 정보에서 다시 볼 수 있어요.</p>
      <button className="btn block" onClick={() => setOpen(false)}>알겠어요</button>
    </Sheet>
  );
}
