import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busCdn, busHeaders } from '../lib/bus-cache.ts';

const DAY = 'public, max-age=3600, s-maxage=86400';

test('off: live kinds have no cache header', () => {
  for (const k of ['stop', 'arrivals', 'positions', 'seats', 'quota', 'failed'] as const) assert.deepEqual(busHeaders(k, false), {}, k);
});

test('off: stops and line keep the day cache', () => {
  assert.deepEqual(busHeaders('stops', false), { 'Cache-Control': DAY });
  assert.deepEqual(busHeaders('line', false), { 'Cache-Control': DAY });
});

test('on: same headers as the 2026-11-17 deploy', () => {
  const on = (k: Parameters<typeof busHeaders>[0]) => busHeaders(k, true)['Cache-Control'];
  assert.equal(on('stop'), 'public, s-maxage=20');
  assert.equal(on('arrivals'), 'public, s-maxage=20');
  assert.equal(on('positions'), 'public, s-maxage=10, stale-while-revalidate=10');
  assert.equal(on('seats'), 'public, s-maxage=60');
  assert.equal(on('stops'), DAY);
  assert.equal(on('line'), DAY);
  assert.equal(on('quota'), 'public, s-maxage=60');
  assert.equal(on('failed'), 'public, s-maxage=10');
});

test('busCdn reads BUS_CDN', () => {
  const old = process.env.BUS_CDN;
  try {
    process.env.BUS_CDN = '1'; assert.equal(busCdn(), true);
    process.env.BUS_CDN = '0'; assert.equal(busCdn(), false);
    delete process.env.BUS_CDN; assert.equal(busCdn(), false);
  } finally { if (old === undefined) delete process.env.BUS_CDN; else process.env.BUS_CDN = old; }
});
