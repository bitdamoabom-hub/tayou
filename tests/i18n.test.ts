import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clock, dictFor, fill, isLang, pickLang, t, LANGS } from '../lib/i18n/index.ts';
import { ko } from '../lib/i18n/ko.ts';
import { en } from '../lib/i18n/en.ts';
import { zh } from '../lib/i18n/zh.ts';
import { ja } from '../lib/i18n/ja.ts';

test('pickLang: cookie wins, then Accept-Language in q order, else Korean', () => {
  assert.equal(pickLang(undefined, 'en-US,en;q=0.9'), 'en');
  assert.equal(pickLang('ja', 'en'), 'ja');
  assert.equal(pickLang('xx', null), 'ko');
  assert.equal(pickLang(undefined, 'zh-TW'), 'zh');
  assert.equal(pickLang(undefined, 'zh-Hans-CN,zh;q=0.9'), 'zh');
  assert.equal(pickLang(undefined, 'fr'), 'ko');
  assert.equal(pickLang(undefined, 'fr-FR,ja;q=0.5,en;q=0.8'), 'en');
  assert.equal(pickLang(undefined, 'en;q=0,ko'), 'ko');
  assert.equal(pickLang(undefined, ''), 'ko');
});

test('isLang', () => {
  assert.ok(LANGS.every(isLang));
  assert.equal(isLang('kr'), false);
  assert.equal(isLang(undefined), false);
});

test('fill: vars, _one only when n === 1, unknown var left as is', () => {
  const d = { 'x.stops': '{n} stops away', 'x.stops_one': '{n} stop away', 'x.hi': 'hi {name} {who}' };
  assert.equal(fill(d, 'x.stops', { n: 1 }), '1 stop away');
  assert.equal(fill(d, 'x.stops', { n: 2 }), '2 stops away');
  assert.equal(fill(d, 'x.hi', { name: 'A' }), 'hi A {who}');
});

test('t: a key missing in a language falls back to Korean', () => {
  assert.equal(t('en', 'lang.close'), 'Close');
  assert.equal(dictFor('en')['meta.title'], en['meta.title']);
  const onlyKo = Object.keys(ko).find(k => !(k in ja));
  if (onlyKo) assert.equal(t('ja', onlyKo as keyof typeof ko), ko[onlyKo as keyof typeof ko]);
});

test('every translation keeps the Korean {vars} and adds no unknown keys', () => {
  for (const [name, d] of Object.entries({ en, zh, ja })) {
    for (const [k, v] of Object.entries(d)) {
      const base = k.replace(/_one$/, '') as keyof typeof ko;
      assert.ok(base in ko, `${name}: unknown key ${k}`);
      const want = (ko[base].match(/\{\w+\}/g) ?? []).sort().join();
      assert.equal((v!.match(/\{\w+\}/g) ?? []).sort().join(), want, `${name}: ${k} vars`);
    }
  }
});

test('clock: Korean time whatever the language', () => {
  const d = new Date('2026-11-24T00:05:00Z');
  assert.equal(clock('ko', d), '09:05');
  assert.equal(clock('en', d), '09:05');
});
