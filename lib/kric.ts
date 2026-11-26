// 레일포털 (data.kric.go.kr) station data → our files: station names in en/zh/ja and station toilets.
// Pure helpers for scripts/import-kric-stations.ts (which writes lib/station-names.json and lib/subway-toilets.json).
import { matchKey } from './subway-stations.ts';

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
};

/** Portal spellings that differ from the station signs. */
export const FIX_NAMES: StationNames = { 서울: ['Seoul Station', '首尔站', 'ソウル駅'] };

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
