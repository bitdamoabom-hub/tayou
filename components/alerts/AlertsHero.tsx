// 받은 알림 header: the tab's line on the sky.
import SkyHeader from '../SkyHeader.tsx';

export default function AlertsHero() {
  return (
    <SkyHeader className="af-hero">
      <div className="af-eyebrow">알림</div>
      <h1>기다리지 말고,<br />알림 받고 나가요</h1>
      <p>도착할 때쯤 딱 맞춰 알려 드릴게요</p>
    </SkyHeader>
  );
}
