'use client';
// 지도 탭 맛집 모드 머리 (시안 B 종이 지도): 손글씨 제목, 공개 범위·핀 수, 친구에게만 공유 (링크 공유로 바꾸고 복사),
// 내 지도 / 모두의 맛집 / 남의 지도, 내 지도 공개 범위 (나만 보기·링크 공유·전체 공개).
import { useState } from 'react';
import { Globe, Link2, Lock, Users } from 'lucide-react';
import { MAP_VISIBILITIES, type MyMap } from '@/lib/food-tier.ts';
import { useT } from '@/lib/i18n/client.tsx';

export type Scope = 'mine' | 'all';

export default function MyMapBar({ scope, onScope, map, onVisibility, onOpenPublic }: {
  scope: Scope; onScope: (s: Scope) => void; map: MyMap | null; onVisibility: (v: MyMap['visibility']) => void; onOpenPublic: () => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const share = () => {
    if (!map) return;
    if (map.visibility === 'private') onVisibility('link'); // 친구에게만 = anyone with the link, not the public list
    navigator.clipboard?.writeText(`${location.origin}/map?m=${map.shareToken}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500); }, () => {});
  };
  const mine = scope === 'mine' && map;
  return (
    <div className="mm-bar">
      <div className="mm-head">
        <div>
          <h1 className="mm-title">{scope === 'mine' ? t('mymap.title') : t('mymap.all')}</h1>
          {mine && (
            <span className="mm-sub">
              {map.visibility === 'private' ? <Lock size={14} aria-hidden /> : map.visibility === 'link' ? <Link2 size={14} aria-hidden /> : <Globe size={14} aria-hidden />}
              {t(`mymap.${map.visibility}`)} · {t('mymap.pins', { n: map.count })}
            </span>
          )}
        </div>
        {mine && <button className="mm-share" onClick={share}><Link2 size={15} aria-hidden /> {t(copied ? 'mymap.copied' : 'mymap.share')}</button>}
      </div>
      <span className="mm-chips" role="group" aria-label={t('mymap.mine')}>
        <button aria-pressed={scope === 'mine'} onClick={() => onScope('mine')}>{t('mymap.mine')}</button>
        <button aria-pressed={scope === 'all'} onClick={() => onScope('all')}>{t('mymap.all')}</button>
        <button onClick={onOpenPublic}><Users size={14} aria-hidden /> {t('mymap.others')}</button>
      </span>
      {mine && (
        <span className="mm-chips mm-vis" role="group" aria-label={t('mymap.visibility')}>
          {MAP_VISIBILITIES.map(v => <button key={v} aria-pressed={map.visibility === v} onClick={() => onVisibility(v)}>{t(`mymap.${v}`)}</button>)}
        </span>
      )}
    </div>
  );
}
