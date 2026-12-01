import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  attachExitCoords,
  buildEscalators,
  compareExitNo,
  normalizeLine,
  parseFloor,
  parsePlatformDoors,
  stationKeys,
  type RawEscalatorRow,
  type StationEscalators,
} from '../lib/escalators.ts';

const row = (over: Partial<RawEscalatorRow>): RawEscalatorRow => ({
  operator: '서울교통공사',
  line: '2호선',
  station: '홍대입구',
  manageNo: '1',
  dir: '상행',
  exit: '1번출구',
  startSide: '지하',
  startFloor: '1',
  startLoc: '1번 출구 측',
  endSide: '지상',
  endFloor: '1',
  endLoc: '1번 출구 측',
  status: '운행',
  note: '',
  ...over,
});

test('normalizeLine keeps metro lines, fixes typos, drops regional operators', () => {
  assert.equal(normalizeLine('공항철도', '공항철도선', '홍대입구역'), '공항철도');
  assert.equal(normalizeLine('코레일', '분당선', '선릉'), '수인분당');
  assert.equal(normalizeLine('신분당선', '2023.04.30', '청계산입구'), '신분당');
  assert.equal(normalizeLine('코레일', '코레일', '도곡'), '수인분당');
  assert.equal(normalizeLine('코레일', '2호선', '광운대역'), '1호선');
  assert.equal(normalizeLine('부산교통공사', '1호선', '서면'), null);
  assert.equal(normalizeLine('코레일', '동해선', '부전'), null);
  assert.equal(normalizeLine('인천국제공항공사', '자기부상', '용유'), null);
});

test('stationKeys strips suffixes and mirrors aliases', () => {
  assert.deepEqual(stationKeys('홍대입구역'), ['홍대입구']);
  assert.deepEqual(stationKeys('샛강(9)'), ['샛강']);
  assert.deepEqual(stationKeys('서울역'), ['서울']);
  assert.deepEqual(stationKeys('자양'), ['자양', '뚝섬유원지']);
  assert.deepEqual(stationKeys('총신대입구(이수)'), ['이수', '총신대입구']);
});

test('parseFloor normalizes underground, mezzanine, and ground floors', () => {
  assert.equal(parseFloor('지하', 'B4', ''), 'B4');
  assert.equal(parseFloor('지하', '2', ''), 'B2');
  assert.equal(parseFloor('지하', 'M', ''), 'BM');
  assert.equal(parseFloor('지상', '1', ''), '1F');
  assert.equal(parseFloor('지하', '', '(B3) 대합실'), 'B3');
});

test('parsePlatformDoors extracts toward and car-door pairs', () => {
  assert.deepEqual(parsePlatformDoors('신촌 방면7-3, 합정 방면4-2'), [
    { toward: '신촌', door: '7-3' },
    { toward: '합정', door: '4-2' },
  ]);
  assert.deepEqual(parsePlatformDoors('지하4층 인천공항 방면 6-3 출입문 앞'), [
    { toward: '인천공항', door: '6-3' },
  ]);
});

test('buildEscalators separates exits vs inside, merges directions, and skips inactive units', () => {
  const built = buildEscalators([
    row({ dir: '상행', exit: '1번출구' }),
    row({ dir: '하행', exit: '1번출구', startSide: '지상', endSide: '지하' }),
    row({ operator: '신분당선', line: '신분당선', station: '강남', dir: '상행', exit: '5' }),
    row({ operator: '신분당선', line: '신분당선', station: '강남', dir: '하행', exit: '5', status: '미운행' }),
    row({ dir: '상행', exit: '내부', startFloor: '2', endFloor: '1', endSide: '지하', startLoc: '신촌 방면7-3, 합정 방면4-2', endLoc: '신촌 방면7-3' }),
    row({ operator: '공항철도', line: '공항철도선', station: '홍대입구역', dir: '상행', exit: '', startFloor: '2', endFloor: '1', endSide: '지하', startLoc: '2호선 방면 환승통로', endLoc: '환승통로' }),
  ]);

  assert.deepEqual(built['홍대입구'].exits, [{ no: '1', dir: 'both', line: '2호선' }]);
  assert.equal(built['홍대입구'].inside.length, 2);
  assert.equal(built['홍대입구'].inside[0].kind, 'platform');
  assert.deepEqual(built['홍대입구'].inside[0].doors, [
    { toward: '신촌', door: '7-3' },
    { toward: '합정', door: '4-2' },
  ]);
  assert.equal(built['홍대입구'].inside[1].kind, 'transfer');
  assert.equal(built['홍대입구'].inside[1].toLine, '2호선');
  assert.deepEqual(built['강남'].exits, [{ no: '5', dir: 'up', line: '신분당' }]);
});

test('attachExitCoords assigns each OSM node to its nearest station only', () => {
  const data: Record<string, StationEscalators> = {
    홍대입구: { exits: [{ no: '2', dir: 'both', line: '2호선' }], inside: [] },
    신촌: { exits: [{ no: '2', dir: 'both', line: '2호선' }], inside: [] },
  };
  const coords = {
    홍대입구: { lat: 37.55719, lng: 126.9239 },
    신촌: { lat: 37.55513, lng: 126.93689 },
  };
  const { matched, total } = attachExitCoords(data, coords, [
    { lat: 37.55716, lng: 126.92389, ref: '2' },
  ]);
  assert.equal(total, 2);
  assert.equal(matched, 1);
  assert.equal(data['홍대입구'].exits[0].lat, 37.55716);
  assert.equal(data['신촌'].exits[0].lat, undefined);
});

test('compareExitNo sorts naturally including sub-exits', () => {
  assert.deepEqual(['10', '9-1', '2', '9', '1'].sort(compareExitNo), ['1', '2', '9', '9-1', '10']);
});

test('generated subway-escalators.json covers key tourist stations with coordinates', () => {
  const json = JSON.parse(fs.readFileSync('lib/subway-escalators.json', 'utf8')) as Record<string, StationEscalators>;
  assert.ok(Object.keys(json).length >= 550);
  const hd = json['홍대입구'];
  assert.ok(hd && hd.exits.length >= 7);
  assert.ok(hd.exits.every(e => e.lat != null && e.lng != null));
  const gn = json['강남'];
  assert.equal(gn.exits.find(e => e.no === '5')?.dir, 'up');
  assert.equal(gn.exits.find(e => e.no === '6')?.dir, 'both');
  assert.equal(json['광화문'].exits.length, 0);
  assert.ok(json['광화문'].inside.length >= 2);
});
