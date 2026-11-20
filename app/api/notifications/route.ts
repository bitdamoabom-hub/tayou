import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { listNotifications } from '@/lib/notifications-server.ts';

// GET /api/notifications?before=<id> — my 받은 알림, newest first, 30 a page. Only ones still within their time (lib/notifications.ts).
export async function GET(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const before = Number(new URL(req.url).searchParams.get('before'));
  return Response.json(await listNotifications(getSql(), uid, Number.isSafeInteger(before) && before > 0 ? before : undefined),
    { headers: { 'Cache-Control': 'private, no-store' } });
}
