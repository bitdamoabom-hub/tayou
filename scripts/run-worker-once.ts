// Runs one cron round of the Worker locally against the real DB (sends real web pushes).
// Usage: npm run worker-once (buses) · npm run worker-once -- --subway
import { run } from '../worker/src/index.ts';
import { runSubway } from '../worker/src/subway.ts';

const env = { ...(process.env as any), APP_URL: process.env.APP_URL ?? 'http://localhost:3000' };
await (process.argv.includes('--subway') ? runSubway(env) : run(env));
console.log('worker round done');
