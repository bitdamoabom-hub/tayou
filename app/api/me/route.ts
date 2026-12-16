import { getSql } from '@/lib/db.ts';
import { getUserId, clearSession } from '@/lib/session.ts';
import { alertsLeft, planOf } from '@/lib/subscription.ts';
import { deletePhotos } from '@/lib/photos-server.ts';
import { isLang } from '@/lib/i18n/index.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { errText } from '@/lib/i18n/server.ts';

export async function GET() {
  const uid = await getUserId();
  if (!uid) return Response.json({ user: null });
  const sql = getSql();
  const [u] = await sql`select nickname, email, paused_until::text, subway_notice, handle, pass_on::text from users where id = ${uid}`;
  if (!u) { await clearSession(); return Response.json({ user: null }); } // account gone (deleted, DB reset): drop the cookie, or other APIs still take it
  const { plan, until } = await planOf(sql, uid);
  const left = await alertsLeft(sql, uid, plan);
  return Response.json({ user: { nickname: u.nickname, email: u.email, pausedUntil: u.paused_until, subwayNotice: u.subway_notice, plan, planUntil: until, handle: u.handle, left,
    pass: plan === 'paid' || u.pass_on === kstNow(new Date()).date } }); // pass: today's 쿠팡 패스 (lib/pass.ts)
}

// PATCH { pausedUntil: 'YYYY-MM-DD' | null }: 휴가 모드. Recurring alerts stay quiet through that KST date.
// PATCH { subwayNotice: boolean }: 지하철 운행(지연·무정차) 알림 받기.
// PATCH { lang: 'ko' | 'en' | 'zh' | 'ja' }: 푸시·알림함 언어 (화면 언어는 기기의 lang 쿠키).
export async function PATCH(req: Request) {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (b && typeof b === 'object' && 'lang' in b) {
    if (!isLang(b.lang)) return Response.json({ error: 'bad request' }, { status: 400 });
    try {
      await getSql()`update users set lang = ${b.lang} where id = ${uid}`;
    } catch (e: any) {
      // Until db/051-lang-tw.sql is applied, users_lang_check allows ('ko','en','zh','ja'); store 'zh' safely.
      if (b.lang === 'tw' && e?.code === '23514') {
        await getSql()`update users set lang = ${'zh'} where id = ${uid}`;
      } else throw e;
    }
    return Response.json({ ok: true });
  }
  if (b && typeof b === 'object' && 'subwayNotice' in b) {
    if (typeof b.subwayNotice !== 'boolean') return Response.json({ error: 'bad request' }, { status: 400 });
    await getSql()`update users set subway_notice = ${b.subwayNotice} where id = ${uid}`;
    return Response.json({ ok: true });
  }
  const v = b?.pausedUntil;
  if (v !== null && !(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)))) {
    return Response.json({ error: errText(req, 'err.badDate') }, { status: 400 });
  }
  await getSql()`update users set paused_until = ${v}::date where id = ${uid}`;
  return Response.json({ ok: true });
}

// DELETE: 계정 삭제. Alerts, favorites, devices and subscription records go with it (on delete cascade).
// A Play subscription keeps billing until it is canceled in Play, so the screen says so first.
export async function DELETE() {
  const uid = await getUserId();
  if (!uid) return Response.json({ error: 'login' }, { status: 401 });
  const sql = getSql();
  const [gone] = await sql`delete from users where id = ${uid} returning
    (select coalesce(array_agg(f.key), '{}') from post_photos f join posts p on p.id = f.post_id where p.user_id = users.id) as keys`;
  if (gone) await deletePhotos(gone.keys); // their posts go by cascade; their photos go here
  await sql`delete from notifications where user_id = ${uid}`; // 받은 알림 has no foreign key (db/033), so not by cascade
  await clearSession();
  return Response.json({ ok: true });
}
