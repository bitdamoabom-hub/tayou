// 받은 알림: what the Worker sent, kept briefly for the 알림 tab feed. Pure: used by the Worker (building rows), the API and the screen.
// Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md

export type NotifMode = 'bus' | 'subway';
export type NotifKind = 'arrival' | 'once' | 'last' | 'first' | 'missed' | 'ride' | 'notice';
/** One push as stored (db/033-notifications.sql). */
export type NotifLog = { userId: number; mode: NotifMode; kind: NotifKind; routine: boolean; title: string; body: string; url: string; place: string | null };
/** One row as the feed gets it. */
export type NotifItem = Omit<NotifLog, 'userId'> & { id: number; sentAt: string; readAt: string | null };

/** A seen alert goes 30 minutes after it was seen; one never seen goes after 24 hours (user decision 2026-11-20). */
export const SEEN_KEEP_MIN = 30;
export const UNSEEN_KEEP_H = 24;

/** The feed's filter chips. 출퇴근 = routine alerts (규칙적인 알림), which the bus and subway chips leave out. */
export type NotifFilter = 'all' | 'subway' | 'bus' | 'routine';
export const FILTERS: { key: NotifFilter; label: string }[] = [
  { key: 'all', label: '전체' }, { key: 'subway', label: '지하철' }, { key: 'bus', label: '버스' }, { key: 'routine', label: '출퇴근' },
];

/** The card's color and icon. */
export type NotifCategory = 'subway' | 'bus' | 'routine' | 'ride' | 'notice';
export function categoryOf(n: Pick<NotifLog, 'mode' | 'kind' | 'routine'>): NotifCategory {
  if (n.routine) return 'routine';
  if (n.kind === 'ride' || n.kind === 'notice') return n.kind;
  return n.mode;
}

export function matchesFilter(n: Pick<NotifLog, 'mode' | 'kind' | 'routine'>, f: NotifFilter): boolean {
  if (f === 'all') return true;
  if (f === 'routine') return n.routine;
  return !n.routine && n.mode === f;
}

/** Still shown: seen less than 30 minutes ago, or not seen and sent less than 24 hours ago. */
export function isVisible(n: { sentAt: string; readAt: string | null }, now: number): boolean {
  if (n.readAt) return now - Date.parse(n.readAt) < SEEN_KEEP_MIN * 60_000;
  return now - Date.parse(n.sentAt) < UNSEEN_KEEP_H * 3_600_000;
}

/** "지금" under a minute, then "N분 전", "N시간 전". */
export function agoText(sentAt: string, now: number): string {
  const min = Math.floor((now - Date.parse(sentAt)) / 60_000);
  if (min < 1) return '지금';
  if (min < 60) return `${min}분 전`;
  return `${Math.floor(min / 60)}시간 전`;
}

/** "21:20" in KST. */
export const clockOf = (iso: string) =>
  new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(11, 16);

const KIND_WORD: Record<NotifKind, string> = {
  arrival: '도착 안내', once: '도착 안내', last: '막차 안내', first: '첫차 안내', missed: '다음 차 안내', ride: '하차 알림', notice: '운행 공지',
};

/** The card's title: "버스 146번 도착 안내", "지하철 4호선 막차 안내", "출퇴근 · 버스 6716번", "하차 알림 · 2호선", "4호선 운행 공지". */
export function titleOf(mode: NotifMode, kind: NotifKind, routine: boolean, label: string): string {
  const what = `${mode === 'bus' ? '버스' : '지하철'} ${label}`;
  if (routine) return `출퇴근 · ${what}`;
  if (kind === 'ride') return `하차 알림 · ${label}`;
  if (kind === 'notice') return `${label} 운행 공지`;
  return `${what} ${KIND_WORD[kind]}`;
}

/** The push's first line without its leading emoji: the card's text. */
export const bodyOf = (message: string) => message.split('\n')[0].replace(/^[^\p{L}\p{N}]+/u, '').trim();

/** A row to store for a push that went out. label: "146번" (bus) or "4호선" (subway). */
export function logOf(x: { userId: number; mode: NotifMode; kind: NotifKind; routine?: boolean; label: string; message: string; url: string; place?: string | null }): NotifLog {
  const routine = !!x.routine && x.kind !== 'ride' && x.kind !== 'notice';
  return { userId: x.userId, mode: x.mode, kind: x.kind, routine, title: titleOf(x.mode, x.kind, routine, x.label).slice(0, 80), body: bodyOf(x.message).slice(0, 300),
    url: x.url, place: x.place ?? null };
}

/** The bus alert kinds as one stored kind: 막차, 한 번만, 놓쳤어요(다음 차), else 도착. */
export const busKind = (r: { kind?: string; onceOn?: string | null; skipPlate?: string | null }): NotifKind =>
  r.kind === 'last' ? 'last' : r.onceOn ? 'once' : r.skipPlate ? 'missed' : 'arrival';
