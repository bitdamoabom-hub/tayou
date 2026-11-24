// 잠금화면 실시간 알림(live)을 Worker 회차에서 보내기: live_state 읽기 한 번, 조용한 갱신, 저장 한 번. 내용 계산은 lib/live.ts.
// 울림(알림을 대신하는 live)은 각 회차가 기존 pushAll로 보내고 여기서 함께 저장한다. 잠금화면은 요금제와 상관없이 모두에게.
import type { getSql } from '../../lib/db.ts';
import { liveSig, liveStep, mergeWaits, waitLive, type LivePayload, type LiveState, type LiveWait } from '../../lib/live.ts';
import { pushCost, pushLive, type PushSub } from '../../lib/push.ts';

type Sql = ReturnType<typeof getSql>;
export type LiveUser = { subs: PushSub[]; prev?: LiveState };
/** One user's payload this round. items = wait lines to keep in live_state (null for ride/end); fresh = read this round. */
export type LiveNext = { userId: number; p: LivePayload; items: LiveWait[] | null; fresh?: boolean };
/** A wait round's view: this mode's due alert ids, the ones whose stop was read, and the lines read per user. */
export type Waits = { mode: LiveWait['mode']; due: Set<number>; read: Set<number>; fresh: Map<number, LiveWait[]> };

/** A ring goes out this far ahead: the phone keeps the highest `at`, so a quiet update the other cron built moments later can't hide it. */
const RING_AHEAD_MS = 10_000;
export const ringAt = (i: number) => Date.now() + RING_AHEAD_MS + i; // + i: two rings in one round stay in order

/** App (FCM) devices and live_state of `users`, plus everyone whose lock screen shows `mode`'s wait lines. One query.
 *  Never throws: it runs before the alerts, which then go out as plain pushes. */
export async function loadLive(sql: Sql, users: number[], mode?: LiveWait['mode']): Promise<Map<number, LiveUser>> {
  try { return await readLive(sql, users, mode); } catch (e) { console.error('live load failed', (e as Error).message); return new Map(); }
}

async function readLive(sql: Sql, users: number[], mode?: LiveWait['mode']): Promise<Map<number, LiveUser>> {
  const rows = await sql`
    select p.user_id, array_agg(p.endpoint) as tokens, l.sig, l.sent_at, l.rang_at, l.items
    from push_subscriptions p left join live_state l on l.user_id = p.user_id
    where p.kind = 'fcm' and (p.user_id = any(${users}::bigint[])
      or l.items @> jsonb_build_array(jsonb_build_object('mode', ${mode ?? ''}::text)))
    group by p.user_id, l.user_id`;
  return new Map(rows.map(r => [Number(r.user_id), {
    subs: (r.tokens as string[]).map(endpoint => ({ endpoint, p256dh: null, auth: null, kind: 'fcm' as const })),
    prev: r.sig == null ? undefined : { sig: r.sig, sentAt: new Date(r.sent_at).getTime(), rangAt: r.rang_at ? new Date(r.rang_at).getTime() : null, items: r.items },
  }]));
}

/** A user's wait lines this round. */
export const waitsOf = (w: Waits, userId: number, prev: LiveState | undefined, now: number) =>
  mergeWaits(prev?.items ?? null, w.fresh.get(userId) ?? [], w.mode, w.due, w.read, now);

/** Every lock screen a wait round knows, rung users aside: its lines, or an end once they're all gone (only what waits put up:
 *  a ride is the ride round's). */
export function waitNexts(w: Waits, live: Map<number, LiveUser>, rung: Set<number>, now: number): LiveNext[] {
  return [...live].flatMap(([userId, u]): LiveNext[] => {
    if (rung.has(userId)) return [];
    const items = waitsOf(w, userId, u.prev, now);
    if (items.length) return [{ userId, p: waitLive(items, now), items, fresh: w.fresh.has(userId) }];
    return u.prev?.items?.length ? [{ userId, p: { type: 'live', kind: 'end', at: now }, items: null }] : [];
  });
}

/** Quiet updates as liveStep says, within `left` subrequests (over it: skipped this round, the phone keeps counting down), then one
 *  upsert with the rings the round sent. Returns the subrequests used. Never throws: the round's own writes (notified, rides) follow. */
export async function sendLive(sql: Sql, fcm: string | undefined, live: Map<number, LiveUser>, next: LiveNext[], rung: LiveNext[], now: number, left: number): Promise<number> {
  let used = 0;
  try {
    const save = new Map<number, { sig: string; items: LiveWait[] | null; rang: boolean }>();
    const sends: Promise<void>[] = [];
    for (const n of next) {
      const u = live.get(n.userId);
      const step = u ? liveStep(u.prev, n.p, now, n.fresh) : 'skip';
      if (step === 'mark') save.set(n.userId, { sig: 'end', items: null, rang: false });
      if (step !== 'send' || !fcm) continue;
      const cost = pushCost(u!.subs);
      if (used + cost + 1 > left) continue; // + the upsert
      used += cost;
      sends.push(pushLive(sql, fcm, u!.subs, n.p).then(ok => { if (ok) save.set(n.userId, { sig: liveSig(n.p), items: n.items, rang: false }); }));
    }
    await Promise.all(sends);
    for (const r of rung) save.set(r.userId, { sig: liveSig(r.p), items: r.items, rang: true }); // the last ring of a user wins
    if (!save.size) return used;
    used++;
    const rows = [...save];
    await sql`
      insert into live_state (user_id, sig, items, rang_at, ended_on)
      select u, s, i::jsonb, case when r then now() end, case when s = 'end' then (now() at time zone 'Asia/Seoul')::date end
      from unnest(${rows.map(([u]) => u)}::bigint[], ${rows.map(([, x]) => x.sig)}::text[],
                  ${rows.map(([, x]) => (x.items ? JSON.stringify(x.items) : null))}::text[], ${rows.map(([, x]) => x.rang)}::boolean[]) as t(u, s, i, r)
      on conflict (user_id) do update set sig = excluded.sig, items = excluded.items, sent_at = now(),
        rang_at = coalesce(excluded.rang_at, live_state.rang_at), ended_on = coalesce(excluded.ended_on, live_state.ended_on)`;
  } catch (e) { console.error('live send failed', (e as Error).message); }
  return used;
}
