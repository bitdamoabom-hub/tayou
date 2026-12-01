import type { Sql } from 'postgres';
import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { blockedText } from '@/lib/community.ts';
import { json, login, writeBlock } from '@/lib/community-server.ts';
import { MAP_VISIBILITIES, MAX_MAP_TITLE, type MapVisibility, type MyMap } from '@/lib/food-tier.ts';

/** My map row (created on first use, 나만 보기) with how many shops it holds. */
async function myMap(sql: Sql, uid: number): Promise<MyMap> {
  await sql`insert into food_maps (user_id) values (${uid}) on conflict do nothing`;
  const [m] = await sql<{ title: string; visibility: MapVisibility; share_token: string; count: number }[]>`
    select m.title, m.visibility, m.share_token, (select count(*)::int from food_votes v where v.user_id = m.user_id) as count
    from food_maps m where m.user_id = ${uid}
  `;
  return { title: m.title, visibility: m.visibility, shareToken: m.share_token, count: m.count };
}

// GET /api/maps/me — my 비밀 지도 settings.
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  return json({ map: await myMap(getSql(), uid) });
}

// PATCH /api/maps/me { title?, visibility? }
export async function PATCH(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const blocked = await writeBlock(sql, uid);
  if (blocked) return blocked;

  const body = (await req.json().catch(() => null)) as { title?: unknown; visibility?: unknown } | null;
  if (!body || typeof body !== 'object') return json({ error: 'bad' }, 400);
  const title = body.title === undefined ? undefined : typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : null;
  const vis = body.visibility === undefined ? undefined : body.visibility;
  if (title === null || (title !== undefined && (title.length > MAX_MAP_TITLE || blockedText(title)))) return json({ error: 'bad' }, 400);
  if (vis !== undefined && !MAP_VISIBILITIES.includes(vis as MapVisibility)) return json({ error: 'bad' }, 400);

  await myMap(sql, uid);
  await sql`
    update food_maps set
      title = coalesce(${title ?? null}, title),
      visibility = coalesce(${(vis as string | undefined) ?? null}, visibility),
      updated_at = now()
    where user_id = ${uid}
  `;
  return json({ map: await myMap(sql, uid) });
}
