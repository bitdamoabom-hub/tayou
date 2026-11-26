import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { kstNow, onceWindow } from '@/lib/alert-logic.ts';
import { busLimitError, limitResponse } from '@/lib/subscription.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

// POST { plate } from the service worker's "놓쳤어요, 다음 차도 알려줘" action: a one-off copy of the alert for the next ONCE_MIN minutes that
// ignores the bus just missed. Replaces an earlier one-off for the same bus, like "다음 버스 한 번만".
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const plate = typeof body?.plate === 'string' && body.plate.length <= 20 ? body.plate : null;
  if (!/^\d{1,12}$/.test(id)) return Response.json({ error: 'bad request' }, { status: 400 });
  const now = kstNow(new Date());
  const w = onceWindow(now);
  if (!w) return Response.json({ error: errText(req, 'err.midnightShort') }, { status: 400 });
  const sql = getSql();
  const [a] = await sql`select * from alerts where id = ${Number(id)} and user_id = ${uid} and kind = 'arrival'`;
  if (!a) return Response.json({ error: 'not found' }, { status: 404 });
  await sql`delete from alerts where user_id = ${uid} and once_on is not null and region = ${a.region} and station_id = ${a.station_id} and route_id = ${a.route_id}`;
  const limit = await busLimitError(sql, uid, 'once', null, langOf(req)); // counts as a one-off (free 2, paid 6)
  if (limit) return limitResponse(limit);
  await sql`
    insert into alerts (user_id, region, station_id, station_name, route_id, route_name, sta_order, threshold, days, start_time, end_time,
                        once_on, lead_min, min_seats, skip_plate, also_routes)
    values (${uid}, ${a.region}, ${a.station_id}, ${a.station_name}, ${a.route_id}, ${a.route_name}, ${a.sta_order}, ${a.threshold},
            ${w.days}, ${w.startTime}, ${w.endTime}, ${now.date}::date, ${a.lead_min}, ${a.min_seats}, ${plate},
            ${a.also_routes ? sql.json(a.also_routes) : null})`;
  return Response.json({ ok: true, endTime: w.endTime }, { status: 201 });
}
