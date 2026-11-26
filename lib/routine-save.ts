// Writing a 출퇴근 루틴 set inside a transaction: shared by POST /api/routines/sets (new), PUT …/[no] (edit = replace) and DELETE …/[no].
import type { Sql } from 'postgres';
import { legTarget, legWindow, type Leg, type RoutineSetInput } from './routine-set.ts';
import { overlaps, routineLabel } from './routine.ts';
import { tFor, type Lang } from './i18n/index.ts';

const LABEL = { go: '출근', back: '퇴근' } as const;

/** Thrown inside the transaction to roll it back; the route answers 400 with it. */
export const reject = (reply: string) => Object.assign(new Error('routine'), { reply });

/** Deletes set no's legs and their alerts; false when there was no such set. */
export async function deleteSet(sql: Sql, uid: number, no: number): Promise<boolean> {
  const legs = await sql`delete from routines where user_id = ${uid} and set_no = ${no} returning alert_id, subway_alert_id`;
  const bus = legs.map(l => l.alert_id).filter(Boolean), sub = legs.map(l => l.subway_alert_id).filter(Boolean);
  if (bus.length) await sql`delete from alerts where user_id = ${uid} and id = any(${bus}::bigint[])`;
  if (sub.length) await sql`delete from subway_alerts where user_id = ${uid} and id = any(${sub}::bigint[])`;
  return legs.length > 0;
}

async function insertAlert(sql: Sql, uid: number, l: Leg): Promise<{ bus: number | null; subway: number | null }> {
  if (l.kind === 'bus') {
    const a = l.alert;
    const [row] = await sql`
      insert into alerts (user_id, region, station_id, station_name, route_id, route_name, sta_order, threshold, days, start_time, end_time,
                          lead_min, min_seats, skip_holidays, kind, routine, also_routes)
      values (${uid}, ${a.region}, ${a.stationId}, ${a.stationName}, ${a.routeId}, ${a.routeName}, ${a.staOrder}, ${a.threshold}, ${a.days},
              ${a.startTime}, ${a.endTime}, ${a.leadMin}, null, ${a.skipHolidays}, 'arrival', true,
              ${a.alsoRoutes.length ? sql.json(a.alsoRoutes) : null})
      returning id`;
    return { bus: row.id, subway: null };
  }
  const a = l.alert;
  const [row] = await sql`
    insert into subway_alerts (user_id, name, line_id, updn, heading, kind, threshold, lead_min, days, start_time, end_time, skip_holidays, express_only, routine)
    values (${uid}, ${a.name}, ${a.lineId}, ${a.updn}, ${a.heading}, 'arrival', null, ${a.leadMin}, ${a.days}, ${a.startTime}, ${a.endTime},
            ${a.skipHolidays}, false, true)
    returning id`;
  return { bus: null, subway: row.id };
}

/** Inserts the set as set no with its alerts. Throws reject(...) when it clashes with another routine or a stop is unknown. */
export async function insertSet(sql: Sql, uid: number, no: number, { go, back }: RoutineSetInput, lang: Lang = 'ko') {
  const tr = tFor(lang);
  const others = await sql`select label, days, to_char(start_time, 'HH24:MI') as "startTime", to_char(end_time, 'HH24:MI') as "endTime"
    from routines where user_id = ${uid}`;
  for (const l of [go, back]) {
    const clash = l && others.find(o => overlaps(o as any, legWindow(l)));
    if (clash) throw reject(tr('err.routineClash', { label: routineLabel(clash.label, tr) }));
  }
  for (const [leg, l] of [['go', go], ['back', back]] as const) {
    if (!l) continue;
    if (l.kind === 'bus' && !(await sql`select 1 from stations where region = ${l.alert.region} and id = ${l.alert.stationId}`).length) throw reject(tr('err.noStop'));
    if (l.kind === 'subway' && !(await sql`select 1 from subway_stations where name = ${l.alert.name}`).length) throw reject(tr('err.noStation'));
    const n = l.transfer?.next;
    if (n?.kind === 'bus' && !(await sql`select 1 from stations where region = ${n.region} and id = ${n.stationId}`).length) throw reject(tr('err.xferNoStop'));
    if (n?.kind === 'subway' && !(await sql`select 1 from subway_stations where name = ${n.name}`).length) throw reject(tr('err.xferNoStation'));
    const ids = await insertAlert(sql, uid, l);
    const w = legWindow(l);
    await sql`insert into routines (user_id, label, days, start_time, end_time, skip_holidays, kind, target, set_no, leg, alert_id, subway_alert_id, transfer, dest)
      values (${uid}, ${LABEL[leg]}, ${w.days}, ${w.startTime}, ${w.endTime}, ${l.alert.skipHolidays}, ${l.kind}, ${legTarget(l)},
              ${no}, ${leg}, ${ids.bus}, ${ids.subway}, ${l.transfer ? sql.json(l.transfer) : null}, ${l.dest ? sql.json(l.dest) : null})`;
  }
}

/** The route's .catch: a reject(...) becomes 400, anything else is rethrown. */
export const replyRejected = (e: { reply?: string }) => {
  if (e?.reply) return Response.json({ error: e.reply }, { status: 400 });
  throw e;
};
