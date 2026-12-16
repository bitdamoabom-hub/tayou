// Subway station names in the screen's language (레일포털 names: scripts/import-kric-stations.ts → station-names.json).
// Names stay Korean everywhere they are ids (favorites, alerts, API calls); only what's shown goes through here.
import names from './station-names.json' with { type: 'json' };
import { matchKey } from './subway-stations.ts';
import { stationTitle } from './subway.ts';
import type { Lang } from './i18n/index.ts';

const NAMES: Record<string, string[]> = names;
const COL: Record<Exclude<Lang, 'ko'>, 0 | 1 | 2> = { en: 0, zh: 1, tw: 1, ja: 2 };

export const AREX_STATION_NAME = { T1: '인천공항1터미널', T2: '인천공항2터미널' } as const;

// Search by a foreign name ("Myeongdong", "明洞", "ソウル駅", "incheon airport"): words without punctuation, "station/站/駅" dropped.
const words = (s: string): string[] => {
  const w = s.normalize('NFKC').toLowerCase().replace(/['’.\-–—]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (w.length > 1 && /^(station|stn)$/.test(w[w.length - 1])) w.pop();
  if (w.length) w[w.length - 1] = w[w.length - 1].replace(/(.{2,}?)(站|駅|역)$/u, '$1');
  return w;
};
// Names tourists use that aren't in the table's spelling.
const ALIASES: Record<string, string> = { hongdae: '홍대입구', 弘大: '홍대입구', 弘大入口: '홍대입구' };
let INDEX: { key: string; w: string[][] }[] | null = null;

/** Station keys (matchKey form, Korean) whose en/zh/ja name matches q, best first: whole name, then words in order, any order, inside. */
export function stationKeysFor(q: string, limit = 20): string[] {
  const qw = words(q), qc = qw.join('');
  if (!qc) return [];
  INDEX ??= Object.entries(NAMES).map(([key, n]) => ({ key, w: n.filter(Boolean).map(words) }));
  const score = (w: string[]): number => {
    const c = w.join('');
    if (c === qc) return 0;
    if (qw.every(x => w.some(y => y.startsWith(x)))) return w[0].startsWith(qw[0]) ? 1 : 2;
    return qc.length >= 2 && c.includes(qc) ? 3 : 9;
  };
  const hits = INDEX.map(e => ({ key: e.key, s: Math.min(...e.w.map(score)) })).filter(h => h.s < 9)
    .sort((a, b) => a.s - b.s || a.key.length - b.key.length)
    .filter((h, _, all) => h.s <= all[0].s + 1); // "Seoul Station" is 서울역: not every name with "Seoul" in it
  const alias = ALIASES[qc];
  return [...new Set([...(alias ? [alias] : []), ...hits.map(h => h.key)])].slice(0, limit);
}

/** A bare station name ("강남", a train's destination): the translation, else the English one, else the Korean. */
export function stationName(name: string, lang: Lang): string {
  if (lang === 'ko') return name;
  const n = NAMES[matchKey(name)];
  return n?.[COL[lang]] || n?.[0] || name;
}

/** A station name where room is short (map pins, line strips): without the bracketed part other languages add ("Gongneung(Seoul National Univ. of …)"). */
export const stationShort = (name: string, lang: Lang): string => (lang === 'ko' ? name : stationName(name, lang).replace(/\s*\(.*\)$/, ''));

/** A 서울 도시데이터 area ("강남역", "광화문광장"): stations in the screen's language, other places stay Korean (no table for them). */
export function areaName(name: string, lang: Lang): string {
  const base = name.replace(/역$/, '');
  if (lang === 'ko' || base === name) return name;
  const n = stationName(base, lang);
  return n === base ? name : n;
}

/** A station as a title: Korean "강남역" (stationTitle), other languages the plain name ("Gangnam"). */
export const stationLabel = (name: string, lang: Lang): string => (lang === 'ko' ? stationTitle(name) : stationName(name, lang));

// Line names: "2호선" by rule, named lines by hand (portal names end in 선/경전철/라인; LINES uses the bare name).
const LINE_NAMES: Record<string, [string, string, string]> = {
  경의중앙: ['Gyeongui–Jungang', '京义中央线', '京義・中央線'],
  공항철도: ['AREX', '机场铁路', '空港鉄道'],
  경춘: ['Gyeongchun', '京春线', '京春線'],
  수인분당: ['Suin–Bundang', '水仁·盆唐线', '水仁・盆唐線'],
  신분당: ['Shinbundang', '新盆唐线', '新盆唐線'],
  경강: ['Gyeonggang', '京江线', '京江線'],
  우이신설: ['Ui–Sinseol', '牛耳新设线', '牛耳新設線'],
  서해: ['Seohae', '西海线', '西海線'],
  신림: ['Sillim', '新林线', '新林線'],
  에버라인: ['Everline', '爱宝线', 'エバーライン'],
  의정부: ['U Line', '议政府轻轨', '議政府軽電鉄'],
  김포골드: ['Gimpo Goldline', '金浦黄金线', '金浦ゴールドライン'],
  진접: ['Jinjeop', '榛接线', '榛接線'],
  // Seoul's station list (subway_stations.lines) names lines by their legal sections
  공항철도1호: ['AREX', '机场铁路', '空港鉄道'],
  '수도권 광역급행철도': ['GTX-A', 'GTX-A', 'GTX-A'],
  경부: ['Gyeongbu', '京釜线', '京釜線'],
  경원: ['Gyeongwon', '京元线', '京元線'],
  경인: ['Gyeongin', '京仁线', '京仁線'],
  과천: ['Gwacheon', '果川线', '果川線'],
  안산: ['Ansan', '安山线', '安山線'],
  일산: ['Ilsan', '一山线', '一山線'],
  장항: ['Janghang', '长项线', '長項線'],
  별내: ['Byeollae', '别内线', '別内線'],
  분당: ['Bundang', '盆唐线', '盆唐線'],
  수인: ['Suin', '水仁线', '水仁線'],
  중앙: ['Jungang', '中央线', '中央線'],
};
const LINE_NO: Record<Exclude<Lang, 'ko'>, (n: string, city: string) => string> = {
  en: (n, c) => `${c ? 'Incheon ' : ''}Line ${n}`,
  zh: (n, c) => `${c ? '仁川' : ''}${n}号线`,
  tw: (n, c) => `${c ? '仁川' : ''}${n}號線`,
  ja: (n, c) => `${c ? '仁川' : ''}${n}号線`,
};

/** A line name ("2호선", "공항철도", "경의중앙선") in the screen's language; unknown names stay as they are. */
export function lineName(name: string, lang: Lang): string {
  if (lang === 'ko') return name;
  name = name.replace(/\(.*\)$/, ''); // 9호선(연장), 7호선(인천), 신분당선(연장2)
  const no = name.match(/^(인천)?(\d)호선$/);
  if (no) return LINE_NO[lang](no[2], no[1] ?? '');
  const k = name.replace(/(경전철|선)$/, '');
  const n = LINE_NAMES[k] ?? LINE_NAMES[k.replace(/라인$/, '')];
  return n ? n[COL[lang]] : name;
}

/** A line's badge: the number for "N호선"; otherwise Korean keeps the name, other languages its first two letters ("AR"). */
export const lineMark = (name: string, lang: Lang): string =>
  /^(\d)호선/.exec(name)?.[1] ?? (lang === 'ko' ? name : lineName(name, lang).slice(0, 2));
