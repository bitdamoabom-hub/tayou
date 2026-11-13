// Runs one cron round of the Worker locally against the real DB (sends real KakaoTalk messages).
// Usage: npm run worker-once
import { run } from '../worker/src/index.ts';

await run({ ...(process.env as any), APP_URL: process.env.APP_URL ?? 'http://localhost:3000' });
console.log('worker round done');
