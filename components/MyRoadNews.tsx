'use client';
// 홈 › 내 길 소식: reports of the last hour at my places (favorites + alerts). Shown only when there are some.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { groupByPlace, type MyPlace, type ReportGroup } from '@/lib/community.ts';
import { ReportList } from './ReportSheet.tsx';

export function MyRoadNews({ places }: { places: MyPlace[] }) {
  const [groups, setGroups] = useState<ReportGroup[]>([]);
  const keys = places.map(p => p.key).join(',');
  const load = () => fetch(`/api/community/feed?${new URLSearchParams({ keys, cat: 'report' })}`)
    .then(r => (r.ok ? r.json() : null)).then(d => setGroups(d ? groupByPlace(d.reports) : []), () => {});
  useEffect(() => { if (keys) load(); else setGroups([]); }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!groups.length) return null;
  return (
    <>
      <div className="section-title"><span>내 길 소식</span><Link href="/town">동네 탭 ›</Link></div>
      <ReportList groups={groups.slice(0, 3)} onChange={load} />
    </>
  );
}
