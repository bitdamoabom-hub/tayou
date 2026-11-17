import { getSql } from '@/lib/db.ts';
import { screenQuota } from '@/lib/quota.ts';
import { fetchStationArrivals, isRegion, ARRIVAL_API } from '@/lib/arrivals.ts';

// The CDN keeps each stop 20 s for everyone (approved 2026-11-17: same lag as the old per-instance 20 s cache, without one
// upstream call per Vercel instance). Worst case: 20 s cache + 30 s client poll.
const FRESH = { 'Cache-Control': 'public, s-maxage=20' };
const QUOTA = { 'Cache-Control': 'public, s-maxage=60' };
const FAILED = { 'Cache-Control': 'public, s-maxage=10' };
const HEDGE_MS = 2500; // a second request when the first is slow (lib/http.ts)

export async function GET(_req: Request, { params }: { params: Promise<{ region: string; id: string }> }) {
  const { region, id } = await params;
  if (!isRegion(region) || !/^\d{6,12}$/.test(id)) return Response.json({ error: 'id' }, { status: 400 });
  const [st] = await getSql()`select mobile_no from stations where region = ${region} and id = ${id}`;
  if (!st) return Response.json({ error: 'id' }, { status: 404 });
  if (!(await screenQuota.spend(ARRIVAL_API[region], 'screen'))) {
    return Response.json({ error: 'quota', message: '오늘 조회 한도에 거의 다 왔어요. 알림은 계속 동작해요.' }, { status: 429, headers: QUOTA });
  }
  const data = await fetchStationArrivals(region, id, st.mobile_no, process.env.DATA_GO_KR_SERVICE_KEY!, HEDGE_MS);
  if (!data) return Response.json({ error: 'upstream', message: '도착정보를 불러오지 못했어요.' }, { status: 502, headers: FAILED });
  return Response.json({ arrivals: data }, { headers: FRESH });
}
