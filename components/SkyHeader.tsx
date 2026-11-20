'use client';
// A tab header on the home sky (lib/sky-svg.ts, follows the phone's clock): 받은 알림, 내 정보. A card below it hangs off it.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { sceneAt, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';

export default function SkyHeader({ className = '', children }: { className?: string; children: ReactNode }) {
  const [scene, setScene] = useState<Scene | null>(null); // after mount: the prerendered page must not pick an hour
  useEffect(() => setScene(sceneAt(new Date())), []);
  const svg = useMemo(() => (scene ? skySvg(scene, 'clear') : ''), [scene]);
  return (
    <header className={`hh sub-sky sky-head ${className}${scene ? ` sky-${scene}` : ''}`}>
      {/* our own drawing: numbers only, no outside text */}
      {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
      <div className="sky-head-tx">{children}</div>
    </header>
  );
}
