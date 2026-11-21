import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classDefs, crossSectionClasses } from '../lib/css-sections.ts';

// Overrides that were already in globals.css on purpose (a later section makes the same class bigger to tap or restyles it).
// Anything else defined under two sections is two screens sharing a name: rename the newer one (e.g. al-row → al-item, 11-21).
const KNOWN = new Set([
  'section-title', 'radius-chips', 'sub-pin', 'sub-stn', 'sub-meta', 'sub-pick', 'cm-cats', 'tw-thumb', 'ws-shot', 'ws-add', 'ws-preview',
]);

test('a class is defined under one screen section of globals.css', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  const clash = crossSectionClasses(css).filter(c => !KNOWN.has(c.name));
  assert.deepEqual(clash.map(c => `.${c.name}: ${c.at.map(d => `line ${d.line} (${d.section})`).join(' / ')}`), []);
});

test('catches two screens defining the same class', () => {
  const css = '/* home */\n.al-row { display: flex; }\n/* 알림 tab */\n.al-row { padding: 0; }\n';
  assert.deepEqual(crossSectionClasses(css).map(c => c.name), ['al-row']);
});

test('ignores overrides: media queries, compound selectors, same section', () => {
  const css = '/* home */\n.a { color: red; }\n.a { margin: 0; }\n/* other */\n.b .a { x: 1; }\n.a.on { x: 1; }\n@media (min-width: 1px) { .a { x: 1; } }\n';
  assert.deepEqual(crossSectionClasses(css), []);
  assert.deepEqual(classDefs(css).map(d => [d.name, d.section, d.line]), [['a', 'home', 2], ['a', 'home', 3]]);
});

test('reads selector lists and :is() commas', () => {
  const css = '/* s */\n.x, .y,\n.z { }\n:is(.p, .q) { }\n';
  assert.deepEqual(classDefs(css).map(d => d.name), ['x', 'y', 'z']);
});
