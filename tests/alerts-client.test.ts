import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAlerts, loadMe } from '../lib/alerts-client.ts';

// 11-23: a failed load must not look like "logged out" or "no alerts".
const answer = (status: number, body: unknown) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };

test('loadMe: logged out is null, a failure throws', async () => {
  answer(200, { user: null });
  assert.equal(await loadMe(), null);
  answer(500, { error: 'db' });
  await assert.rejects(loadMe());
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await assert.rejects(loadMe());
});

test('loadAlerts: a failure throws instead of an empty list', async () => {
  answer(200, { alerts: [] });
  assert.deepEqual(await loadAlerts(), []);
  answer(503, {});
  await assert.rejects(loadAlerts());
});
