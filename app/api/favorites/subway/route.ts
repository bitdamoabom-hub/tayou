import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { fitFavorites, parseFavOrder, parseSubwayFavPost } from '@/lib/favorites-input.ts';
import { FAVORITES } from '@/lib/plan.ts';
import { planOf } from '@/lib/subscription.ts';
import { errText } from '@/lib/i18n/server.ts';

const login = () => Response.json({ error: 'login' }, { status: 401 });

export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();
  const rows = await getSql()`
    select s.name, s.lines, s.realtime, st_x(s.geom::geometry) as lng, st_y(s.geom::geometry) as lat, f.alias, f.walk_min
    from subway_favorites f join subway_stations s on s.name = f.name
    where f.user_id = ${uid} order by f.sort nulls last, f.created_at, f.name`;
  const favorites = rows.map(r => ({
    name: r.name, lines: r.lines, realtime: r.realtime, lng: r.lng, lat: r.lat,
    ...(r.alias ? { alias: r.alias } : {}), ...(r.walk_min ? { walkMin: r.walk_min } : {}),
  }));
  return Response.json({ favorites });
}

// POST { name }
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseSubwayFavPost(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { name } = parsed.value;
  return getSql().begin(async sql => {
    await sql`select pg_advisory_xact_lock(hashtext(${'fav:' + uid}))`; // one add at a time per user, so the max holds
    const [st] = await sql`select 1 from subway_stations where name = ${name}`;
    if (!st) return Response.json({ error: errText(req, 'err.noStation') }, { status: 400 });
    const mine = await sql`select name from subway_favorites where user_id = ${uid}`;
    const max = FAVORITES[(await planOf(sql as any, uid)).plan];
    const { add, skipped } = fitFavorites(mine.map(m => m.name as string), [name], n => n, max);
    if (skipped.length) return Response.json({ error: errText(req, 'err.favMax', { n: max }) }, { status: 409 });
    if (add.length) await sql`insert into subway_favorites (user_id, name) values (${uid}, ${name}) on conflict do nothing`;
    return Response.json({ added: add.length, skipped: [] });
  });
}

// PUT { order: [key, ...] }: front to back (keys this user doesn't have are ignored).
export async function PUT(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseFavOrder(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  await getSql()`update subway_favorites f set sort = o.n from unnest(${parsed.value}::text[]) with ordinality as o(k, n)
    where f.user_id = ${uid} and f.name = o.k`;
  return Response.json({ ok: true });
}
