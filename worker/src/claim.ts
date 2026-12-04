// Mark first, push second, undo when the push failed: pushing first sent the same alert again whenever the write after it failed or two
// runs overlapped. A 하차 ride is claimed by deleting it, so undoing puts the row back.
import type { getSql } from '../../lib/db.ts';

type Sql = ReturnType<typeof getSql>;
/** day = the date this ring counts for (last_notified_on); prev = the row's value before. */
export type Claim = { id: number; day: string; prev: string | null };

/** Marks the alerts as rung (a one-off also turns off) and returns the ids this run got: not the ones rung, turned off or deleted meanwhile. */
export async function claimAlerts(sql: Sql, table: 'alerts' | 'subway_alerts', xs: Claim[]): Promise<Set<number>> {
  if (!xs.length) return new Set();
  const rows = await sql`
    update ${sql(table)} a set last_notified_on = v.day ${table === 'alerts' ? sql`, active = a.once_on is null` : sql``}
    from unnest(${xs.map(x => x.id)}::bigint[], ${xs.map(x => x.day)}::date[]) v(id, day)
    where a.id = v.id and a.active and (a.last_notified_on is null or a.last_notified_on < v.day)
    returning a.id`;
  return new Set(rows.map(r => Number(r.id)));
}

/** The push failed: the alert is due again next minute. Never throws, so one bad write can't stop the rest of the round. */
export async function releaseAlerts(sql: Sql, table: 'alerts' | 'subway_alerts', xs: Claim[]): Promise<void> {
  if (!xs.length) return;
  await sql`
    update ${sql(table)} a set last_notified_on = v.prev ${table === 'alerts' ? sql`, active = a.active or a.once_on is not null` : sql``}
    from unnest(${xs.map(x => x.id)}::bigint[], ${xs.map(x => x.day)}::date[], ${xs.map(x => x.prev)}::date[]) v(id, day, prev)
    where a.id = v.id and a.last_notified_on = v.day`.catch(e => console.error('release failed', table, (e as Error).message));
}

/** A claimed ride whose push failed goes back for the next round, unless a new one has started. Never throws. */
export async function restoreRide(sql: Sql, table: 'bus_rides' | 'subway_rides', row: unknown): Promise<void> {
  await sql`insert into ${sql(table)} select * from jsonb_populate_record(null::${sql(table)}, ${sql.json(row as any)}::jsonb) on conflict (user_id) do nothing`
    .catch(e => console.error('ride restore failed', table, (e as Error).message));
}
