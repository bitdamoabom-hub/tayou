// Bindings of the tayou-live Worker (wrangler.toml). Typed loosely: this folder is bundled by wrangler, not type-checked by Next.
export type Env = {
  COLLECTOR: any; // DurableObjectNamespace<LiveCollector>
  HUB: any; // DurableObjectNamespace<LiveHub>
  SEOUL_SUBWAY_POSITION_KEY: string;
  SEOUL_SUBWAY_ARRIVAL_KEY: string;
};

export const HUBS = 4; // a Durable Object takes up to 32,768 sockets; 4 leaves room well past 10,000 users
export const collector = (env: Env) => env.COLLECTOR.get(env.COLLECTOR.idFromName('main'));
export const hub = (env: Env, name: string) => env.HUB.get(env.HUB.idFromName(name));
