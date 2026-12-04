// 레일포털 (data.kric.go.kr) station data → our files: station names in en/zh/ja, station toilets, and transfer doors on lines the 국토부 file misses.
// Helpers for scripts/import-kric-stations.ts (lib/station-names.json, lib/subway-toilets.json) and scripts/import-kric-transfers.ts (fast_transfers).
import { DJ1_LINE } from './daejeon-subway.ts';
import { matchKey } from './subway-stations.ts';
import type { FastTransfer } from './fast-info.ts';

/** One 레일포털 convenientInfo call (JSON body rows; "03 no data" = []), retried twice. For scripts. */
export async function kricCall<T>(key: string, op: string, q: Record<string, string>): Promise<T[]> {
  const url = `https://openapi.kric.go.kr/openapi/convenientInfo/${op}?${new URLSearchParams({ serviceKey: key, format: 'json', ...q })}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      const j = await r.json();
      if (j?.header?.resultCode === '03') return []; // no data
      if (j?.header?.resultCode !== '00') throw new Error(`${op} ${JSON.stringify(q)} → ${j?.header?.resultCode} ${j?.header?.resultMsg}`);
      return j.body ?? [];
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise(res => setTimeout(res, 1000 * (attempt + 1)));
    }
  }
}

/** Operator + line codes that answer convenientInfo/stationInfo (probed 11-26), with our line name. */
export const KRIC_LINES: { op: string; ln: string; line: string }[] = [
  ...['1', '2', '3', '4', '5', '6', '7', '8'].map(n => ({ op: 'S1', ln: n, line: `${n}호선` })),
  { op: 'KR', ln: '1', line: '1호선' }, { op: 'KR', ln: '3', line: '3호선' }, { op: 'KR', ln: '4', line: '4호선' },
  { op: 'KR', ln: 'K1', line: '수인분당선' }, { op: 'KR', ln: 'K2', line: '경춘선' }, { op: 'KR', ln: 'K4', line: '경의중앙선' },
  { op: 'KR', ln: 'K5', line: '경강선' }, { op: 'KR', ln: 'WS', line: '서해선' }, { op: 'SW', ln: 'WS', line: '서해선' },
  { op: 'S9', ln: '9', line: '9호선' }, { op: 'AR', ln: 'A1', line: '공항철도' }, { op: 'DX', ln: 'D1', line: '신분당선' },
  { op: 'IC', ln: '7', line: '7호선' }, { op: 'IC', ln: 'I1', line: '인천1호선' }, { op: 'IC', ln: 'I2', line: '인천2호선' },
  { op: 'UI', ln: 'UI', line: '우이신설선' }, { op: 'UL', ln: 'U1', line: '의정부선' }, { op: 'EV', ln: 'E1', line: '에버라인선' },
  { op: 'GM', ln: 'G1', line: '김포골드라인' }, { op: 'SL', ln: 'L1', line: '신림선' },
  { op: 'DJ', ln: '1', line: DJ1_LINE },
];

export type KricStation = { railOprIsttCd: string; lnCd: string; stinCd: string; stinNm: string; stinNmEng: string | null; stinNmRom: string | null; stinNmJpn: string | null; stinNmSimpcina: string | null };
export type KricToilet = { grndDvNm: string | null; stinFlor: number | null; gateInotDvNm: string | null; exitNo: string | null; dtlLoc: string | null; mlFmlDvNm: string | null; diapExchNum: number | null };

/** [en, zh, ja] by matchKey of the Korean name. */
export type StationNames = Record<string, [string, string, string]>;

/** Stations the portal doesn't list yet (new or renamed): written by hand from the official signage. */
export const EXTRA_NAMES: StationNames = {
  지제: ['Jije', '芝制', 'チジェ'], 하남검단산: ['Hanam Geomdansan', '河南黔丹山', 'ハナムコムダンサン'],
  뚝섬유원지: ['Ttukseom Resort', '纛岛游园地', 'トゥクソムユウォンジ'], 다산: ['Dasan', '茶山', 'タサン'],
  동구릉: ['Donggureung', '东九陵', 'トングルン'], 장자호수공원: ['Jangja Lake Park', '长者湖水公园', 'チャンジャホスゴンウォン'],
  운정중앙: ['Unjeong Jungang', '云井中央', 'ウンジョンチュンアン'], 킨텍스: ['KINTEX', 'KINTEX', 'キンテックス'], 동탄: ['Dongtan', '东滩', 'トンタン'],
  // 11-29: stations in subway_stations the portal doesn't list
  별내별가람: ['Byeollae Byeolgaram', '别内星佳蓝', 'ピョルネピョルガラム'], 서구청: ['Seo-gu Office', '西区厅', 'ソグチョン'],
  오남: ['Onam', '梧南', 'オナム'], 운동장송담대: ['Stadium·Songdam College', '运动场·松潭大学', 'ウンドンジャン・ソンダムデ'],
  원곡: ['Wongok', '元谷', 'ウォンゴク'], 이수: ['Isu', '梨水', 'イス'], 진접: ['Jinjeop', '榛接', 'チンジョプ'], 화전: ['Hwajeon', '花田', 'ファジョン'],
};

/** Portal spellings that differ from the station signs, and its empty, Korean or broken values (11-29). */
export const FIX_NAMES: StationNames = {
  // 11-29 second pass: "Station"/站/駅 suffixes, traditional 驛/區廳, kanji-only or wrong Japanese, '-' for 'ー'
  간석: ['Ganseok', '间石', 'カンソク'], 강매: ['Gangmae', '江梅', 'カンメ'], 걸포북변: ['Geolpo Bukbyeon', '杰浦北边', 'コルポブクピョン'],
  검암: ['Geomam', '黔岩', 'コマム'], 계양: ['Gyeyang', '桂阳', 'ケヤン'], 구로: ['Guro', '九老', 'クロ'], 대공원: ['Seoul Grand Park', '首尔大公园', 'テゴンウォン'],
  대야미: ['Daeyami', '大夜味', 'テヤミ'], 동천: ['Dongcheon', '东川', 'トンチョン'], 상현: ['Sanghyeon', '上岘', 'サンヒョン'],
  서정리: ['Seojeong-ri', '西井里', 'ソジョンニ'], 서해구청: ['Seohae-gu Office', '西海区厅', 'ソヘグチョン'], 센트럴파크: ['Central Park', '中央公园', 'セントラルパーク'],
  수지구청: ['Suji-gu Office', '水枝区厅', 'スジグチョン'], 시흥능곡: ['Siheung Neunggok', '始兴陵谷', 'シフンヌンゴク'], 신방화: ['Sinbanghwa', '新傍花', 'シンバンファ'],
  아시아드경기장: ['Asiad Stadium (Gongchon Sageori)', '亚运会赛场(公村十字路口)', 'アシアードキョンギジャン'], 영종: ['Yeongjong', '永宗', 'ヨンジョン'],
  운서: ['Unseo', '云西', 'ウンソ'], 인천터미널: ['Incheon Bus Terminal', '仁川客运站', 'インチョンターミナル'], 청계산입구: ['Cheonggyesan', '清溪山入口', 'チョンゲサンイック'],
  청라국제도시: ["Cheongna Int'l City", '青罗国际城', 'チョンナ国際都市'], 테크노파크: ['Technopark', '科技公园', 'テクノパーク'], 파주: ['Paju', '坡州', 'パジュ'],
  서울: ['Seoul Station', '首尔站', 'ソウル駅'],
  아라: ['Ara', '阿拉', 'アラ'], 송도달빛축제공원: ['Songdo Moonlight Festival Park', '松岛月光庆典公园', 'ソンドダルビッチュクチェゴンウォン'],
  신길온천: ['Neunggil', '陵吉', 'ヌンギル'], '419민주묘지': ["April 19th National Cemetery (Duksung Women's Univ.)", '四一九民主墓地', '4・19民主墓地'],
  굴포천: ['Gulpocheon', '堀浦川', 'クルポチョン'], 까치울: ['Kkachiul', '喜鹊村', 'カチウル'], 부천시청: ['Bucheon City Hall', '富川市厅', 'プチョンシチョン'],
  부천종합운동장: ['Bucheon Stadium', '富川综合运动场', 'プチョンジョンハブンドンジャン'], 산곡: ['Sangok', '山谷', 'サンゴク'],
  삼산체육관: ['Samsan Gymnasium', '三山体育馆', 'サムサン・チェユックァン'], 상동: ['Sang-dong', '上洞', 'サンドン'],
  신중동: ['Sinjung-dong', '新中洞', 'シンジュンドン'], 운천: ['Uncheon', '云川', 'ウンチョン'], 춘의: ['Chunui', '春衣', 'チュニ'],
};

/** Some English names come all lower case ("soyosan"): capitalise each word then. */
export function fixEn(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  return t === t.toLowerCase() ? t.replace(/(^|[\s(.-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : t;
}

/** First non-empty value per language wins (lines are walked in KRIC_LINES order, so Seoul Metro's spelling comes first). */
export function namesFromStations(rows: KricStation[]): StationNames {
  const out: StationNames = {};
  for (const r of rows) {
    const key = matchKey(r.stinNm);
    const en = fixEn(r.stinNmEng || r.stinNmRom || ''), zh = (r.stinNmSimpcina ?? '').trim(), ja = (r.stinNmJpn ?? '').trim();
    const have = out[key] ?? ['', '', ''];
    out[key] = [have[0] || en, have[1] || zh, have[2] || ja];
  }
  for (const k of Object.keys(out)) if (!out[k].some(Boolean)) delete out[k];
  return { ...EXTRA_NAMES, ...out, ...FIX_NAMES };
}

export type Toilet = { line: string; under: boolean; floor: number | null; inside: boolean; exit: string | null; loc: string; men: boolean; women: boolean; diaper: boolean };

/** One row per place: the API sends 남자 and 여자 as separate rows. */
export function toiletsFromRows(rows: KricToilet[], line: string): Toilet[] {
  const out = new Map<string, Toilet>();
  for (const r of rows) {
    const t: Toilet = {
      line, under: r.grndDvNm === '지하', floor: r.stinFlor ?? null, inside: r.gateInotDvNm === '내',
      exit: r.exitNo?.trim() || null, loc: (r.dtlLoc ?? '').trim(), men: false, women: false, diaper: false,
    };
    const k = [t.under, t.floor, t.inside, t.exit, t.loc].join('|');
    const m = out.get(k) ?? out.set(k, t).get(k)!;
    if (r.mlFmlDvNm?.includes('남')) m.men = true;
    if (r.mlFmlDvNm?.includes('여')) m.women = true;
    if ((r.diapExchNum ?? 0) > 0) m.diaper = true;
  }
  return [...out.values()];
}

/** Lines the 국토부 빠른 환승 file leaves out (cars per train): their transfer doors come from stationTransferInfo instead. */
export const KRIC_TRANSFER_LINES = [
  { op: 'IC', ln: 'I1', line: '인천1호선', cars: 8 }, { op: 'IC', ln: 'I2', line: '인천2호선', cars: 2 }, { op: 'UL', ln: 'U1', line: '의정부경전철', cars: 2 },
];

export type KricTransfer = { stLocCont: string; clsLocCont: string };

/** One station's stationTransferInfo rows (API order) → our rows. The portal gives no riding direction, but it lists the door for
 *  trains toward the line's first station before the one toward its last (75 of 77 two-door stations on 국토부 lines, 11-26).
 *  So only two doors that mirror each other on the train (car a ↔ cars+1−a, one spot seen from both ways) are kept, the first
 *  for trains ending at `first`, the second for `last`; anything else (one door, odd car numbers) is dropped. */
export function transfersFromKric(rows: KricTransfer[], stn: string, line: string, cars: number, first: string, last: string): FastTransfer[] {
  const parsed = rows.flatMap(r => {
    const m = /(\d+)번 칸 (\d+)번 문/.exec(r.stLocCont);
    const to = /^(.+?)\s*[([](.+?)\s*방면[)\]]$/.exec(r.clsLocCont.trim());
    return m && +m[1] > 0 && +m[2] > 0 ? [{ car: +m[1], door: +m[2], toLine: (to?.[1] ?? r.clsLocCont).trim(), toNext: to?.[2].trim() ?? '' }] : [];
  });
  const doors = [...new Set(parsed.map(p => `${p.car}-${p.door}`))];
  if (doors.length !== 2 || parsed[0].car + parsed.find(p => `${p.car}-${p.door}` === doors[1])!.car !== cars + 1) return [];
  const seen = new Set<string>();
  return parsed.flatMap(p => {
    const row = { stn, line, end: `${p.car}-${p.door}` === doors[0] ? first : last, toLine: p.toLine, toNext: p.toNext, car: p.car, door: p.door };
    const k = Object.values(row).join('|');
    return seen.has(k) ? [] : (seen.add(k), [row]);
  });
}

export type KricLocker = { szNm: string | null; grndDvNm: string | null; stinFlor: number | null; dtlLoc: string | null; faclNum: number | null; utlFare: number | null; telNo: string | null };
export type LockerSize = { size: string; count: number | null; fare: number | null };
export type Locker = { line: string; under: boolean; floor: number | null; loc: string; sizes: LockerSize[]; tel: string | null };

const SIZE_ORDER = ['특대', '대', '중', '소'];

/** One row per place: the API sends each size (대·중·소) as its own row. Sizes biggest first. */
export function lockersFromRows(rows: KricLocker[], line: string): Locker[] {
  const out = new Map<string, Locker>();
  for (const r of rows) {
    const loc = (r.dtlLoc ?? '').trim().replace(/\s+/g, ' ').replace(r.stinFlor != null ? /^\((B\d+|\d+F)\)\s*/i : /^$/, ''); // "(B1) …": the floor is shown already
    const place: Locker = { line, under: r.grndDvNm?.trim() === '지하', floor: r.stinFlor ?? null, loc, sizes: [], tel: r.telNo?.trim() || null };
    const k = [place.under, place.floor, loc].join('|');
    const m = out.get(k) ?? out.set(k, place).get(k)!;
    const size = (r.szNm ?? '').trim();
    if (size && !m.sizes.some(s => s.size === size)) m.sizes.push({ size, count: r.faclNum ?? null, fare: r.utlFare || null });
  }
  const rank = (s: string) => (SIZE_ORDER.indexOf(s) + 5) % 5; // unknown sizes last
  for (const l of out.values()) l.sizes.sort((a, b) => rank(a.size) - rank(b.size));
  return [...out.values()].filter(l => l.loc || l.sizes.length);
}
