import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fetchHedged } from '../lib/http.ts';

// A server whose first answer stalls, like data.go.kr does now and then (connect and TLS fast, response ~9s late).
async function server(stallFirstMs: number) {
  let n = 0;
  const s = createServer((_req, res) => {
    const i = ++n;
    setTimeout(() => res.end(`answer ${i}`), i === 1 ? stallFirstMs : 5);
  });
  await new Promise<void>(r => s.listen(0, r));
  const url = `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
  return { url, calls: () => n, close: () => { s.closeAllConnections(); s.close(); } };
}

test('fetchHedged: a stalled answer is overtaken by a second request', async () => {
  const s = await server(3000);
  const t = performance.now();
  const r = await fetchHedged(s.url, { hedgeMs: 100, timeoutMs: 2000 });
  assert.equal(await r.text(), 'answer 2');
  assert.ok(performance.now() - t < 1000);
  s.close();
});

test('fetchHedged: a fast answer sends only one request', async () => {
  const s = await server(5);
  assert.equal(await (await fetchHedged(s.url, { hedgeMs: 200, timeoutMs: 2000 })).text(), 'answer 1');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(s.calls(), 1);
  s.close();
});

test('fetchHedged: without hedgeMs it is a plain fetch with a timeout', async () => {
  const s = await server(1000);
  await assert.rejects(fetchHedged(s.url, { timeoutMs: 100 }));
  assert.equal(s.calls(), 1);
  s.close();
});
