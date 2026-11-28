import { getSql } from '@/lib/db.ts';
import { cleanEmail, codeHash, CODE_MIN, ipHash, isReviewEmail, newCode, refusal, type Counts } from '@/lib/email-login.ts';
import { sendMail } from '@/lib/mail.ts';
import { langOf } from '@/lib/i18n/server.ts';
import { t } from '@/lib/i18n/index.ts';

// POST { email } → a 6-digit code by mail. Refusals come back as { error: <Refusal> } with 429; the screen words them.
export async function POST(req: Request) {
  const email = cleanEmail((await req.json().catch(() => null))?.email);
  if (!email) return Response.json({ error: 'bad_email' }, { status: 400 });
  if (isReviewEmail(email)) return Response.json({ ok: true, password: true }); // 심사용 계정: the screen asks for its password
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
  const ipH = ipHash(ip);
  const sql = getSql();
  const day = sql`date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'`;
  const month = sql`date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'`;

  // shortcut: count-then-insert can let two requests in the same instant both pass; fine for these caps, add a lock if abused
  const [c] = await sql`
    select
      count(*) filter (where email = ${email} and created_at >= ${day})::int as "emailToday",
      count(*) filter (where ip_hash = ${ipH} and created_at >= now() - interval '1 hour')::int as "ipHour",
      count(*) filter (where created_at >= ${day})::int as today,
      count(*) filter (where created_at >= ${month})::int as month,
      exists (select 1 from users where lower(email) = ${email}) as known
    from email_codes where created_at >= ${month} or created_at >= now() - interval '1 hour'`;
  const isNew = !c.known;
  const why = refusal(c as Counts, isNew);
  if (why) return Response.json({ error: why }, { status: 429 });

  const code = newCode();
  const lang = langOf(req);
  // saved before sending so the code always works once it arrives; dropped again if the mail didn't go
  const [{ id }] = await sql`insert into email_codes (email, code_hash, ip_hash, is_new) values (${email}, ${codeHash(email, code)}, ${ipH}, ${isNew}) returning id`;
  const sent = await sendMail({
    to: email,
    subject: t(lang, 'login.mail.subject', { code }),
    text: t(lang, 'login.mail.text', { code, min: CODE_MIN }),
    html: `<p style="font-size:15px">${t(lang, 'login.mail.lead')}</p><p style="font-size:32px;font-weight:800;letter-spacing:6px">${code}</p>`
      + `<p style="color:#666;font-size:13px">${t(lang, 'login.mail.note', { min: CODE_MIN })}</p>`,
  });
  if (!sent) {
    await sql`delete from email_codes where id = ${id}`;
    return Response.json({ error: 'send_failed' }, { status: 502 });
  }
  await sql`delete from email_codes where created_at < now() - interval '40 days'`.catch(() => {});
  return Response.json({ ok: true });
}
