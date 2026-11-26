import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { DAILY_POSTS, NEW_USER_POSTS, parsePostInput, spotEnds } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';
import { readPostForm, uploadAll } from '@/lib/post-create.ts';
import { deletePhotos } from '@/lib/photos-server.ts';
import { errText, langOf } from '@/lib/i18n/server.ts';

// POST JSON { place, placeName, category, title, body, at?, spot?, routeName?, happenedAt?, walkMin? }, or multipart with that JSON
// as `data` plus photo0/photo1 (JPEG, Exif dropped) and w0,h0,w1,h1: a post under my 닉네임.
// 5 a day; 1 a day in the first 24 hours after sign-up (spam accounts). Spec: docs/superpowers/specs/2026-11-20-map-report-design.md.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const blocked = await writeBlock(sql, uid, langOf(req));
  if (blocked) return blocked;
  const form = await readPostForm(req);
  if ('error' in form) return json({ error: form.error }, 400);
  const parsed = parsePostInput(form.body, langOf(req));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const [{ n, fresh }] = await sql`
    select (select count(*)::int from posts where user_id = ${uid} and created_at > now() - interval '1 day') as n,
           (select created_at > now() - interval '1 day' from users where id = ${uid}) as fresh`;
  const limit = fresh ? NEW_USER_POSTS : DAILY_POSTS;
  if (n >= limit) return json({ error: fresh ? errText(req, 'err.postFirstDay') : errText(req, 'err.postDaily') }, 429);
  const p = parsed.value;
  const pt = p.at ? sql`st_makepoint(${p.at.lng}, ${p.at.lat})::geography` : null;
  if (p.category === 'stop_issue' && pt) { // the stop it is about: the nearest one within 200m
    const [st] = await sql`select region, id, name from stations
      where not hidden and region in ('seoul', 'gg') and st_dwithin(geom, ${pt}, 200) order by st_distance(geom, ${pt}) limit 1`;
    if (st) { p.place = `bus_stop:${st.region}:${st.id}`; p.placeName = st.name; }
  }
  const handle = await ensureHandle(sql, uid);
  const keys = await uploadAll(form.photos);
  if (!keys) return json({ error: errText(req, 'err.photoUpload') }, 502);
  try {
    const id = await sql.begin(async tx => {
      const [row] = await tx`
        insert into posts (user_id, place, place_name, category, title, body, route_name, happened_at, walk_min, geom, spot, ends_at)
        values (${uid}, ${p.place}, ${p.placeName}, ${p.category}, ${p.title}, ${p.body}, ${p.routeName}, ${p.happenedAt}, ${p.walkMin},
                ${pt}, ${p.spot}, ${spotEnds(p.category, new Date())})
        returning id::int`;
      for (const [i, key] of keys.entries()) {
        await tx`insert into post_photos (post_id, idx, key, w, h) values (${row.id}, ${i}, ${key}, ${form.photos[i].w}, ${form.photos[i].h})`;
      }
      return row.id as number;
    });
    return json({ ok: true, id, handle }, 201);
  } catch (e) {
    await deletePhotos(keys);
    throw e;
  }
}
