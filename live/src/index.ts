// tayou-live entry: /live (WebSocket, to a random hub), /snapshot (HTTP fallback), /stats (shadow-mode results).
// Spec: docs/superpowers/specs/2026-11-17-subway-live-push-design.md §4.
import { collector, hub, HUBS, type Env } from './env.ts';

export { LiveCollector } from './collector.ts';
export { LiveHub } from './hub.ts';

const ORIGINS = ['https://tayou.co.kr', 'https://www.tayou.co.kr', 'https://tayou-sigma.vercel.app', 'http://localhost:3000']; // the Android app loads tayou.co.kr

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin');
    const allowed = !!origin && ORIGINS.includes(origin);
    const st = url.searchParams.get('st')?.trim() ?? '';

    if (url.pathname === '/live') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 });
      if (!allowed) return new Response('forbidden', { status: 403 });
      if (!st || st.length > 30) return new Response('st', { status: 400 });
      const name = `hub-${Math.floor(Math.random() * HUBS)}`;
      const headers = new Headers(req.headers);
      headers.set('x-hub', name);
      return hub(env, name).fetch(new Request(req, { headers }));
    }

    if (origin && !allowed) return new Response('forbidden', { status: 403 });
    const cors: Record<string, string> = allowed ? { 'Access-Control-Allow-Origin': origin!, Vary: 'Origin' } : {};
    if (url.pathname === '/snapshot') {
      if (!st || st.length > 30) return new Response('st', { status: 400, headers: cors });
      const msg: string | null = await collector(env).view(st);
      return msg ? new Response(msg, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } }) : new Response('unknown station', { status: 404, headers: cors });
    }
    if (url.pathname === '/stats') return Response.json(await collector(env).stats(), { headers: { 'Cache-Control': 'no-store', ...cors } });
    return new Response('not found', { status: 404 });
  },

  async scheduled(_event: unknown, env: Env) {
    await collector(env).ensure();
  },
};
