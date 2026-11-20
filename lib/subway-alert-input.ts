// Validates the subway alert body at the API boundary (/api/subway/alerts).
import { LINES } from './subway.ts';
import { isExpressStop } from './subway-express.ts';
import { TT_LINES } from './subway-tago.ts';
import expressJson from './subway-express.json' with { type: 'json' };

export type SubwayAlertInput = {
  name: string; lineId: string; updn: string; heading: string; kind: 'arrival' | 'last' | 'first'; days: number;
  threshold: number | null; leadMin: number | null; startTime: string | null; endTime: string | null; skipHolidays: boolean;
  expressOnly: boolean; // arrival alerts at an express stop only (lib/subway-express.ts)
};

/** "N정거장 전" range for subway (stations are further apart than bus stops). Keep in sync with db/010. */
export const SUBWAY_MIN_STOPS = 2, SUBWAY_MAX_STOPS = 8;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UPDN = ['상행', '하행', '내선', '외선'];
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const intIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

export function parseSubwayAlertInput(b: any): { ok: true; value: SubwayAlertInput } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!b || typeof b !== 'object' || !['arrival', 'last', 'first'].includes(b.kind)) return fail('잘못된 요청이에요.');
  if (!text(b.name, 30) || !text(b.heading, 30) || !Object.hasOwn(LINES, b.lineId) || !UPDN.includes(b.updn)) return fail('역이나 방향 정보가 올바르지 않아요.');
  const tt = TT_LINES[b.lineId]; // no real-time feed: alerts from the timetable, 인천 lines only
  if (tt && !tt.alerts) return fail('이 노선은 알림을 만들 수 없어요.');
  if (!intIn(b.days, 1, 127)) return fail('요일을 하나 이상 골라 주세요.');
  const common = { name: b.name, lineId: b.lineId, updn: b.updn, heading: b.heading, days: b.days, skipHolidays: b.skipHolidays !== false };
  if (b.kind === 'last') return { ok: true, value: { ...common, kind: 'last', threshold: null, leadMin: null, startTime: null, endTime: null, expressOnly: false } };
  if (b.kind === 'first') {
    const leadMin = b.leadMin ?? null;
    if (leadMin !== null && !intIn(leadMin, 1, 30)) return fail('걷는 시간은 1분에서 30분 사이로 정해 주세요.');
    return { ok: true, value: { ...common, kind: 'first', threshold: null, leadMin, startTime: null, endTime: null, expressOnly: false } };
  }
  const expressOnly = b.expressOnly === true;
  if (expressOnly && !isExpressStop(expressJson, b.lineId, b.name)) return fail('이 역은 급행이 서지 않아요.');

  const threshold = b.threshold ?? null, leadMin = b.leadMin ?? null;
  if (threshold === null && leadMin === null) return fail('몇 정거장 전에 알릴지 골라 주세요.');
  if (tt && threshold !== null) return fail('이 노선은 실시간 정보가 없어서 나갈 시간으로만 알려드려요.');
  if (threshold !== null && !intIn(threshold, SUBWAY_MIN_STOPS, SUBWAY_MAX_STOPS)) return fail(`${SUBWAY_MIN_STOPS}~${SUBWAY_MAX_STOPS}정거장 사이로 골라 주세요.`);
  if (leadMin !== null && !intIn(leadMin, 1, 30)) return fail('걷는 시간은 1분에서 30분 사이로 정해 주세요.');
  if (!TIME.test(b.startTime) || !TIME.test(b.endTime)) return fail('시간 형식이 올바르지 않아요.');
  if (b.startTime >= b.endTime) return fail('시작 시각이 끝 시각보다 빨라야 해요.');
  return { ok: true, value: { ...common, kind: 'arrival', threshold, leadMin, startTime: b.startTime, endTime: b.endTime, expressOnly } };
}
