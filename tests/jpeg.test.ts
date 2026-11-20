import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripExif } from '../lib/jpeg.ts';

const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
const exif = [0x45, 0x78, 0x69, 0x66]; // "Exif" (a phone puts the GPS in here)
const jpeg = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat()]);
const scan = [...seg(0xda, [1, 2]), 0x78, 0x78, 0xff, 0xd9];

test('stripExif: drops every APP1 (Exif) segment before the scan, keeps the rest byte for byte', () => {
  const app0 = seg(0xe0, [9, 9]);
  const out = stripExif(jpeg(app0, seg(0xe1, exif), seg(0xe1, exif), scan))!;
  assert.deepEqual([...out], [0xff, 0xd8, ...app0, ...scan]);
});

test('stripExif: a JPEG without Exif comes back unchanged', () => {
  const j = jpeg(seg(0xe0, [1]), scan);
  assert.deepEqual([...stripExif(j)!], [...j]);
});

test('stripExif: not a JPEG, empty, or a broken segment length → null', () => {
  assert.equal(stripExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null); // PNG
  assert.equal(stripExif(new Uint8Array([])), null);
  assert.equal(stripExif(jpeg([0xff, 0xe1, 0x40, 0x00, 1, 2])), null); // says 16k long, isn't
  assert.equal(stripExif(jpeg(seg(0xe0, [1]))), null); // no scan: not an image
});
