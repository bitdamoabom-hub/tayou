// A fan-out hub: holds screens' sockets (hibernating between pushes), tagged by station, and forwards the collector's
// changed views to the sockets of that station. Spec §4-5.
import { DurableObject } from 'cloudflare:workers';
import { collector, type Env } from './env.ts';

export class LiveHub extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const st = new URL(req.url).searchParams.get('st') ?? '';
    const name = req.headers.get('x-hub') ?? '';
    if ((await this.ctx.storage.get('name')) !== name) await this.ctx.storage.put('name', name);
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, ['st:' + st]);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // keep-alives never wake the hub
    const msg: string | null = await collector(this.env).view(st);
    if (!msg) server.close(4404, 'unknown station');
    else {
      server.send(msg);
      if (this.ctx.getWebSockets().length === 1) await collector(this.env).hubActive(name, true);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  /** station → message string, from the collector. */
  async push(changed: Record<string, string>) {
    for (const [st, msg] of Object.entries(changed)) {
      for (const ws of this.ctx.getWebSockets('st:' + st)) { try { ws.send(msg); } catch { /* closing socket */ } }
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try { ws.close(code, reason); } catch { /* reserved codes (1005/1006) can't be echoed */ }
    await this.left(ws);
  }
  async webSocketError(ws: WebSocket) { await this.left(ws); }

  async left(ws: WebSocket) {
    const open = this.ctx.getWebSockets().filter((w: WebSocket) => w !== ws && w.readyState === WebSocket.OPEN);
    if (!open.length) await collector(this.env).hubActive((await this.ctx.storage.get('name')) ?? '', false);
  }
}
