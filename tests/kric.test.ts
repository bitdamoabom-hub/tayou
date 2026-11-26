import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixEn, namesFromStations, toiletsFromRows, type KricStation } from '../lib/kric.ts';
import { lineName, stationLabel, stationName } from '../lib/station-names.ts';

const st = (stinNm: string, en: string | null, zh: string | null, ja: string | null): KricStation =>
  ({ railOprIsttCd: 'S1', lnCd: '2', stinCd: '1', stinNm, stinNmEng: en, stinNmRom: null, stinNmJpn: ja, stinNmSimpcina: zh });

test('fixEn: all-lowercase names get capitals, mixed case stays', () => {
  assert.equal(fixEn('soyosan'), 'Soyosan');
  assert.equal(fixEn('kwangwoon univ.'), 'Kwangwoon Univ.');
  assert.equal(fixEn('Euljiro 1(il)ga'), 'Euljiro 1(il)ga');
});

test('namesFromStations: keyed without the subtitle, first non-empty per language wins, hand-written stations included', () => {
  const n = namesFromStations([st('온수(성공회대입구)', 'Onsu', null, 'オンス'), st('온수', 'Onsu2', '温水', 'オンス2')]);
  assert.deepEqual(n['온수'], ['Onsu', '温水', 'オンス']);
  assert.equal(n['동탄'][0], 'Dongtan');
});

test('toiletsFromRows: 남자/여자 rows at one place become one place', () => {
  const row = { grndDvNm: '지하', stinFlor: 1, gateInotDvNm: '내', exitNo: '12', dtlLoc: '대합실', diapExchNum: null };
  const t = toiletsFromRows([{ ...row, mlFmlDvNm: '여자' }, { ...row, mlFmlDvNm: '남자', diapExchNum: 1 }, { ...row, exitNo: '3', mlFmlDvNm: '남자' }], '2호선');
  assert.equal(t.length, 2);
  assert.deepEqual(t[0], { line: '2호선', under: true, floor: 1, inside: true, exit: '12', loc: '대합실', men: true, women: true, diaper: true });
});

test('stationName / stationLabel: Korean keeps 역, others use the portal name, unknown stays Korean', () => {
  assert.equal(stationLabel('강남', 'ko'), '강남역');
  assert.equal(stationName('강남', 'en'), 'Gangnam');
  assert.equal(stationLabel('강남', 'ja'), 'カンナム');
  assert.equal(stationName('없는역이름', 'zh'), '없는역이름');
});

test('lineName: numbered lines by rule, portal and app spellings of named lines, unknown stays Korean', () => {
  assert.equal(lineName('2호선', 'ko'), '2호선');
  assert.equal(lineName('2호선', 'en'), 'Line 2');
  assert.equal(lineName('인천1호선', 'ja'), '仁川1号線');
  assert.equal(lineName('경의중앙', 'en'), lineName('경의중앙선', 'en'));
  assert.equal(lineName('김포골드라인', 'zh'), '金浦黄金线');
  assert.equal(lineName('에버라인선', 'en'), 'Everline');
  assert.equal(lineName('의정부경전철', 'en'), 'U Line');
  assert.equal(lineName('GTX-A', 'en'), 'GTX-A');
  assert.equal(lineName('9호선(연장)', 'en'), 'Line 9');
  assert.equal(lineName('공항철도1호선', 'ja'), '空港鉄道');
  assert.equal(lineName('수도권 광역급행철도', 'zh'), 'GTX-A');
});
