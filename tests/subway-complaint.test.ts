import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complaintDesk, complaintText, PHRASES, smsHref, SPLIT } from '../lib/subway-complaint.ts';
import graphJson from '../lib/subway-graph.json' with { type: 'json' };

test('the desk of the stretch the train is on', () => {
  assert.equal(complaintDesk('1004', '남태령')?.who, '서울교통공사');
  assert.equal(complaintDesk('1004', '선바위')?.no, '1544-7769');
  assert.equal(complaintDesk('1001', '청량리(서울시립대입구)')?.who, '서울교통공사');
  assert.equal(complaintDesk('1001', '회기')?.who, '코레일');
  assert.equal(complaintDesk('1003', '지축')?.who, '서울교통공사');
  assert.equal(complaintDesk('1003', null), null); // split line, train not seen: no guess
  assert.equal(complaintDesk('1065', null)?.sms, false);
  assert.equal(complaintDesk('1092', '신설동'), null);
  const names = Object.values(graphJson.stations as Record<string, { line: string; name: string }>);
  for (const [line, s] of Object.entries(SPLIT)) for (const n of s.at) assert.ok(names.some(x => x.line === line && x.name.replace(/\(.*\)$/, '') === n), `${line} ${n}`);
});

test('the message and the link that opens the SMS app', () => {
  const text = complaintText({ line: '4호선', dest: '불암산(당고개)', trainNo: '4658', at: '총신대입구(이수)', car: 5 }, PHRASES[0].say);
  assert.equal(text, '4호선 불암산행 4658열차 5번 칸, 지금 총신대입구역 근처예요. 객실이 너무 더워요. 온도를 낮춰 주세요.');
  assert.equal(complaintText({ line: '2호선', trainNo: '2101' }, ''), '2호선 2101열차예요.');
  const href = smsHref('1577-1234', text);
  assert.ok(href.startsWith('sms:15771234?&body=4%ED'));
  assert.equal(decodeURIComponent(href.split('body=')[1]), text);
});
