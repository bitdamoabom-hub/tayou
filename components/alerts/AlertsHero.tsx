'use client';
// 받은 알림 header: the home sky (lib/sky-svg.ts, follows the phone's clock) with the tab's line. The card below hangs off it.
import { useEffect, useMemo, useState } from 'react';
import { sceneAt, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';

export default function AlertsHero() {
  const [scene, setScene] = useState<Scene | null>(null); // after mount: the prerendered page must not pick an hour
  useEffect(() => setScene(sceneAt(new Date())), []);
  const svg = useMemo(() => (scene ? skySvg(scene, 'clear') : ''), [scene]);
  return (
    <header className={`hh sub-sky af-hero${scene ? ` sky-${scene}` : ''}`}>
      {/* our own drawing: numbers only, no outside text */}
      {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
      <div className="af-hero-tx">
        <div className="af-eyebrow">알림</div>
        <h1>기다리지 말고,<br />알림 받고 나가요</h1>
        <p>도착할 때쯤 딱 맞춰 알려 드릴게요</p>
      </div>
    </header>
  );
}
