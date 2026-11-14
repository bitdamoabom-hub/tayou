'use client';
// "역 찾기" sheet: station name search; a pick opens that station on /subway.
import { useEffect, useState } from 'react';
import { LINES, type SubwayStation } from '@/lib/subway.ts';
import Sheet from './Sheet.tsx';

const DEBOUNCE_MS = 250;
// DB line names come from the station master ("수인분당선"); LINES uses short names ("수인분당").
const lineColor = (route: string) => Object.values(LINES).find(l => route.startsWith(l.name))?.color ?? 'var(--faint)';

export default function SubwaySearch({ onPick, onClose }: { onPick: (s: SubwayStation) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<SubwayStation[] | null>(null);

  useEffect(() => {
    const v = q.trim();
    if (!v) return setList(null);
    let alive = true;
    const t = setTimeout(() => {
      fetch(`/api/subway/stations/search?q=${encodeURIComponent(v)}`).then(r => r.json())
        .then(d => alive && setList(d.stations ?? []), () => alive && setList([]));
    }, DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);

  return (
    <Sheet label="역 찾기" full onClose={onClose}>
      <div className="alias-edit">
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="역 이름 (예: 강남)" aria-label="역 이름" enterKeyHint="search" />
      </div>
      {list?.length === 0 && <p className="muted">찾는 역이 없어요.</p>}
      {list?.map(s => (
        <button key={s.name} className="sub-result" onClick={() => onPick(s)}>
          <b>{s.name}</b>
          <span className="sub-dots" aria-label={s.lines.join(', ')}>
            {s.lines.map(l => <i key={l} style={{ background: lineColor(l) }} title={l} />)}
          </span>
          {!s.realtime && <span className="muted"> 실시간 정보 없음</span>}
        </button>
      ))}
    </Sheet>
  );
}
