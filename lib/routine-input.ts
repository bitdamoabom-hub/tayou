// Validates the routine body at the API boundary (/api/routines).
import type { Routine } from './routine.ts';

export type RoutineInput = Omit<Routine, 'id'>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseRoutineInput(b: any): { ok: true; value: RoutineInput } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!b || typeof b !== 'object') return fail('잘못된 요청이에요.');
  const label = typeof b.label === 'string' ? b.label.trim() : '';
  if (!label || label.length > 10) return fail('이름은 1~10자로 정해 주세요.');
  if (!Number.isInteger(b.days) || b.days < 1 || b.days > 127) return fail('요일을 하나 이상 골라 주세요.');
  if (!TIME.test(b.startTime) || !TIME.test(b.endTime)) return fail('시간 형식이 올바르지 않아요.');
  if (b.startTime >= b.endTime) return fail('시작 시각이 끝 시각보다 빨라야 해요.');
  const target = typeof b.target === 'string' ? b.target : '';
  if (b.kind === 'bus' ? !/^(gg|seoul):\d{6,12}$/.test(target) : b.kind === 'subway' ? !target.trim() || target.length > 30 : true) return fail('정류장이나 역 정보가 올바르지 않아요.');
  return { ok: true, value: { label, days: b.days, startTime: b.startTime, endTime: b.endTime, skipHolidays: b.skipHolidays !== false, kind: b.kind, target } };
}
