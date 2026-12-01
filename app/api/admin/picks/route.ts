import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { ensureHandle, isAdmin, json } from '@/lib/community-server.ts';
import { loadHiddenGems } from '@/lib/food-picks-server.ts';
import { PICK_KEYWORD_SET, type PickKeywordId } from '@/lib/food-tier.ts';

function cleanTags(raw: unknown): PickKeywordId[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((k): k is PickKeywordId => typeof k === 'string' && PICK_KEYWORD_SET.has(k)))].slice(0, 4);
}

function cleanMenus(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(x => String(x).trim()).filter(Boolean).slice(0, 60);
  if (typeof raw === 'string') return raw.split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 60);
  return [];
}

// GET /api/admin/picks — operators only (ADMIN_USER_IDS): all picks (including hidden) + tip queue.
export async function GET() {
  const uid = await getUserId();
  if (!isAdmin(uid)) return json({ error: 'forbidden' }, 403);

  const sql = getSql();
  const picks = await loadHiddenGems(sql, { uid, includeHidden: true });
  const tips = await sql`
    select t.id::int, t.user_id::int as "userId", u.handle, t.name, t.address, t.lat, t.lng,
           t.reason, t.signature_menu as "signatureMenu", t.owner_point as "ownerPoint",
           t.status, t.approved_pick_id::int as "approvedPickId", t.admin_note as "adminNote",
           t.created_at as "createdAt", t.reviewed_at as "reviewedAt"
    from food_tips t
    left join users u on u.id = t.user_id
    order by case when t.status = 'pending' then 0 else 1 end, t.created_at desc
    limit 200
  `;
  return json({ picks, tips });
}

// POST /api/admin/picks — create a new official pick directly OR 1-click adopt a user tip (`tipId`) with submitter credit.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!isAdmin(uid)) return json({ error: 'forbidden' }, 403);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'bad_request' }, 400);
  const b = body as Record<string, unknown>;

  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const lat = Number(b.lat);
  const lng = Number(b.lng);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return json({ error: '가게 이름과 위도/경도를 입력해 주세요.' }, 400);
  }

  const sql = getSql();
  const tipId = typeof b.tipId === 'number' && Number.isInteger(b.tipId) ? b.tipId : null;
  let submittedBy: number | null = null;
  let submitterHandle: string | null = typeof b.submitterHandle === 'string' && b.submitterHandle.trim() ? b.submitterHandle.trim() : null;

  if (tipId) {
    const [tip] = await sql<{ user_id: number; status: string }[]>`
      select user_id::int, status from food_tips where id = ${tipId}
    `;
    if (!tip) return json({ error: 'tip_not_found' }, 404);
    submittedBy = tip.user_id;
    submitterHandle ??= await ensureHandle(sql, tip.user_id);
  }

  const category = typeof b.category === 'string' ? b.category.trim() : '';
  const area = typeof b.area === 'string' && b.area.trim() ? b.area.trim() : 'etc';
  const address = typeof b.address === 'string' ? b.address.trim() : '';
  const phone = typeof b.phone === 'string' ? b.phone.trim() : '';
  const hours = typeof b.hours === 'string' ? b.hours.trim() : '';
  const rating = Number.isFinite(Number(b.rating)) ? Math.max(0, Math.min(5, Number(b.rating))) : 0;
  const reviews = Number.isFinite(Number(b.reviews)) ? Math.max(0, Math.floor(Number(b.reviews))) : 0;
  const ownerBelief = typeof b.ownerBelief === 'string' && b.ownerBelief.trim() ? b.ownerBelief.trim() : null;
  const story = typeof b.story === 'string' ? b.story.trim() : '';
  const menus = cleanMenus(b.menus);
  const editorTags = cleanTags(b.editorTags);

  const [created] = await sql<{ id: number }[]>`
    insert into food_picks (
      name, category, area, lat, lng, address, phone, hours,
      rating, reviews, owner_belief, story, menus, editor_tags,
      submitted_by, submitter_handle
    ) values (
      ${name}, ${category}, ${area}, ${lat}, ${lng}, ${address}, ${phone}, ${hours},
      ${rating}, ${reviews}, ${ownerBelief}, ${story}, ${sql.json(menus)}, ${editorTags},
      ${submittedBy}, ${submitterHandle}
    )
    returning id::int
  `;

  if (tipId) {
    await sql`
      update food_tips
      set status = 'approved', approved_pick_id = ${created.id}, reviewed_at = now()
      where id = ${tipId}
    `;
  }

  const [pick] = await loadHiddenGems(sql, { uid, pickId: created.id, includeHidden: true });
  return json({ pick }, 201);
}

// PATCH /api/admin/picks — update an existing pick (ownerBelief, story, menus, tags, status) OR reject a pending tip.
export async function PATCH(req: Request) {
  const uid = await getUserId();
  if (!isAdmin(uid)) return json({ error: 'forbidden' }, 403);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'bad_request' }, 400);
  const b = body as Record<string, unknown>;
  const sql = getSql();

  // Reject a pending tip submission.
  if (b.action === 'rejectTip' && typeof b.tipId === 'number') {
    const note = typeof b.adminNote === 'string' ? b.adminNote.trim().slice(0, 200) : null;
    await sql`
      update food_tips set status = 'rejected', admin_note = ${note}, reviewed_at = now()
      where id = ${b.tipId}
    `;
    return json({ ok: true });
  }

  const pickId = typeof b.id === 'number' ? b.id : null;
  if (!pickId) return json({ error: 'missing_id' }, 400);

  const [cur] = await sql`select * from food_picks where id = ${pickId}`;
  if (!cur) return json({ error: 'not_found' }, 404);

  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim() : cur.name;
  const category = typeof b.category === 'string' ? b.category.trim() : cur.category;
  const area = typeof b.area === 'string' && b.area.trim() ? b.area.trim() : cur.area;
  const address = typeof b.address === 'string' ? b.address.trim() : cur.address;
  const phone = typeof b.phone === 'string' ? b.phone.trim() : cur.phone;
  const hours = typeof b.hours === 'string' ? b.hours.trim() : cur.hours;
  const lat = b.lat !== undefined && Number.isFinite(Number(b.lat)) ? Number(b.lat) : cur.lat;
  const lng = b.lng !== undefined && Number.isFinite(Number(b.lng)) ? Number(b.lng) : cur.lng;
  const rating = b.rating !== undefined && Number.isFinite(Number(b.rating)) ? Math.max(0, Math.min(5, Number(b.rating))) : cur.rating;
  const reviews = b.reviews !== undefined && Number.isFinite(Number(b.reviews)) ? Math.max(0, Math.floor(Number(b.reviews))) : cur.reviews;
  const ownerBelief = b.ownerBelief !== undefined ? (typeof b.ownerBelief === 'string' && b.ownerBelief.trim() ? b.ownerBelief.trim() : null) : cur.owner_belief;
  const story = typeof b.story === 'string' ? b.story.trim() : cur.story;
  const menus = b.menus !== undefined ? cleanMenus(b.menus) : cur.menus;
  const editorTags = b.editorTags !== undefined ? cleanTags(b.editorTags) : cur.editor_tags;
  const status = b.status === 'hidden' || b.status === 'published' ? b.status : cur.status;

  await sql`
    update food_picks set
      name = ${name}, category = ${category}, area = ${area},
      address = ${address}, phone = ${phone}, hours = ${hours},
      lat = ${lat}, lng = ${lng}, rating = ${rating}, reviews = ${reviews},
      owner_belief = ${ownerBelief}, story = ${story},
      menus = ${sql.json(Array.isArray(menus) ? menus : [])},
      editor_tags = ${editorTags}, status = ${status}, updated_at = now()
    where id = ${pickId}
  `;

  const [pick] = await loadHiddenGems(sql, { uid, pickId, includeHidden: true });
  return json({ pick });
}
