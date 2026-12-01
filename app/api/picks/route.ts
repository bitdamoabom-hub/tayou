import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { json } from '@/lib/community-server.ts';
import { loadHiddenGems } from '@/lib/food-picks-server.ts';
import { PICK_KEYWORD_SET, type PickKeywordId } from '@/lib/food-tier.ts';

// GET /api/picks?area=&tag=&tier=&q=&sort=votes|recent|rating&bookmarked=1&voted=1
export async function GET(req: Request) {
  const url = new URL(req.url);
  const area = url.searchParams.get('area')?.trim() || '';
  const tag = url.searchParams.get('tag')?.trim() || '';
  const tierRaw = Number(url.searchParams.get('tier'));
  const tier = Number.isInteger(tierRaw) && tierRaw >= 1 && tierRaw <= 5 ? tierRaw : null;
  const q = url.searchParams.get('q')?.trim().toLowerCase() || '';
  const sort = url.searchParams.get('sort') || 'votes';
  const onlyBookmarked = url.searchParams.get('bookmarked') === '1';
  const onlyVoted = url.searchParams.get('voted') === '1';

  const uid = await getUserId();
  const sql = getSql();
  let picks = await loadHiddenGems(sql, { uid });

  if (area && area !== 'all') {
    picks = picks.filter(p => p.area === area);
  }
  if (tag && PICK_KEYWORD_SET.has(tag)) {
    const kw = tag as PickKeywordId;
    picks = picks.filter(p => p.editorTags.includes(kw) || p.topKeywords.some(k => k.id === kw));
  }
  if (tier !== null) {
    picks = picks.filter(p => p.tier.level === tier);
  }
  if (onlyBookmarked) {
    picks = picks.filter(p => p.bookmarked);
  }
  if (onlyVoted) {
    picks = picks.filter(p => p.myVote !== null);
  }
  if (q) {
    picks = picks.filter(p => {
      const hay = [
        p.name,
        p.category,
        p.address,
        p.ownerBelief ?? '',
        p.story,
        p.submitterHandle ?? '',
        ...p.menus,
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  if (sort === 'recent') {
    picks.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id);
  } else if (sort === 'rating') {
    picks.sort((a, b) => b.rating - a.rating || b.votesCount - a.votesCount || a.id - b.id);
  } else {
    picks.sort((a, b) => b.votesCount - a.votesCount || b.rating - a.rating || a.id - b.id);
  }

  return json({ picks, total: picks.length });
}
