// Server-side Hidden Gems query & aggregation helpers (Supabase pooler-safe: sequential low-concurrency queries).
import type { Sql } from 'postgres';
import {
  PICK_KEYWORD_SET,
  PICK_SITUATION_SET,
  VALUE_FEEL_SET,
  aggregatePick,
  scoutScore,
  scoutTierOf,
  shopTierOf,
  type CountStat,
  type HiddenGemPick,
  type JudgeRow,
  type PickKeywordId,
  type PickNoteRow,
  type PickSituationId,
  type ScoutLeaderRow,
  type ValueFeelId,
  type VoteInput,
  VERIFY_MIN_OTHERS,
} from './food-tier.ts';
import type { Lang } from './i18n/index.ts';
import type { PickText } from './food-picks.ts';

type RawPickRow = {
  id: number;
  slug: string | null;
  name: string;
  category: string;
  area: string;
  lat: number;
  lng: number;
  address: string;
  phone: string;
  hours: string;
  rating: number;
  reviews: number;
  owner_belief: string | null;
  story: string;
  menus: string[] | string;
  i18n: Partial<Record<Exclude<Lang, 'ko'>, PickText>> | string | null;
  editor_tags: string[] | null;
  submitter_handle: string | null;
  votes_count: number;
  created_at: string | Date;
  kakao_place_id: string | null;
  created_by: number | null;
  verified: boolean;
};

type RawVoteRow = {
  pick_id: number;
  user_id: number;
  keywords: string[] | null;
  situation: string | null;
  value_feel: string | null;
  note: string | null;
  needs: string[] | null;
  verdict: string | null;
  menu: string | null;
  updated_at: string | Date;
};

function parseJson<T>(v: T | string | null | undefined, fallback: T): T {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v) as T; } catch { return fallback; }
  }
  return v;
}

function topStats<T extends string>(map: Map<T, number>, limit = 5): CountStat<T>[] {
  return [...map.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/** Load published picks with aggregated vote stats (tier, top keywords, situations, value feel) and optional user state. */
export async function loadHiddenGems(
  sql: Sql,
  opts: { uid?: number | null; pickId?: number; slug?: string; includeHidden?: boolean; kakaoId?: string; onlyVerified?: boolean; recBy?: number } = {},
): Promise<HiddenGemPick[]> {
  const uid = opts.uid ?? null;
  const rows = await sql<RawPickRow[]>`
    select id::int, slug, name, category, area, lat, lng, address, phone, hours,
           rating, reviews, owner_belief, story, menus, i18n, editor_tags,
           submitter_handle, votes_count, created_at, kakao_place_id, created_by::int, verified
    from food_picks
    where 1 = 1
      ${opts.includeHidden ? sql`` : sql`and status = 'published'`}
      ${opts.onlyVerified ? sql`and verified` : sql``}
      ${opts.kakaoId ? sql`and kakao_place_id = ${opts.kakaoId}` : sql``}
      ${opts.recBy ? sql`and id in (select pick_id from food_votes where user_id = ${opts.recBy})` : sql``}
      ${opts.pickId ? sql`and id = ${opts.pickId}` : sql``}
      ${opts.slug ? sql`and slug = ${opts.slug}` : sql``}
    order by votes_count desc, id asc
  `;
  if (!rows.length) return [];

  const ids = rows.map(r => r.id);
  const votes = await sql<RawVoteRow[]>`
    select pick_id::int, user_id::int, keywords, situation, value_feel, note, needs, verdict, menu, updated_at
    from food_votes
    where pick_id = any(${ids})
  `;
  const judgeRows = await sql<{ pick_id: number; user_id: number; verdict: string }[]>`
    select pick_id::int, user_id::int, verdict from food_judgments where pick_id = any(${ids})
  `;
  const judgesByPick = new Map<number, JudgeRow[]>();
  for (const j of judgeRows) {
    const row = { userId: j.user_id, verdict: j.verdict };
    const list = judgesByPick.get(j.pick_id);
    if (list) list.push(row);
    else judgesByPick.set(j.pick_id, [row]);
  }

  let bookmarkedSet = new Set<number>();
  if (uid) {
    const bms = await sql<{ pick_id: number }[]>`
      select pick_id::int from food_bookmarks where user_id = ${uid} and pick_id = any(${ids})
    `;
    bookmarkedSet = new Set(bms.map(b => b.pick_id));
  }

  const byPick = new Map<number, RawVoteRow[]>();
  for (const v of votes) {
    const list = byPick.get(v.pick_id);
    if (list) list.push(v);
    else byPick.set(v.pick_id, [v]);
  }

  return rows.map(r => {
    const pv = byPick.get(r.id) ?? [];
    const kwCounts = new Map<PickKeywordId, number>();
    const sitCounts = new Map<PickSituationId, number>();
    const valCounts = new Map<ValueFeelId, number>();
    let myVote: VoteInput | null = null;

    for (const v of pv) {
      for (const k of v.keywords ?? []) {
        if (PICK_KEYWORD_SET.has(k)) {
          const id = k as PickKeywordId;
          kwCounts.set(id, (kwCounts.get(id) ?? 0) + 1);
        }
      }
      if (v.situation && PICK_SITUATION_SET.has(v.situation)) {
        const s = v.situation as PickSituationId;
        sitCounts.set(s, (sitCounts.get(s) ?? 0) + 1);
      }
      if (v.value_feel && VALUE_FEEL_SET.has(v.value_feel)) {
        const vf = v.value_feel as ValueFeelId;
        valCounts.set(vf, (valCounts.get(vf) ?? 0) + 1);
      }
      if (uid && v.user_id === uid) {
        myVote = {
          keywords: (v.keywords ?? []).filter((k): k is PickKeywordId => PICK_KEYWORD_SET.has(k)),
          situation: v.situation && PICK_SITUATION_SET.has(v.situation) ? (v.situation as PickSituationId) : null,
          valueFeel: v.value_feel && VALUE_FEEL_SET.has(v.value_feel) ? (v.value_feel as ValueFeelId) : null,
          note: v.note ?? null,
        };
      }
    }

    const agg = aggregatePick(
      pv.map(v => ({ userId: v.user_id, needs: v.needs ?? [], verdict: v.verdict, menu: v.menu, note: v.note })),
      judgesByPick.get(r.id) ?? [],
      { verified: r.verified, uid },
    );
    const votesCount = agg.trust;
    const editorTags = (r.editor_tags ?? []).filter((k): k is PickKeywordId => PICK_KEYWORD_SET.has(k));
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      category: r.category,
      area: r.area,
      lat: Number(r.lat),
      lng: Number(r.lng),
      address: r.address,
      phone: r.phone,
      hours: r.hours,
      rating: Number(r.rating),
      reviews: Number(r.reviews),
      ownerBelief: r.owner_belief,
      story: r.story,
      menus: parseJson<string[]>(r.menus, []),
      i18n: parseJson<Partial<Record<Exclude<Lang, 'ko'>, PickText>> | null>(r.i18n, null),
      editorTags,
      submitterHandle: r.submitter_handle,
      votesCount,
      tier: shopTierOf(votesCount),
      topKeywords: topStats(kwCounts, 6),
      situations: topStats(sitCounts, 5),
      valueFeels: topStats(valCounts, 3),
      myVote,
      bookmarked: bookmarkedSet.has(r.id),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      kakaoId: r.kakao_place_id,
      verified: r.verified,
      mine: uid !== null && r.created_by === uid,
      ...agg,
    };
  });
}

/** Recent short cheering notes left by visitors who recommended a pick. */
export async function loadPickNotes(sql: Sql, pickId: number, viewer: number | null, limit = 30): Promise<PickNoteRow[]> {
  const rows = await sql<{
    user_id: number;
    handle: string | null;
    note: string;
    keywords: string[] | null;
    situation: string | null;
    value_feel: string | null;
    updated_at: string | Date;
  }[]>`
    select v.user_id::int, u.handle, v.note, v.keywords, v.situation, v.value_feel, v.updated_at
    from food_votes v
    left join users u on u.id = v.user_id
    left join food_maps m on m.user_id = v.user_id
    where v.pick_id = ${pickId} and v.note is not null and btrim(v.note) <> ''
      -- 나만 보기 지도의 메모·닉네임은 본인에게만 (spec §5 신뢰도)
      and (coalesce(m.visibility, 'private') <> 'private' or v.user_id = ${viewer ?? 0})
    order by v.updated_at desc
    limit ${limit}
  `;
  return rows.map(r => ({
    id: `${pickId}-${r.user_id}`,
    handle: r.handle ?? '익명 미식가',
    note: r.note,
    keywords: (r.keywords ?? []).filter((k): k is PickKeywordId => PICK_KEYWORD_SET.has(k)),
    situation: r.situation && PICK_SITUATION_SET.has(r.situation) ? (r.situation as PickSituationId) : null,
    valueFeel: r.value_feel && VALUE_FEEL_SET.has(r.value_feel) ? (r.value_feel as ValueFeelId) : null,
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  }));
}

/** Top submitters (scouts) ranked by scoutScore(approvedCount, receivedVotes), plus optional current user summary. */
export async function loadScoutLeaderboard(sql: Sql, uid: number | null, limit = 10): Promise<{
  leaders: ScoutLeaderRow[];
  me: ScoutLeaderRow | null;
}> {
  const rows = await sql<{
    user_id: number;
    handle: string | null;
    approved_count: number;
    received_votes: number;
    latest_pick_name: string | null;
  }[]>`
    select
      p.submitted_by::int as user_id,
      coalesce(max(u.handle), max(p.submitter_handle), '미식가') as handle,
      count(*)::int as approved_count,
      coalesce(sum(p.votes_count), 0)::int as received_votes,
      (array_agg(p.name order by p.created_at desc))[1] as latest_pick_name
    from food_picks p
    left join users u on u.id = p.submitted_by
    where p.status = 'published' and p.submitted_by is not null
    group by p.submitted_by
  `;

  const ranked = rows
    .map(r => {
      const score = scoutScore(r.approved_count, r.received_votes);
      return {
        userId: r.user_id,
        row: {
          handle: r.handle ?? '미식가',
          approvedCount: r.approved_count,
          receivedVotes: r.received_votes,
          score,
          tier: scoutTierOf(score),
          latestPickName: r.latest_pick_name,
        } satisfies ScoutLeaderRow,
      };
    })
    .sort((a, b) => b.row.score - a.row.score || b.row.approvedCount - a.row.approvedCount);

  let me: ScoutLeaderRow | null = null;
  if (uid) {
    const found = ranked.find(x => x.userId === uid);
    if (found) {
      me = found.row;
    } else {
      const [u] = await sql<{ handle: string | null }[]>`select handle from users where id = ${uid}`;
      me = {
        handle: u?.handle ?? '새 미식가',
        approvedCount: 0,
        receivedVotes: 0,
        score: 0,
        tier: scoutTierOf(0),
        latestPickName: null,
      };
    }
  }

  return { leaders: ranked.slice(0, limit).map(x => x.row), me };
}

/** Resolve either a numeric pick id ("12") or legacy slug ("p3") to its numeric DB id. */
export async function resolvePickId(sql: Sql, idOrSlug: string): Promise<number | null> {
  const s = idOrSlug.trim();
  if (/^\d{1,12}$/.test(s)) {
    const [r] = await sql<{ id: number }[]>`select id::int from food_picks where id = ${Number(s)}`;
    return r?.id ?? null;
  }
  const [r] = await sql<{ id: number }[]>`select id::int from food_picks where slug = ${s}`;
  return r?.id ?? null;
}

/** Recount trust (distinct recommenders ∪ agree judges) into votes_count and promote to verified once 2 others back it (never demoted). */
export async function syncPickTrust(sql: Sql, pickId: number): Promise<{ trust: number; verified: boolean }> {
  const [r] = await sql<{ trust: number; verified: boolean }[]>`
    with people as (
      select user_id from food_votes where pick_id = ${pickId}
      union
      select user_id from food_judgments where pick_id = ${pickId} and verdict = 'agree'
    )
    update food_picks p
    set votes_count = (select count(*)::int from people),
        verified = p.verified or p.created_by is null
          or (select count(*) from people where user_id is distinct from p.created_by) >= ${VERIFY_MIN_OTHERS},
        updated_at = now()
    where p.id = ${pickId}
    returning votes_count as trust, verified
  `;
  return r ?? { trust: 0, verified: false };
}
