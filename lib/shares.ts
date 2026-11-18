// Server only: the live share behind a token (app/api/shares/[token], app/s/[token]).
import { getSql } from './db.ts';

const TOKEN = /^[A-Za-z0-9_-]{22}$/;
export const isToken = (t: string) => TOKEN.test(t);

/** The live share, or null for unknown, ended and expired alike (a stranger can't tell them apart). */
export async function liveShare(token: string) {
  if (!isToken(token)) return null;
  const [s] = await getSql()`select kind, label, dest_name, route_id, plate, dest_seq, line_id, updn, train_no, dest
    from shares where token = ${token} and ended_at is null and expires_at > now()`;
  return s ?? null;
}
