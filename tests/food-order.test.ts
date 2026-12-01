import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FoodPick } from '../lib/food-picks.ts';
import { buildOrderCard, filterPicksByArea, formatKrw, parsePickMenu, pickArea, stepQty, type OrderOptId } from '../lib/food-order.ts';

const picks: FoodPick[] = JSON.parse(readFileSync(new URL('../lib/food-picks.json', import.meta.url), 'utf8'));

test('all 29 picks have 1:1 aligned menu arrays across ko, en, zh, ja', () => {
  assert.equal(picks.length, 29);
  for (const p of picks) {
    const lens = [p.t.ko.menu.length, p.t.en.menu.length, p.t.zh.menu.length, p.t.ja.menu.length];
    assert.equal(new Set(lens).size, 1, `${p.id} (${p.t.ko.name}) menu lengths differ: ${lens.join(',')}`);
    assert.ok(lens[0] > 0, `${p.id} should have at least 1 menu item`);
  }
});

test('parsePickMenu extracts clean Korean dish names, KRW prices, flags, and minQty', () => {
  const galchi = picks.find(p => p.id === 'p3')!; // 중앙갈치식당
  const jaItems = parsePickMenu(galchi, 'ja');
  assert.equal(jaItems[0].koName, '갈치조림');
  assert.equal(jaItems[0].label, '太刀魚煮込み（1人前）');
  assert.equal(jaItems[0].priceKrw, 14000);
  assert.equal(jaItems[0].priceRange, false);
  assert.equal(jaItems[0].signature, true);
  assert.equal(jaItems[0].spicy, true);
  assert.equal(jaItems[0].minQty, 2);
  assert.equal(jaItems[0].unit, '인분');

  const cheongguk = jaItems[5];
  assert.equal(cheongguk.koName, '청국장');
  assert.equal(cheongguk.priceKrw, 9000);
  assert.equal(cheongguk.minQty, 1);
  assert.equal(cheongguk.unit, '개');
});

test('parsePickMenu handles price ranges and market-price items cleanly', () => {
  const eunho = picks.find(p => p.id === 'p8')!; // 은호식당
  const enItems = parsePickMenu(eunho, 'en');
  assert.equal(enItems.length, 8);
  assert.equal(enItems[0].priceKrw, 22000);
  assert.equal(enItems[0].priceRange, true);
  assert.equal(enItems[1].koName, '꼬리토막');
  assert.equal(enItems[1].priceKrw, null);
  assert.equal(enItems[1].signature, true);
});

test('stepQty jumps cleanly across minQty', () => {
  assert.equal(stepQty(0, 1, 2), 2);
  assert.equal(stepQty(2, 1, 2), 3);
  assert.equal(stepQty(3, -1, 2), 2);
  assert.equal(stepQty(2, -1, 2), 0);
  assert.equal(stepQty(0, 1, 1), 1);
  assert.equal(stepQty(1, -1, 1), 0);
});

test('buildOrderCard builds Korean dishes, requests, and estimated total', () => {
  const galchi = picks.find(p => p.id === 'p3')!;
  const jaItems = parsePickMenu(galchi, 'ja');
  const order = buildOrderCard(
    galchi,
    'ja',
    jaItems,
    { 0: 2, 5: 1 },
    new Set<OrderOptId>(['lessSpicy', 'extraRice']),
  );
  assert.equal(order.koRestaurant, '중앙갈치식당');
  assert.equal(order.itemCount, 3);
  assert.equal(order.totalKrw, 37000);
  assert.equal(order.partialTotal, false);
  assert.deepEqual(order.lines.map(l => `${l.ko} ${l.qty}${l.unit}`), ['갈치조림 2인분', '청국장 1개']);
  assert.deepEqual(order.koRequests, ['덜 맵게 해주세요', '공기밥 추가해 주세요']);
  assert.equal(formatKrw(order.totalKrw), '37,000원');
});

test('pickArea and filterPicksByArea partition Namdaemun/Myeongdong and Gyeongdong Market', () => {
  const nam = filterPicksByArea(picks, 'namdaemun');
  const gy = filterPicksByArea(picks, 'gyeongdong');
  assert.equal(nam.length, 19);
  assert.equal(gy.length, 10);
  assert.equal(filterPicksByArea(picks, 'all').length, 29);
  assert.equal(pickArea(picks[0]), 'namdaemun');
  assert.equal(pickArea(picks[19]), 'gyeongdong');
});
