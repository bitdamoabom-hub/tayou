// Builds lib/weather-cells.json: the 기상청 grid cells that hold one of our bus stops or subway stations. /api/weather answers only
// these, so its calls are capped at cells × WEATHER_REFRESHES_PER_DAY however it's called. Re-run after importing stops or stations.
// Read-only on the DB. Usage: npm run import-weather-cells
import { writeFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { toGrid } from '../lib/weather.ts';

const sql = getSql();
const rows = await sql`select st_y(geom::geometry) as lat, st_x(geom::geometry) as lng from stations
  union all select st_y(geom::geometry), st_x(geom::geometry) from subway_stations`;
await sql.end();
const cells = [...new Set(rows.map(r => { const g = toGrid(r.lat, r.lng); return `${g.nx},${g.ny}`; }))].sort();
writeFileSync(new URL('../lib/weather-cells.json', import.meta.url), JSON.stringify(cells) + '\n');
console.log(`${rows.length} stops and stations → ${cells.length} cells`);
