import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busesByExit, exitPlaces, exitsOf, mySide } from '../lib/subway-exit-info.ts';

test('two places people know, banks last, brackets and repeats gone', () => {
  assert.deepEqual(exitPlaces(['기업은행(이수역지점)', '방배초등학교', '남성시장', '남성시장(뒤)']), ['남성시장', '방배초등학교']);
});

test('exits with the line whose side they are on; mine first', () => {
  const exits = exitsOf([{ lineId: '1007', places: [['10', '삼일공원'], ['x', '?']] }, { lineId: '1004', places: [['2', '방배초등학교'], ['9-1', '시장']] }]);
  assert.deepEqual(exits.map(e => [e.no, e.lines]), [['2', ['1004']], ['9-1', ['1004']], ['10', ['1007']]]);
  const side = mySide({ exits, buses: [] }, '1004');
  assert.deepEqual([side.near.length, side.far.map(e => e.no)], [2, ['10']]);
  assert.equal(mySide({ exits, buses: [] }, '1009').far.length, 0); // not told apart: all of them
});

test('a bus goes to the exit nearest its stop; an old public list counts only where the bus still stops', () => {
  const at = (m: number) => ({ lat: 37.5 + m / 111_000, lng: 127 }), bus = (no: string) => ({ no, tone: 'blue' as const });
  const exits = [{ no: '1', ...at(0) }, { no: '2', ...at(200) }];
  const stops = [{ ...at(30), routes: [bus('350'), bus('11-1')] }, { ...at(230), routes: [bus('350')] }, { ...at(900), routes: [bus('99')] }];
  assert.deepEqual(busesByExit(exits, stops, []).map(b => [b.no, b.exits]), [['11-1', ['1']], ['350', ['1', '2']]]);
  assert.deepEqual(busesByExit(exits, stops, [{ exit: '2', bus: '11-1' }, { exit: '1', bus: '640' }]).map(b => [b.no, b.exits]), [['11-1', ['2']], ['350', ['1', '2']]]);
});
