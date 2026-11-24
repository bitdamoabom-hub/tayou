import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitLive, rideLive, liveSig, type LiveWait } from '../lib/live.ts';

const kst = (hm: string) => Date.parse(`2026-11-24T${hm}:00+09:00`);
const w = (label: string, place: string, arrive: string, leave: string | null): LiveWait => ({
  mode: 'bus', label, place, arriveAt: kst(arrive), leaveAt: leave ? kst(leave) : null, stopsAway: 2, nowName: null, ref: {} });

test('waitLive sorts by leave time, falling back to arrival', () => {
  const p = waitLive([w('A', 'x', '08:20', '08:12'), w('B', 'y', '08:15', '08:09')], 0);
  assert.equal(p.kind === 'wait' && p.items.map((i) => i.label).join(), 'B,A');
  const q = waitLive([w('A', 'x', '08:20', null), w('B', 'y', '08:15', '08:16')], 0);
  assert.equal(q.kind === 'wait' && q.items[0].label, 'B');
});

test('waitLive merges same place into one line', () => {
  const p = waitLive([w('11-3', 'p', '08:15', '08:10'), w('11-5', 'p', '08:12', '08:08')], 0);
  assert.ok(p.kind === 'wait');
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].label, '11-5 08:12, 11-3 08:15');
});

test('liveSig ignores 20s drift but not 40s, and ignores at', () => {
  const sig = (s: number, at = 0) => liveSig(waitLive([{ ...w('A', 'x', '08:12', null), arriveAt: kst('08:12') + s * 1000 }], at));
  assert.equal(sig(0), sig(20, 999));
  assert.notEqual(sig(0), sig(40));
});

test('rideLive stopsAway/total', () => {
  const r = { mode: 'bus' as const, label: '11-5', dest: '강남역', boardSeq: 3, destSeq: 9, busSeq: 6 };
  const p = rideLive(r, 0);
  assert.ok(p.kind === 'ride');
  assert.equal(p.stopsAway, 3);
  assert.equal(p.total, 6);
  const q = rideLive({ ...r, busSeq: null }, 0);
  assert.ok(q.kind === 'ride');
  assert.equal(q.stopsAway, null);
});
