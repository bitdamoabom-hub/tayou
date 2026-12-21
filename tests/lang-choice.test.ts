import { test } from 'node:test';
import assert from 'node:assert/strict';
import { langCookie, phoneLang, readLangCookie, shouldHint } from '../lib/lang-choice.ts';

test('langCookie: a year for a language, cleared for auto', () => {
  assert.equal(langCookie('zh'), 'lang=zh; Max-Age=31536000; Path=/; SameSite=Lax');
  assert.equal(langCookie('auto'), 'lang=; Max-Age=0; Path=/; SameSite=Lax');
});

test('readLangCookie', () => {
  assert.equal(readLangCookie('a=1; lang=ja; b=2'), 'ja');
  assert.equal(readLangCookie('lang=fr'), null);
  assert.equal(readLangCookie(''), null);
});

test('shouldHint: only when the phone picked a foreign language and nobody chose', () => {
  assert.equal(shouldHint(null, 'en', false), true);
  assert.equal(shouldHint('en', 'en', false), false);
  assert.equal(shouldHint(null, 'ko', false), false);
  assert.equal(shouldHint(null, 'ja', true), false);
});

test('phoneLang: first supported language, else Korean', () => {
  assert.equal(phoneLang(['fr-FR', 'ja-JP', 'en']), 'ja');
  assert.equal(phoneLang(['zh-TW']), 'zh');
  assert.equal(phoneLang(['de']), 'ko');
});
