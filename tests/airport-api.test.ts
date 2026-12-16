import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackTransport,
  generateSchedule,
  nextDepartureFromList,
  parseIcnArexResponse,
  parseIcnBusInfoResponse,
  parseTimeList,
  refreshTransportAt,
} from '../lib/travel/airport-api.ts';

test('parseTimeList normalizes HHMM and HH:MM strings and drops invalid times', () => {
  assert.deepEqual(parseTimeList('0535, 06:00 2235 9999 0535'), ['05:35', '06:00', '22:35']);
  assert.deepEqual(parseTimeList(''), []);
});

test('nextDepartureFromList handles daytime and overnight N6701 wraparound', () => {
  assert.deepEqual(nextDepartureFromList(['06:00', '06:20', '06:40'], 6, 12, false), { nextTime: '06:20', waitMin: 8 });
  assert.deepEqual(nextDepartureFromList(['06:00', '06:20'], 23, 50, false), { nextTime: null, waitMin: null });
  // Overnight N6701 at 23:40 KST -> next T1 bus is 23:50 (10 min); at 00:40 KST -> next T1 bus is 01:55 (75 min)
  const t1Night = ['23:50', '01:55', '03:35', '04:40'];
  assert.deepEqual(nextDepartureFromList(t1Night, 23, 40, true), { nextTime: '23:50', waitMin: 10 });
  assert.deepEqual(nextDepartureFromList(t1Night, 0, 40, true), { nextTime: '01:55', waitMin: 75 });
});

test('parseIcnBusInfoResponse and parseIcnArexResponse parse live data.go.kr schemas safely', () => {
  const busMock = {
    response: {
      body: {
        items: [
          { busnumber: '6001(동대문)', t1ridelo: '1F : 5B', t2ridelo: 'B1F : 29', adultfare: '17000', t1endlast: '2255', t1wdayt: '0529, 0559, 0624', t1wt: '0600, 0620, 0640', t2wdayt: '0535, 0555', t2wt: '0540, 0600' },
          { busnumber: 'N6701(동대문(심야))', t1ridelo: null, t2ridelo: 'B1F : 18', adultfare: '18000', t2wdayt: '0040, 0140, 2350', t2wt: '0040, 0140, 2350' },
        ],
      },
    },
  };
  const m = parseIcnBusInfoResponse(busMock, 'T2', false);
  assert.equal(m.get('6001')?.platform, 'B1F : 29');
  assert.equal(m.get('6001')?.fareKrw, 17000);
  assert.deepEqual(m.get('6001')?.times, ['05:35', '05:55']);
  assert.equal(m.get('N6701')?.platform, 'B1F : 18');
  // Weekend must use t1wt (full weekend schedule)
  const w = parseIcnBusInfoResponse(busMock, 'T1', true);
  assert.deepEqual(w.get('6001')?.times, ['06:00', '06:20', '06:40']);

  // Live schema: stnCd 100=T1, 110=T2, drvSer<=2 Seoul-bound, stopDvsnCd 1|2, trnClsfNm Dirc|Comm
  const arexMock = {
    response: {
      body: {
        items: [
          { stnCd: '100', drvSer: '2', stopDvsnCd: '2', trnClsfNm: 'Dirc', planDptrDttm: '20261214091500' },
          { stnCd: '100', drvSer: '13', stopDvsnCd: '2', trnClsfNm: 'Dirc', planDptrDttm: '20261214092000' }, // T2-bound, ignored!
          { stnCd: '110', drvSer: '1', stopDvsnCd: '1', trnClsfNm: 'Dirc', planDptrDttm: '20261214090700' },
          { stnCd: '010', drvSer: '1', stopDvsnCd: '1', trnClsfNm: 'Dirc', planDptrDttm: '20261214090000' }, // Seoul Stn, ignored!
          { stnCd: '100', drvSer: '2', stopDvsnCd: '2', trnClsfNm: 'Comm', planDptrDttm: '20261214090800', accomDptrDttm: '20261214091000' },
        ],
      },
    },
  };
  const aT1 = parseIcnArexResponse(arexMock, 'T1');
  assert.deepEqual(aT1.expressTimes, ['09:15']);
  assert.deepEqual(aT1.allstopTimes, ['09:10']);
  const aT2 = parseIcnArexResponse(arexMock, 'T2');
  assert.deepEqual(aT2.expressTimes, ['09:07']);
  assert.deepEqual(aT2.allstopTimes, []);
});

test('generateSchedule guards non-positive headway and buildFallbackTransport / refreshTransportAt never serve stale times', () => {
  assert.deepEqual(generateSchedule('06:00', '07:00', 0), []);
  assert.deepEqual(generateSchedule('06:00', '07:00', -10), []);

  const day = buildFallbackTransport('T2', new Date('2026-12-14T02:00:00Z')); // 11:00 KST
  assert.equal(day.terminal, 'T2');
  assert.equal(day.slots.express.runningNow, true);
  assert.equal(day.slots.bus_6001.fareKrw, 17000);

  // At 17:30 KST, N6701 is 6 hours away -> must NOT report runningNow: true
  const lateAfternoon = buildFallbackTransport('T2', new Date('2026-12-14T08:30:00Z'));
  assert.equal(lateAfternoon.slots.bus_n6701.runningNow, false);

  // At 00:40 KST, Express ended; refreshing at 02:00 KST must advance past 01:55 to 03:35
  const night = buildFallbackTransport('T1', new Date('2026-12-14T15:40:00Z')); // 00:40 KST
  assert.equal(night.slots.express.runningNow, false);
  assert.equal(night.slots.bus_n6701.nextTime, '01:55');
  assert.equal(night.slots.bus_n6701.waitMin, 75);
  const later = refreshTransportAt(night, new Date('2026-12-14T17:00:00Z')); // 02:00 KST
  assert.equal(later.slots.bus_n6701.nextTime, '03:35');
  assert.equal(later.slots.bus_n6701.waitMin, 95);
});
