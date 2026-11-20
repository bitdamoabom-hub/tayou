import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { markNotificationsRead } from '@/lib/notifications-server.ts';

// POST /api/notifications/read — the feed showed my alerts: all unseen ones are seen now (they go 30 minutes later).
export async function POST() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  await markNotificationsRead(getSql(), uid);
  return Response.json({ ok: true });
}
