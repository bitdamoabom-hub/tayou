// 길 위 제보 (커뮤니티 1단계): kinds, lifetimes, input checks, and the lines the screens show. Pure.
// Spec: docs/superpowers/specs/2026-11-19-community-plan.md §2, §9. No pushes: reports are only read on screen.

export type Mode = 'bus' | 'subway';
type Tone = 'bad' | 'warn' | 'ok';
type Kind = { mode: Mode; label: string; short: string; emoji: string; ttl: number; tone: Tone; car?: true };

/** Report buttons. ttl in minutes: crowding an hour, delays 90 minutes, closures 3 hours (+30 per 저도요). */
export const KINDS: Record<string, Kind> = {
  full: { mode: 'bus', label: '만차라 지나갔어요', short: '만차', emoji: '🚫', ttl: 60, tone: 'bad' },
  crowded: { mode: 'bus', label: '붐벼요', short: '붐빔', emoji: '😣', ttl: 60, tone: 'warn' },
  seats: { mode: 'bus', label: '자리 있어요', short: '자리', emoji: '💺', ttl: 60, tone: 'ok' },
  late: { mode: 'bus', label: '배차가 늦어요', short: '늦음', emoji: '⏱', ttl: 90, tone: 'warn' },
  detour: { mode: 'bus', label: '우회·공사 중', short: '우회', emoji: '🚧', ttl: 180, tone: 'warn' },
  closed: { mode: 'bus', label: '정류장 이용 불가', short: '이용 불가', emoji: '⛔', ttl: 180, tone: 'bad' },
  packed: { mode: 'subway', label: '붐벼요', short: '붐빔', emoji: '😣', ttl: 60, tone: 'warn', car: true },
  roomy: { mode: 'subway', label: '여유 있어요', short: '여유', emoji: '🙂', ttl: 60, tone: 'ok', car: true },
  delay: { mode: 'subway', label: '지연돼요', short: '지연', emoji: '⏱', ttl: 90, tone: 'warn' },
  cold: { mode: 'subway', label: '너무 추워요', short: '추워요', emoji: '🥶', ttl: 60, tone: 'warn' },
  hot: { mode: 'subway', label: '너무 더워요', short: '더워요', emoji: '🥵', ttl: 60, tone: 'warn' },
  stopped: { mode: 'subway', label: '무정차·운행 중단', short: '무정차', emoji: '⛔', ttl: 180, tone: 'bad' },
};
export const kindsOf = (mode: Mode) => Object.entries(KINDS).filter(([, k]) => k.mode === mode);
export const ttlMin = (kind: string) => KINDS[kind]?.ttl ?? 60;
export const VOTE_MIN = 30;
export const HOURLY_LIMIT = 10;

/** bus_stop:<seoul|gg>:<station id> or subway_station:<station name>. */
export function parsePlace(key: unknown): { kind: 'bus_stop' | 'subway_station'; mode: Mode } | null {
  if (typeof key !== 'string') return null;
  if (/^bus_stop:(seoul|gg):\d{6,12}$/.test(key)) return { kind: 'bus_stop', mode: 'bus' };
  if (/^subway_station:[가-힣A-Za-z0-9·()]{1,30}$/.test(key)) return { kind: 'subway_station', mode: 'subway' };
  return null;
}

/** Phone numbers, links and account numbers are refused (spam and personal data). */
export function blockedText(s: string): boolean {
  const digits = s.replace(/[\s.-]/g, '');
  return /01[016789]\d{7,8}/.test(digits) || /\d{10,}/.test(digits)
    || /https?:|www\.|[a-z0-9-]+\.(com|net|kr|co|io|me|ly|gl)\b/i.test(s);
}

export type ReportInput = { place: string; placeName: string; targetId: string | null; targetName: string | null; kind: string; car: string | null; note: string | null };
const short = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** The POST /api/community/reports body. targetId = bus route id or `<lineId>:<updn>`; null = the whole stop. */
export function parseReportInput(b: any): { ok: true; value: ReportInput } | { ok: false; error: string } {
  const bad = { ok: false as const, error: '잘못된 요청이에요.' };
  const place = b && typeof b === 'object' ? parsePlace(b.place) : null;
  const kind = place && KINDS[b.kind];
  if (!place || !kind || kind.mode !== place.mode || !short(b.placeName, 40)) return bad;
  const target = b.targetId == null && b.targetName == null ? null
    : short(b.targetId, 24) && /^[\w:가-힣]+$/.test(b.targetId) && short(b.targetName, 20) ? { id: b.targetId as string, name: b.targetName as string } : undefined;
  if (target === undefined) return bad;
  if (b.car != null && (!kind.car || typeof b.car !== 'string' || !/^\d{1,2}-\d$/.test(b.car))) return bad;
  const note = typeof b.note === 'string' ? b.note.trim() : '';
  if (b.note != null && typeof b.note !== 'string') return bad;
  if (note.length > 60) return { ok: false, error: '메모는 60자까지 쓸 수 있어요.' };
  if (note && blockedText(note)) return { ok: false, error: '전화번호·링크·계좌번호는 쓸 수 없어요.' };
  return { ok: true, value: { place: b.place, placeName: b.placeName.trim(), targetId: target?.id ?? null, targetName: target?.name ?? null, kind: b.kind, car: b.car ?? null, note: note || null } };
}

/** A report as GET /api/community/place returns it (active ones only). */
export type ReportRow = { id: number; targetId: string | null; targetName: string | null; kind: string; car: string | null; note: string | null; createdAt: string; votes: number };
/** Reports of one kind about one target: one line. id = the newest (저도요 goes there); count = reports + 저도요. */
export type ReportGroup = { id: number; targetId: string | null; targetName: string | null; kind: string; car: string | null; note: string | null; count: number; at: string };

export function groupReports(rows: ReportRow[]): ReportGroup[] {
  const by = new Map<string, ReportGroup>();
  for (const r of [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))) {
    const k = `${r.targetId ?? ''}|${r.kind}`, g = by.get(k);
    if (g) { g.count += 1 + r.votes; g.car ??= r.car; g.note ??= r.note; }
    else by.set(k, { id: r.id, targetId: r.targetId, targetName: r.targetName, kind: r.kind, car: r.car, note: r.note, count: 1 + r.votes, at: r.createdAt });
  }
  return [...by.values()];
}

export function agoText(t: number, now: number): string {
  const m = Math.floor((now - t) / 60_000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : `${Math.floor(m / 60)}시간 전`;
}

export type TickerItem = { emoji: string; text: string; meta: string };
/** The live line under the stop's header: newest first, at most 6. */
export function tickerItems(groups: ReportGroup[], now: number): TickerItem[] {
  return groups.slice(0, 6).map(g => {
    const k = KINDS[g.kind];
    return {
      emoji: k?.emoji ?? '📣',
      text: [g.targetName, k?.label ?? '제보'].filter(Boolean).join(' ') + (g.car ? ` · ${g.car}칸` : ''),
      meta: [g.count > 1 ? `${g.count}명` : null, agoText(Date.parse(g.at), now)].filter(Boolean).join(' · '),
    };
  });
}

/** Chips on a bus card or a subway direction: "만차 3", "자리 1". */
export function chipsFor(groups: ReportGroup[], targetId: string): { text: string; tone: Tone }[] {
  return groups.filter(g => g.targetId === targetId && KINDS[g.kind])
    .map(g => ({ text: `${KINDS[g.kind].short} ${g.count}`, tone: KINDS[g.kind].tone }));
}
