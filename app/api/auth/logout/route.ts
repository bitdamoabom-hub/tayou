import { clearSession } from '@/lib/session.ts';

export async function POST() {
  await clearSession();
  return Response.json({ ok: true });
}
