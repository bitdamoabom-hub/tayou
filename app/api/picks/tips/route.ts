import { getSql } from '@/lib/db.ts';
import { getUserId } from '@/lib/session.ts';
import { blockedText } from '@/lib/community.ts';
import { ensureHandle, json, login, writeBlock } from '@/lib/community-server.ts';

const MAX_PENDING_TIPS = 5;

// 옛 제보 폼 검증 (TipSheet는 맛집 1단계에서 없어짐; 이 라우트는 교통 정리 단계에서 지운다).
const MAX_REASON_LEN = 400;

type TipInput = {
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  reason: string;
  signatureMenu: string | null;
  ownerPoint: string | null;
};

/** Validate a user's hidden-gem submission; returns `{ ok: true, value }` or `{ ok: false, error }`. */
function parseTipInput(raw: unknown): { ok: true; value: TipInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '잘못된 요청이에요.' };
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const address = typeof obj.address === 'string' ? obj.address.trim() : '';
  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  const signatureMenu = typeof obj.signatureMenu === 'string' ? obj.signatureMenu.trim() : '';
  const ownerPoint = typeof obj.ownerPoint === 'string' ? obj.ownerPoint.trim() : '';

  if (name.length < 1 || name.length > 60) return { ok: false, error: '가게 이름을 1~60자로 입력해 주세요.' };
  if (address.length > 120) return { ok: false, error: '주소는 120자 이하로 입력해 주세요.' };
  if (reason.length < 10 || reason.length > MAX_REASON_LEN) {
    return { ok: false, error: `추천 이유를 10~${MAX_REASON_LEN}자로 적어 주세요.` };
  }
  if (signatureMenu.length > 80) return { ok: false, error: '추천 메뉴는 80자 이하로 입력해 주세요.' };
  if (ownerPoint.length > 160) return { ok: false, error: '사장님 인상 깊었던 점은 160자 이하로 적어 주세요.' };

  const lat = typeof obj.lat === 'number' && Number.isFinite(obj.lat) && obj.lat >= 33 && obj.lat <= 39 ? obj.lat : null;
  const lng = typeof obj.lng === 'number' && Number.isFinite(obj.lng) && obj.lng >= 124 && obj.lng <= 132 ? obj.lng : null;

  return {
    ok: true,
    value: {
      name,
      address,
      lat,
      lng,
      reason,
      signatureMenu: signatureMenu || null,
      ownerPoint: ownerPoint || null,
    },
  };
}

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
