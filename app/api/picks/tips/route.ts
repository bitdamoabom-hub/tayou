import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { blockedText } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';
import { parseTipInput } from '@/lib/food-tier.ts';

const MAX_PENDING_TIPS = 5;

// GET /api/picks/tips — list the logged-in user's own hidden-gem submissions.
export async function GET() {
  const uid = await getUserId();
  if (!uid) return login();

  const sql = getSql();
  const rows = await sql`
    select t.id::int, t.name, t.address, t.lat, t.lng, t.reason,
           t.signature_menu as "signatureMenu", t.owner_point as "ownerPoint",
           t.status, t.approved_pick_id::int as "approvedPickId", t.admin_note as "adminNote",
           t.created_at as "createdAt", t.reviewed_at as "reviewedAt"
    from food_tips t
    where t.user_id = ${uid}
    order by t.created_at desc
    limit 50
  `;
  return json({ tips: rows });
}

// POST /api/picks/tips — submit a hidden gem for the curator to review & adopt with submitter credit.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return login();

  const sql = getSql();
  const blocked = await writeBlock(sql, uid);
  if (blocked) return blocked;

  const body = await req.json().catch(() => null);
  const parsed = parseTipInput(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  const v = parsed.value;
  if ([v.name, v.reason, v.signatureMenu ?? '', v.ownerPoint ?? ''].some(s => s && blockedText(s))) {
    return json({ error: '연락처, 링크, 부적절한 표현은 넣을 수 없어요.' }, 400);
  }

  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from food_tips where user_id = ${uid} and status = 'pending'
  `;
  if (n >= MAX_PENDING_TIPS) {
    return json({ error: `심사 중인 제보가 이미 ${MAX_PENDING_TIPS}건 있어요. 검토 완료 후 다시 제보해 주세요.` }, 429);
  }

  await ensureHandle(sql, uid);
  const [tip] = await sql`
    insert into food_tips (user_id, name, address, lat, lng, reason, signature_menu, owner_point)
    values (${uid}, ${v.name}, ${v.address}, ${v.lat}, ${v.lng}, ${v.reason}, ${v.signatureMenu}, ${v.ownerPoint})
    returning id::int, name, address, lat, lng, reason,
              signature_menu as "signatureMenu", owner_point as "ownerPoint",
              status, created_at as "createdAt"
  `;
  return json({ tip }, 201);
}
