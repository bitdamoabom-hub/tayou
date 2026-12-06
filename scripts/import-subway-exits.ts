// Extracts all subway station exit coordinates from OSM (.cache/osm-subway-exits.json) into lib/subway-exits.json.
// Usage: node scripts/import-subway-exits.ts [--osm path] [--dry]
import fs from 'node:fs';
import type { LatLng } from '../lib/geo.ts';
import { buildSubwayExits, type OsmEntrance } from '../lib/subway-exits.ts';
import { matchKey } from '../lib/subway-stations.ts';

const OUT = 'lib/subway-exits.json';
const GRAPH = 'lib/transit-graph.json';

function argVal(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const g = JSON.parse(fs.readFileSync(GRAPH, 'utf8')) as { subway: Record<string, [number, number]> };
const coords: Record<string, LatLng> = {};
for (const [name, [lng5, lat5]] of Object.entries(g.subway)) {
  const k = matchKey(name);
  if (!coords[k]) coords[k] = { lng: lng5 / 1e5, lat: lat5 / 1e5 };
}

const osmPath = argVal('--osm', '.cache/osm-subway-exits.json');
const raw = JSON.parse(fs.readFileSync(osmPath, 'utf8')) as {
  elements?: { lat: number; lon: number; tags?: { ref?: string; name?: string; description?: string; 'description:ko'?: string } }[];
};
const nodes: OsmEntrance[] = (raw.elements ?? []).map(e => ({
  lat: e.lat,
  lng: e.lon,
  ref: e.tags?.ref,
  name: e.tags?.name,
  desc: e.tags?.['description:ko'] ?? e.tags?.description,
}));

const data = buildSubwayExits(coords, nodes);
const json = JSON.stringify(data);
const exits = Object.values(data).reduce((s, list) => s + list.length, 0);
console.log(`Stations: ${Object.keys(data).length}/${Object.keys(coords).length}, Exits: ${exits}, Size: ${(json.length / 1024).toFixed(1)} KB`);

if (!process.argv.includes('--dry')) {
  fs.writeFileSync(OUT, json);
  console.log(`Wrote ${OUT}`);
}
