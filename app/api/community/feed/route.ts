import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { parsePlace } from '@/lib/community.ts';
import { feedQueryOk, feedRows, json } from '@/lib/community-server.ts';

const MAX_KEYS = 12;

// GET ?keys=<place>,<place>&cat=all|report|<category>&before=<post id> → the 동네 tab's 내 장소 (and home's 내 길 소식 with cat=report):
// my places' active reports (first page only) and their posts, newest first, 20 a page. Differs per person, so no CDN.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const keys = [...new Set((q.get('keys') ?? '').split(',').filter(k => parsePlace(k)))].slice(0, MAX_KEYS);
  const cat = q.get('cat') ?? 'all', before = q.get('before');
  if (!feedQueryOk(cat, before)) return json({ error: 'bad request' }, 400);
  if (!keys.length) return json({ reports: [], posts: [], more: false });
  return json(await feedRows(getSql(), keys, cat, before, await getUserId()));
}
