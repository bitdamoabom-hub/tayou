import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { photoKeys } from '@/lib/community-server.ts';
import { movePhotos } from '@/lib/photos-server.ts';

const REASONS = ['spam', 'abuse', 'privacy', 'false', 'etc'];
const TYPES = ['report', 'post', 'comment'] as const;
const HIDE_AT = 3; // flags from different users

// POST { type: 'report' | 'post' | 'comment', id, reason }: 신고. Three different users hide it until an operator looks.
export async function POST(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (!TYPES.includes(b?.type) || !Number.isSafeInteger(b.id) || b.id <= 0 || !REASONS.includes(b.reason)) return Response.json({ error: 'bad request' }, { status: 400 });
  const sql = getSql();
  await sql`insert into flags (target_type, target_id, user_id, reason) values (${b.type}, ${b.id}, ${uid}, ${b.reason}) on conflict do nothing`;
  const enough = sql`(select count(*) from flags where target_type = ${b.type} and target_id = ${b.id}) >= ${HIDE_AT}`;
  if (b.type === 'report') await sql`update reports set hidden = true where id = ${b.id} and ${enough}`;
  if (b.type === 'post') { // photos off the public path only when this flag is the one that hid it
    const [hid] = await sql`update posts set hidden = true where id = ${b.id} and not hidden and ${enough} returning ${photoKeys(sql)}`;
    if (hid) await movePhotos(hid.keys, 'held');
  }
  if (b.type === 'comment') await sql`update comments set hidden = true where id = ${b.id} and ${enough}`;
  return Response.json({ ok: true });
}
