import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { blockedText } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';
import { loadHiddenGems, syncPickTrust } from '@/lib/food-picks-server.ts';
import { distM, parseLngLat } from '@/lib/geo.ts';
import { DAILY_NEW_SHOPS, NEED_SET, kstDayStartUtc, parseNewShop, parseRecInput, walkMinutes, type NeedId } from '@/lib/food-tier.ts';

const LIST_MAX = 30;

// GET /api/picks?need=value&at=lng,lat → verified shops for that need, nearest first (spec §4 홈)
// GET /api/picks?kakao=<id>            → that Kakao place if someone registered it (verified or not, for 올리기)
// GET /api/picks?mine=1                → shops I recommended (내 비밀 지도), unverified included
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const uid = await getUserId();
  const sql = getSql();

  const kakao = p.get('kakao');
  if (kakao !== null) {
    if (!/^\d{1,20}$/.test(kakao)) return json({ error: 'bad' }, 400);
    const [pick] = await loadHiddenGems(sql, { uid, kakaoId: kakao });
    return json({ pick: pick ?? null });
  }

  if (p.get('mine') === '1') {
    if (!uid) return login();
    return json({ picks: await loadHiddenGems(sql, { uid, recBy: uid }) });
  }

  const needRaw = p.get('need');
  const need = needRaw && NEED_SET.has(needRaw) ? (needRaw as NeedId) : null;
  const at = parseLngLat(p.get('at'));
  const picks = (await loadHiddenGems(sql, { uid, onlyVerified: true }))
    .filter(x => !need || x.needs.includes(need))
    .map(x => {
      const dist = at ? Math.round(distM(at, x)) : null;
      return { ...x, dist, walkMin: dist === null ? null : walkMinutes(dist) };
    })
    .sort((a, b) => (a.dist !== null && b.dist !== null ? a.dist - b.dist : b.trust - a.trust || a.id - b.id))
    .slice(0, LIST_MAX);
  return json({ picks });
}

// POST /api/picks { shop, rec } — register a shop (or attach to the one with the same Kakao place) and recommend it.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();
  const sql = getSql();
  const blocked = await writeBlock(sql, uid);
  if (blocked) return blocked;

  const body = (await req.json().catch(() => null)) as { shop?: unknown; rec?: unknown } | null;
  const shop = parseNewShop(body?.shop);
  const rec = parseRecInput(body?.rec);
  if (!shop.ok) return json({ error: shop.error }, 400);
  if (!rec) return json({ error: 'bad' }, 400);
  const s = shop.value;
  if ([s.name, rec.menu ?? '', rec.note ?? ''].some(t => t && blockedText(t))) {
    return json({ error: '연락처, 링크, 부적절한 표현은 넣을 수 없어요.' }, 400);
  }

  // shortcut: kakaoId is trusted as sent (coords could be forged); verify against Kakao's place lookup if abuse shows up.
  let pickId: number | null = null;
  if (s.kakaoId) {
    const [hit] = await sql<{ id: number }[]>`select id::int from food_picks where kakao_place_id = ${s.kakaoId}`;
    pickId = hit?.id ?? null;
  }
  const created = pickId === null;
  if (created) {
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from food_picks where created_by = ${uid} and created_at >= ${kstDayStartUtc(new Date())}
    `;
    if (n >= DAILY_NEW_SHOPS) return json({ error: 'daily_limit' }, 429);
    const handle = await ensureHandle(sql, uid);
    const [row] = await sql<{ id: number }[]>`
      insert into food_picks (name, category, area, lat, lng, address, kakao_place_id, created_by, submitted_by, submitter_handle, verified)
      values (${s.name}, ${s.category}, 'etc', ${s.lat}, ${s.lng}, ${s.address}, ${s.kakaoId}, ${uid}, ${uid}, ${handle}, false)
      on conflict (kakao_place_id) where kakao_place_id is not null do nothing
      returning id::int
    `;
    pickId = row?.id ?? null;
    if (pickId === null && s.kakaoId) { // someone registered the same place a moment ago
      const [again] = await sql<{ id: number }[]>`select id::int from food_picks where kakao_place_id = ${s.kakaoId}`;
      pickId = again?.id ?? null;
    }
  } else {
    await ensureHandle(sql, uid);
  }
  if (pickId === null) return json({ error: 'bad' }, 409);

  await sql`
    insert into food_votes (pick_id, user_id, needs, verdict, menu, note)
    values (${pickId}, ${uid}, ${rec.needs}, ${rec.verdict}, ${rec.menu}, ${rec.note})
    on conflict (pick_id, user_id) do update set
      needs = excluded.needs, verdict = excluded.verdict, menu = excluded.menu, note = excluded.note, updated_at = now()
  `;
  await sql`delete from food_judgments where pick_id = ${pickId} and user_id = ${uid}`;
  await syncPickTrust(sql, pickId);
  const [pick] = await loadHiddenGems(sql, { uid, pickId });
  return json({ pick }, created && pick?.mine ? 201 : 200);
}
