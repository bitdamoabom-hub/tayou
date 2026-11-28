import { getSql } from '@/lib/db.ts';
import { cleanEmail, codeHash, CODE_MIN, isReviewEmail, MAX_TRIES, reviewPassOk, sameHash } from '@/lib/email-login.ts';
import { setSession } from '@/lib/session.ts';
import { langOf } from '@/lib/i18n/server.ts';

// POST { email, code } → our session cookie. Signs into the account that already has this email (a Google one too), else makes one.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = cleanEmail(body?.email), code = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!email || !code) return Response.json({ error: 'bad_code' }, { status: 400 });
  const sql = getSql();

  if (isReviewEmail(email)) {
    // 심사용 계정: 5 wrong passwords an hour, counted as used rows so the code path never picks them
    const [{ n }] = await sql`select count(*)::int as n from email_codes where email = ${email} and created_at >= now() - interval '1 hour'`;
    if (n >= MAX_TRIES) return Response.json({ error: 'expired' }, { status: 429 });
    if (!reviewPassOk(code)) {
      await sql`insert into email_codes (email, code_hash, is_new, used_at) values (${email}, 'wrong-password', false, now())`;
      return Response.json({ error: 'wrong', left: MAX_TRIES - n - 1 }, { status: 400 });
    }
  } else if (!/^\d{6}$/.test(code)) return Response.json({ error: 'bad_code' }, { status: 400 });
  else {
    const [row] = await sql`
      select id, code_hash as hash, tries from email_codes
      where email = ${email} and used_at is null and created_at >= now() - make_interval(mins => ${CODE_MIN})
      order by created_at desc limit 1`;
    if (!row || row.tries >= MAX_TRIES) return Response.json({ error: 'expired' }, { status: 400 });
    if (!sameHash(row.hash, codeHash(email, code))) {
      await sql`update email_codes set tries = tries + 1 where id = ${row.id}`;
      return Response.json({ error: 'wrong', left: MAX_TRIES - row.tries - 1 }, { status: 400 });
    }
    // used_at in the same statement as the check: a code signs in once even if sent twice at the same moment
    const [claimed] = await sql`update email_codes set used_at = now() where id = ${row.id} and used_at is null returning id`;
    if (!claimed) return Response.json({ error: 'expired' }, { status: 400 });
  }

  const [found] = await sql`select id from users where lower(email) = ${email} order by id limit 1`;
  let id = found?.id, isNew = false;
  if (!id) {
    // firebase_uid is required and unique: email accounts get their own namespace there
    [{ id }] = await sql`insert into users (firebase_uid, email) values (${`email:${email}`}, ${email})
      on conflict (firebase_uid) do update set email = excluded.email returning id`;
    isNew = true;
  }
  await sql`update users set lang = ${langOf(req)} where id = ${id}`.catch(() => {});
  await setSession(Number(id));
  return Response.json({ ok: true, isNew });
}
