import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanEmail, codeHash, LIMITS, newCode, refusal, sameHash } from '../lib/email-login.ts';

const ok = { emailToday: 0, ipHour: 0, today: 0, month: 0 };

test('refusal: the user\'s limits, service caps first, the month cap only for new emails', () => {
  assert.equal(refusal(ok, true), null);
  assert.equal(refusal({ ...ok, emailToday: 1 }, false), 'email_day');
  assert.equal(refusal({ ...ok, ipHour: 1 }, false), 'ip_hour');
  assert.equal(refusal({ ...ok, today: LIMITS.perDay, emailToday: 1 }, false), 'day_full');
  assert.equal(refusal({ ...ok, month: LIMITS.perMonth }, true), 'month_full');
  assert.equal(refusal({ ...ok, month: LIMITS.perMonth }, false), null); // existing accounts can still sign in
});

test('cleanEmail: trimmed and lowercased, junk refused', () => {
  assert.equal(cleanEmail('  Wang.Li@QQ.com '), 'wang.li@qq.com');
  for (const bad of ['', 'a@b', 'no at.com', 'a b@c.com', 42, null, `${'a'.repeat(250)}@b.com`]) assert.equal(cleanEmail(bad), null);
});

test('codes: six digits, hashed per email', () => {
  assert.match(newCode(), /^\d{6}$/);
  assert.ok(sameHash(codeHash('a@b.com', '012345'), codeHash('a@b.com', '012345')));
  assert.ok(!sameHash(codeHash('a@b.com', '012345'), codeHash('c@b.com', '012345')));
});
