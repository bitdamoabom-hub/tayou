'use client';
// 지도 탭 맛집 모드 위 띠: 내 지도 / 모두의 맛집, 내 지도 공개 범위 (나만 보기·링크 공유·전체 공개), 링크 복사, 남의 지도.
import { useState } from 'react';
import { Link2, Users } from 'lucide-react';
import { MAP_VISIBILITIES, type MyMap } from '@/lib/food-tier.ts';
import { useT } from '@/lib/i18n/client.tsx';

export type Scope = 'mine' | 'all';

export default function MyMapBar({ scope, onScope, map, onVisibility, onOpenPublic }: {
  scope: Scope; onScope: (s: Scope) => void; map: MyMap | null; onVisibility: (v: MyMap['visibility']) => void; onOpenPublic: () => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (!map) return;
    navigator.clipboard?.writeText(`${location.origin}/map?m=${map.shareToken}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500); }, () => {});
  };
  return (
    <div className="mm-bar">
      <span className="mode-chips" role="group" aria-label={t('mymap.mine')}>
        <button aria-pressed={scope === 'mine'} onClick={() => onScope('mine')}>{t('mymap.mine')}{map ? ` ${t('mymap.count', { n: map.count })}` : ''}</button>
        <button aria-pressed={scope === 'all'} onClick={() => onScope('all')}>{t('mymap.all')}</button>
        <button onClick={onOpenPublic}><Users size={15} aria-hidden /> {t('mymap.others')}</button>
      </span>
      {scope === 'mine' && map && (
        <span className="mode-chips mm-vis" role="group" aria-label={t('mymap.visibility')}>
          {MAP_VISIBILITIES.map(v => (
            <button key={v} aria-pressed={map.visibility === v} onClick={() => onVisibility(v)}>{t(`mymap.${v}`)}</button>
          ))}
          {map.visibility !== 'private' && <button onClick={copy}><Link2 size={15} aria-hidden /> {t(copied ? 'mymap.copied' : 'mymap.copy')}</button>}
        </span>
      )}
    </div>
  );
}
