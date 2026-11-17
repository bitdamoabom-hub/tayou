// Checks a running tayou-live Worker (wrangler dev or deployed): one station's view over WebSocket, a second push,
// /snapshot and /stats. Usage: node scripts/live-smoke.ts <base http url> [station=강남] [listenSec=12]
const [base = 'http://localhost:8787', st = '강남', listen = '12'] = process.argv.slice(2);
const ORIGIN = 'http://localhost:3000';

const describe = (m: any) => (m.lines ?? []).map((l: any) => `${l.name}: ${l.directions.map((d: any) => `${d.updn}(${d.heading}) ${d.trains.length}대`).join(', ')}`).join(' / ') + (m.stale?.length ? ` · stale ${m.stale.join(',')}` : '');

const views: any[] = [];
// Node's WebSocket (undici) takes headers as a non-standard init option; the Worker rejects /live without an allowed Origin.
const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/live?st=${encodeURIComponent(st)}`, { headers: { Origin: ORIGIN } } as any);
ws.onmessage = e => { const m = JSON.parse(String(e.data)); views.push(m); console.log(`view #${views.length} (srv ${new Date(m.srv).toISOString()}): ${describe(m)}`); };
ws.onclose = e => console.log(`closed ${e.code} ${e.reason}`);
ws.onerror = () => console.log('socket error');

const deadline = Date.now() + 15_000;
while (!views.length && Date.now() < deadline) await new Promise(r => setTimeout(r, 200));
if (!views.length) { console.error('FAIL: no view within 15 s'); process.exit(1); }
await new Promise(r => setTimeout(r, Number(listen) * 1000));
console.log(views.length > 1 ? `pushes in ${listen} s: ${views.length - 1}` : `no second push in ${listen} s (fine if no train moved at this station)`);
const open = await (await fetch(`${base}/stats`)).json() as any;
console.log(`while connected: active hubs ${open.activeHubs.join(',') || '-'}`);
const closed = new Promise(r => ws.addEventListener('close', r));
ws.close();
await closed;

const snap = await fetch(`${base}/snapshot?st=${encodeURIComponent(st)}`, { headers: { Origin: ORIGIN } });
console.log(`snapshot ${snap.status}: ${snap.ok ? describe(await snap.json()) : await snap.text()}`);
const stats = await (await fetch(`${base}/stats`)).json() as any;
const lines = Object.entries(stats.lines as Record<string, { ok: boolean }>);
console.log(`stats: rounds ${stats.rounds}, trains ${stats.trains}, lines ok ${lines.filter(([, v]) => v.ok).length}/${lines.length}, active hubs ${stats.activeHubs.join(',') || '-'}`);
const bad = lines.filter(([, v]) => !v.ok).map(([k]) => k);
if (bad.length) console.log(`lines not ok: ${bad.join(', ')}`);
process.exit(0);

export {}; // a module, so top-level await type-checks
