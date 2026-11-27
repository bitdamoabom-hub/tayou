import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { fitFavorites, parseFavOrder, parseBusFavPost } from '@/lib/favorites-input.ts';
import { FAVORITES } from '@/lib/plan.ts';
import { planOf } from '@/lib/subscription.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';
import { nameLang, trCols } from '@/lib/stop-names.ts';

const login = () => Response.json({ error: 'login' }, { status: 401 });

// GET: my favorite stops in the shape lib/favorites.ts uses (Station + alias/walkMin/pinned).
export async function GET(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const rows = await sql`
    select s.region, s.id::text, s.name, s.mobile_no, s.toward, st_x(s.geom::geometry) as lng, st_y(s.geom::geometry) as lat,
           f.alias, f.walk_min, f.pinned_route::text ${trCols(sql, nameLang(langOf(req)))}
    from bus_favorites f join stations s on s.region = f.region and s.id = f.station_id
    where f.user_id = ${uid} order by f.sort nulls last, f.created_at, f.station_id`;
  const favorites = rows.map(r => ({
    region: r.region, id: r.id, name: r.name, mobile_no: r.mobile_no, lng: r.lng, lat: r.lat, toward: r.toward,
    ...(r.name_t ? { name_t: r.name_t } : {}), ...(r.toward_t ? { toward_t: r.toward_t } : {}),
    ...(r.alias ? { alias: r.alias } : {}), ...(r.walk_min ? { walkMin: r.walk_min } : {}), ...(r.pinned_route ? { pinned: Number(r.pinned_route) } : {}),
  }));
  return Response.json({ favorites });
}

// POST { stops: [{ region, id, alias?, walkMin?, pinnedRoute? }] }: also used to move this device's old favorites in.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseBusFavPost(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const key = (s: { region: string; id: string }) => `${s.region}:${s.id}`;
  return getSql().begin(async sql => {
    await sql`select pg_advisory_xact_lock(hashtext(${'fav:' + uid}))`; // one add at a time per user, so the max holds
    const keys = [...new Set(parsed.value.map(key))];
    const known = new Set((await sql`select region || ':' || id::text as k from stations where region || ':' || id::text = any(${keys}::text[])`).map(r => r.k));
    const stops = parsed.value.filter(s => known.has(key(s))); // a stop gone from the data is skipped, not a failed batch
    if (!stops.length) return Response.json({ error: errText(req, 'err.noStop') }, { status: 400 });
    const mine = await sql`select region, station_id::text as id from bus_favorites where user_id = ${uid}`;
    const max = FAVORITES[(await planOf(sql as any, uid)).plan];
    const { add, skipped } = fitFavorites(mine.map(m => key(m as any)), stops, key, max);
    if (!add.length && skipped.length) return Response.json({ error: errText(req, 'err.favMax', { n: max }) }, { status: 409 });
    for (const s of add) {
      await sql`insert into bus_favorites (user_id, region, station_id, alias, walk_min, pinned_route)
        values (${uid}, ${s.region}, ${s.id}, ${s.alias ?? null}, ${s.walkMin ?? null}, ${s.pinnedRoute ?? null})
        on conflict do nothing`;
    }
    const unknown = parsed.value.filter(s => !known.has(key(s)));
    return Response.json({ added: add.length, skipped: [...skipped, ...unknown].map(s => ({ region: s.region, id: s.id })) });
  });
}

// PUT { order: [key, ...] }: front to back (keys this user doesn't have are ignored).
export async function PUT(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const parsed = parseFavOrder(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  await getSql()`update bus_favorites f set sort = o.n from unnest(${parsed.value}::text[]) with ordinality as o(k, n)
    where f.user_id = ${uid} and f.region || ':' || f.station_id::text = o.k`;
  return Response.json({ ok: true });
}
