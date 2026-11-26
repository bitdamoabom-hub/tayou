import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixEn, lockersFromRows, namesFromStations, toiletsFromRows, transfersFromKric, type KricStation } from '../lib/kric.ts';
import { lineName, stationLabel, stationName } from '../lib/station-names.ts';
import { fastForCards } from '../lib/fast-info.ts';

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

test('transfersFromKric: two mirrored doors → first one toward the first station, second toward the last', () => {
  const r = (car: number, door: number, to: string) => ({ stLocCont: `인천1호선 ${car}번 칸 ${door}번 문`, clsLocCont: to });
  // 부평 (11-26): 5-1 and 4-4 on an 8-car train are one spot seen from both ways
  const rows = transfersFromKric([r(5, 1, '1호선(부개 방면)'), r(5, 1, '1호선(백운 방면)'), r(4, 4, '1호선(부개 방면)'), r(4, 4, '1호선(백운 방면)')],
    '부평', '인천1호선', 8, '검단호수공원', '송도달빛축제공원');
  assert.deepEqual(rows.map(x => `${x.end} ${x.car}-${x.door} ${x.toLine} ${x.toNext}`), [
    '검단호수공원 5-1 1호선 부개', '검단호수공원 5-1 1호선 백운', '송도달빛축제공원 4-4 1호선 부개', '송도달빛축제공원 4-4 1호선 백운']);
  // brackets and no direction
  assert.equal(transfersFromKric([r(2, 3, '수인분당[연수 방면]'), r(7, 2, '인천2호선')], 'x', '인천1호선', 8, 'a', 'b')
    .map(x => `${x.toLine}|${x.toNext}`).join(' '), '수인분당|연수 인천2호선|');
});

test('transfersFromKric: one door, doors that do not mirror, or 0번 칸 are dropped', () => {
  const r = (car: number, door: number) => ({ stLocCont: `${car}번 칸 ${door}번 문`, clsLocCont: '공항철도(검암 방면)' });
  assert.deepEqual(transfersFromKric([r(3, 3), r(3, 3)], '계양', '인천1호선', 8, 'a', 'b'), []);
  assert.deepEqual(transfersFromKric([r(6, 4), r(2, 2)], '검암', '인천2호선', 2, 'a', 'b'), []);
  assert.deepEqual(transfersFromKric([r(0, 0), r(0, 0)], '기흥', '에버라인', 2, 'a', 'b'), []);
});

test('transfersFromKric rows land in the right 방면 card on the station screen', () => {
  const r = (car: number, door: number, to: string) => ({ stLocCont: `${car}번 칸 ${door}번 문`, clsLocCont: to });
  const rows = transfersFromKric([r(5, 1, '1호선(부개 방면)'), r(4, 4, '1호선(부개 방면)')], '부평', '인천1호선', 8, '검단호수공원', '송도달빛축제공원')
    .map(({ stn: _, ...t }) => t);
  const { cards, rest } = fastForCards([{ heading: '송도달빛축제공원', dests: ['송도달빛축제공원'] }, { heading: '검단호수공원', dests: ['검단호수공원'] }], [], rows);
  assert.deepEqual(cards.map(c => c.transfers.map(t => `${t.car}-${t.door}`)), [['4-4'], ['5-1']]);
  assert.equal(rest.transfers.length, 0);
});

test('lockersFromRows: sizes of one place become one row, biggest first; trimmed', () => {
  const r = (szNm: string, dtlLoc: string, faclNum: number, utlFare: number) =>
    ({ szNm, grndDvNm: '지하', stinFlor: 1, dtlLoc, faclNum, utlFare, telNo: '1877-1265' });
  const l = lockersFromRows([r('소', '1,12번 출입구 표 내는 곳 주변', 36, 2200), r('대 ', '1,12번 출입구  표 내는 곳 주변', 8, 4400),
    r('중', '1,12번 출입구 표 내는 곳 주변', 8, 3300), r('대', '통로 상가 맞은편', 4, 4400)], '2호선');
  assert.equal(l.length, 2);
  assert.deepEqual(l[0].sizes.map(s => `${s.size}${s.count}/${s.fare}`), ['대8/4400', '중8/3300', '소36/2200']);
  assert.equal(l[0].loc, '1,12번 출입구 표 내는 곳 주변');
  assert.equal(l[0].under, true);
  assert.equal(l[0].tel, '1877-1265');
});

test('lockersFromRows: a "(B1)" prefix is dropped when the floor is known', () => {
  const l = lockersFromRows([{ szNm: '대', grndDvNm: '지하', stinFlor: 1, dtlLoc: '(B1) 서해선 연결통로 좌측벽면', faclNum: 19, utlFare: 7500, telNo: null }], '9호선');
  assert.equal(l[0].loc, '서해선 연결통로 좌측벽면');
});
