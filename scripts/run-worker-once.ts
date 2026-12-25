// Runs one cron round of the Worker locally against the real DB (sends real web pushes).
// Usage: npm run worker-once (buses) · npm run worker-once -- --subway · npm run worker-once -- --city
// Imported per mode: the bus/subway modules import JSON without `with { type: 'json' }`, which plain node refuses, so --city loads only its own.
const env = { ...(process.env as any), APP_URL: process.env.APP_URL ?? 'http://localhost:3000' };
if (process.argv.includes('--city')) {
  const { runCity, CITY_CRON, PLACES_CRON } = await import('../worker/src/city.ts');
  await runCity(env, CITY_CRON, Date.now());
  for (let i = 0; i < 5; i++) await runCity(env, PLACES_CRON, Date.now() + i * 60_000); // all five turns
}
else if (process.argv.includes('--subway')) await (await import('../worker/src/subway.ts')).runSubway(env);
else await (await import('../worker/src/index.ts')).run(env);
console.log('worker round done');
export {}; // a module, for top-level await
