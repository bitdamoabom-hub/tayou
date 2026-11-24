// 안드로이드 잠금화면 실시간 알림(live FCM 데이터 메시지)의 내용 계산. 순수 함수. 시각은 모두 epoch ms.
export type LiveWait = { mode: 'bus' | 'subway'; label: string; place: string; arriveAt: number; leaveAt: number | null;
  stopsAway: number | null; nowName: string | null;
  ref: { alertId?: number; subwayAlertId?: number; setNo?: number; routeId?: number; plate?: string | null; staOrder?: number } };
export type LivePayload =
  | { type: 'live'; kind: 'wait'; at: number; items: LiveWait[]; ring?: { message: string; again?: { id: number; plate: string | null } } }
  | { type: 'live'; kind: 'ride'; at: number; mode: 'bus' | 'subway'; label: string; dest: string; stopsAway: number | null; total: number | null }
  | { type: 'live'; kind: 'end'; at: number };

const sortKey = (i: LiveWait) => i.leaveAt ?? i.arriveAt;
const hhmm = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(11, 16); // KST

// 나갈 시각(없으면 도착) 이른 순. 같은 place는 한 줄로 붙인다(앞선 줄의 stopsAway·ref 유지).
export function waitLive(items: LiveWait[], at: number): LivePayload {
  const sorted = [...items].sort((a, b) => sortKey(a) - sortKey(b));
  const out: LiveWait[] = [];
  const merged = new Map<string, LiveWait[]>();
  for (const it of sorted) {
    const g = merged.get(it.place);
    if (g) g.push(it);
    else { merged.set(it.place, [it]); out.push({ ...it }); }
  }
  for (const line of out) {
    const g = merged.get(line.place)!;
    if (g.length > 1) line.label = g.map((i) => `${i.label} ${hhmm(i.arriveAt)}`).join(', ');
  }
  return { type: 'live', kind: 'wait', at, items: out };
}

export function rideLive(r: { mode: 'bus' | 'subway'; label: string; dest: string; boardSeq: number | null; destSeq: number | null; busSeq: number | null }, at: number): LivePayload {
  const total = r.boardSeq != null && r.destSeq != null ? Math.abs(r.destSeq - r.boardSeq) : null;
  const stopsAway = r.busSeq != null && r.destSeq != null ? Math.abs(r.destSeq - r.busSeq) : null;
  return { type: 'live', kind: 'ride', at, mode: r.mode, label: r.label, dest: r.dest, stopsAway, total };
}

// 같은 화면이면 같은 문자열: at 제외, 시각은 30초 단위로 내림(1~2초 흔들림으로 다시 보내지 않게).
export function liveSig(p: LivePayload): string {
  const q = (ms: number | null) => (ms == null ? null : Math.floor(ms / 30_000));
  if (p.kind === 'wait') {
    return JSON.stringify(['wait', p.items.map((i) => [i.mode, i.label, i.place, q(i.arriveAt), q(i.leaveAt), i.stopsAway, i.nowName]), p.ring ?? null]);
  }
  if (p.kind === 'ride') return JSON.stringify(['ride', p.mode, p.label, p.dest, p.stopsAway, p.total]);
  return 'end';
}
