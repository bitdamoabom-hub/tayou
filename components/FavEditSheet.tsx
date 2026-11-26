'use client';
// Home "즐겨찾기 편집": order (the home row shows top first) and delete, for bus stops and subway stations.
import Sheet from './Sheet.tsx';
import { favLabel, moveFavorite, toggleFavorite, useFavorites } from '@/lib/favorites.ts';
import { moveSubwayFavorite, subwayFavLabel, toggleSubwayFavorite, useSubwayFavorites } from '@/lib/subway-favorites.ts';
import { stationLabel, stationName } from '@/lib/station-names.ts';
import { buzz } from '@/lib/haptics.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

type Item = { key: string; label: string; sub: string; move: (d: -1 | 1) => void; remove: () => void };

function Group({ title, icon, items }: { title: string; icon: string; items: Item[] }) {
  const t = useT();
  if (!items.length) return null;
  return (
    <>
      <div className="section-title"><span>{title}</span></div>
      <ul className="fe-list">
        {items.map((it, i) => (
          <li key={it.key} className="fe-row">
            <span className="fav-kind" aria-hidden>{icon}</span>
            <span className="fav-name"><b>{it.label}</b>{it.sub && <span>{it.sub}</span>}</span>
            <button className="fe-btn" aria-label={t('bus.fe.up', { name: it.label })} disabled={i === 0} onClick={() => { it.move(-1); buzz(); }}>↑</button>
            <button className="fe-btn" aria-label={t('bus.fe.down', { name: it.label })} disabled={i === items.length - 1} onClick={() => { it.move(1); buzz(); }}>↓</button>
            <button className="fe-del" aria-label={t('bus.fe.delLabel', { name: it.label })} onClick={() => { it.remove(); buzz(); }}>{t('bus.fe.del')}</button>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function FavEditSheet({ onClose }: { onClose: () => void }) {
  const lang = useLang();
  const bus = useFavorites() ?? [];
  const subway = useSubwayFavorites() ?? [];
  const t = useT();
  return (
    <Sheet label={t('bus.fe.title')} onClose={onClose}>
      <h2>{t('bus.fe.title')}</h2>
      <p className="muted fe-hint">{t('bus.fe.hint')}</p>
      <Group title={t('bus.fe.bus')} icon="🚌" items={bus.map(f => ({
        key: `${f.region}:${f.id}`, label: favLabel(f), sub: f.alias ? f.name : (f.mobile_no?.trim() ?? ''),
        move: d => moveFavorite(f, d), remove: () => toggleFavorite(f),
      }))} />
      <Group title={t('bus.fe.subway')} icon="🚇" items={subway.map(s => ({
        key: s.name, label: s.alias || stationName(s.name, lang), sub: s.alias ? stationLabel(s.name, lang) : '',
        move: d => moveSubwayFavorite(s, d), remove: () => toggleSubwayFavorite(s),
      }))} />
      {!bus.length && !subway.length && <p className="muted">{t('bus.fe.empty')}</p>}
    </Sheet>
  );
}
