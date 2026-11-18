'use client';
// Home "즐겨찾기 편집": order (the home row shows top first) and delete, for bus stops and subway stations.
import Sheet from './Sheet.tsx';
import { favLabel, moveFavorite, toggleFavorite, useFavorites } from '@/lib/favorites.ts';
import { moveSubwayFavorite, subwayFavLabel, toggleSubwayFavorite, useSubwayFavorites } from '@/lib/subway-favorites.ts';
import { stationTitle } from '@/lib/subway.ts';
import { buzz } from '@/lib/haptics.ts';
import type { Routine } from '@/lib/routine.ts';
import RoutineSection from './RoutineSection.tsx';

type Item = { key: string; label: string; sub: string; move: (d: -1 | 1) => void; remove: () => void };

function Group({ title, icon, items }: { title: string; icon: string; items: Item[] }) {
  if (!items.length) return null;
  return (
    <>
      <div className="section-title"><span>{title}</span></div>
      <ul className="fe-list">
        {items.map((it, i) => (
          <li key={it.key} className="fe-row">
            <span className="fav-kind" aria-hidden>{icon}</span>
            <span className="fav-name"><b>{it.label}</b>{it.sub && <span>{it.sub}</span>}</span>
            <button className="fe-btn" aria-label={`${it.label} 위로`} disabled={i === 0} onClick={() => { it.move(-1); buzz(); }}>↑</button>
            <button className="fe-btn" aria-label={`${it.label} 아래로`} disabled={i === items.length - 1} onClick={() => { it.move(1); buzz(); }}>↓</button>
            <button className="fe-del" aria-label={`${it.label} 즐겨찾기 삭제`} onClick={() => { it.remove(); buzz(); }}>삭제</button>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function FavEditSheet({ onClose, routines, onRoutines }: { onClose: () => void; routines: Routine[]; onRoutines: () => void }) {
  const bus = useFavorites() ?? [];
  const subway = useSubwayFavorites() ?? [];
  return (
    <Sheet label="즐겨찾기 편집" onClose={onClose}>
      <h2>즐겨찾기 편집</h2>
      <p className="muted fe-hint">홈에는 위에 있는 것부터 보여요. 별명과 걸음 시간은 정류장·역 화면에서 바꿀 수 있어요.</p>
      <Group title="버스 정류장" icon="🚌" items={bus.map(f => ({
        key: `${f.region}:${f.id}`, label: favLabel(f), sub: f.alias ? f.name : (f.mobile_no?.trim() ?? ''),
        move: d => moveFavorite(f, d), remove: () => toggleFavorite(f),
      }))} />
      <Group title="지하철역" icon="🚇" items={subway.map(s => ({
        key: s.name, label: subwayFavLabel(s), sub: s.alias ? stationTitle(s.name) : '',
        move: d => moveSubwayFavorite(s, d), remove: () => toggleSubwayFavorite(s),
      }))} />
      {!bus.length && !subway.length && <p className="muted">즐겨찾기가 없어요. 정류장·역 화면의 ☆ 즐겨찾기로 추가해 보세요.</p>}
      <RoutineSection routines={routines} onChange={onRoutines} />
    </Sheet>
  );
}
