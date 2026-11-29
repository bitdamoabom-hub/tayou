import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, joinParts, koKey, namesFor, nameLang, pickSeoulNames, type SeoulRow } from '../lib/stop-names.ts';

const row = (ko: string, en: string, zh: string, ja: string, note = ''): SeoulRow => ({ gu: '종로구', id: '01-001', ko, en, zh, ja, note });

test('cleanName: tidies, drops broken or Korean values', () => {
  assert.equal(cleanName('Jongno 2(i)-ga Sageori'), 'Jongno 2-ga Sageori');
  assert.equal(cleanName('Jongno 4-ga.Jongmyo Shrine\n '), 'Jongno 4-ga.Jongmyo Shrine');
  assert.equal(cleanName('江南'), '江南');
  assert.equal(cleanName('中部市？'), null);
  assert.equal(cleanName('명동'), null);
  assert.equal(cleanName('  '), null);
});

test('koKey: spacing and separators do not matter', () => {
  assert.equal(koKey('광진구청.구의역3번출구'), koKey('광진구청 · 구의역3번출구'));
});

test('pickSeoulNames: majority value, 미번역 dropped, swapped zh/ja put right', () => {
  const m = pickSeoulNames([
    row('동대문역.흥인지문', 'Dongdaemun Station, Heunginjimun Gate', '东大门站·兴仁之门', 'トンデムン駅、フンインジムン'),
    row('동대문역.흥인지문', 'Dongdaemun Station(Heunginjimun)', '东大门站·兴仁之门', 'トンデムン駅、フンインジムン'),
    row('동대문역.흥인지문', 'Dongdaemun Station, Heunginjimun Gate', '东大门站·兴仁之门', 'トンデムン駅、フンインジムン'),
    row('서울역11번출구', 'Huam Samgeori', '厚岩三岔路口', 'フアム三叉路', '미번역'),
    row('공덕역6번출구', 'Gongdeok Station Exit 6', 'コンドク駅6番出口', '孔德站6号出口', '지하철역 주변 정류소'),
  ]);
  assert.equal(m.get(koKey('동대문역.흥인지문'))?.en, 'Dongdaemun Station, Heunginjimun Gate');
  assert.equal(m.has(koKey('서울역11번출구')), false);
  assert.deepEqual(m.get(koKey('공덕역6번출구')), { en: 'Gongdeok Station Exit 6', zh: '孔德站6号出口', ja: 'コンドク駅6番出口' });
});

test('namesFor: 엑셀 first, machine fills the gaps, src says which', () => {
  const xlsx = pickSeoulNames([row('세곡동주민센터', '', '细谷洞居民中心', 'セゴクドン住民センター')]);
  const machine = { 세곡동주민센터: { en: 'Segok-dong Community Service Center', zh: 'x', ja: 'y' }, 샛말: { en: 'Saenmal', zh: '新村', ja: 'セッマル' } };
  assert.deepEqual(namesFor('세곡동주민센터', xlsx, machine), {
    en: 'Segok-dong Community Service Center', zh: '细谷洞居民中心', ja: 'セゴクドン住民センター',
    src: { en: 'machine', zh: 'seoul-xlsx', ja: 'seoul-xlsx' },
  });
  assert.equal(namesFor('샛말', xlsx, machine)?.src?.en, 'machine');
  assert.equal(namesFor('없는정류장', xlsx, machine), null);
});

test('nameLang: only languages with translations', () => {
  assert.equal(nameLang('en'), 'en');
  assert.equal(nameLang('ko'), null);
  assert.equal(nameLang("en' or 1=1"), null);
  assert.equal(nameLang(null), null);
});

test('stop-names-client: Korean until the file is in, then the translation; Korean again on a Korean screen', async () => {
  const c = await import('../lib/stop-names-client.ts');
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ [koKey('명동역 5번출구')]: 'Myeong-dong Station Exit 5' }))) as typeof fetch;
  try {
    const s = { name: '명동역5번출구', toward: '없는정류장' };
    assert.equal(c.stopTitle(s), '명동역5번출구');
    c.showStopNames('en');
    await new Promise(r => setTimeout(r, 0));
    assert.equal(c.stopTitle(s), 'Myeong-dong Station Exit 5');
    assert.equal(c.stopKo(s), '명동역5번출구');
    assert.equal(c.stopToward(s), '없는정류장');
    // route-stop API spellings: qualifier translated or dropped; unknown names stay Korean (not the subway table's bracket-less Korean)
    assert.equal(c.stopLabel('명동역5번출구(중)'), 'Myeong-dong Station Exit 5');
    assert.equal(c.stopLabel('명동역5번출구(미정차)'), 'Myeong-dong Station Exit 5 (No Stop)');
    assert.equal(c.stopLabel('명동역5번출구(2번홈)'), 'Myeong-dong Station Exit 5 (Platform 2)');
    assert.equal(c.stopLabel('명동역5번출구(경유)'), 'Myeong-dong Station Exit 5 (No Stop)');
    assert.equal(c.stopLabel('명동역5번출구(가상)'), 'Myeong-dong Station Exit 5 (No Stop)');
    assert.equal(c.stopLabel('없는정류장(중)'), '없는정류장(중)');
    assert.equal(c.stopKo({ name: '없는정류장(중)' }), null);
    c.showStopNames(null);
    assert.equal(c.stopTitle(s), '명동역5번출구');
    assert.equal(c.stopKo(s), null);
  } finally { globalThis.fetch = real; }
});

test('joinParts: Korean "." between parts becomes 、 / ·, numbers and English stay', () => {
  assert.equal(joinParts('ja', 'キョンボックン(景福宮).韓国国立民俗博物館'), 'キョンボックン(景福宮)、韓国国立民俗博物館');
  assert.equal(joinParts('zh', '加阳站4号出口.加阳8小区公寓'), '加阳站4号出口·加阳8小区公寓');
  assert.equal(joinParts('zh', '国立4.19民主墓地'), '国立4.19民主墓地');
  assert.equal(joinParts('en', 'Soonchunhyang Univ. Hospital'), 'Soonchunhyang Univ. Hospital');
  assert.equal(joinParts('ja', 'ソウル大学Univ. Hospital'), 'ソウル大学Univ. Hospital');
});
