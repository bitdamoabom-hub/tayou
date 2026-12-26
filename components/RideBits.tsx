'use client';
// Shared by the 탑승 화면 (RidePage, RideAfter) and its band (RideBand). CSS: .rd-ln, .rd-train, .rl-rail
import { useLang } from '@/lib/i18n/client.tsx';
import { lineBadge } from '@/lib/near-stops.ts';
import { lineName } from '@/lib/station-names.ts';
import { LINES } from '@/lib/subway.ts';

/** The line's circle: "4", or its name where it has no number. */
export function LineDot({ id }: { id: string }) {
  const lang = useLang(), b = lineBadge(LINES[id].name);
  return <b className={`rd-ln${/^\d$/.test(b) ? '' : ' wide'}`} aria-label={lineName(LINES[id].name, lang)}>{b}</b>;
}
/** My train, seen from the side. */
export function TrainSide() {
  return (
    <svg viewBox="0 0 34 10"><path d="M3.5 0H26Q34 0 34 6.5Q34 10 30.5 10H3.5Q0 10 0 6.5V3.5Q0 0 3.5 0Z" />
      <g><rect x="4" y="2.7" width="6" height="3.6" rx="1" /><rect x="11.5" y="2.7" width="6" height="3.6" rx="1" /><rect x="19" y="2.7" width="6" height="3.6" rx="1" /><path d="M27 2.7H28.5Q31.5 3.2 32 6.3H27Z" /></g></svg>
  );
}
