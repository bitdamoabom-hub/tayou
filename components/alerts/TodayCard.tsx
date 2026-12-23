// 오늘, drawn as a line with stops: what came or started above, the bus at 지금, what is still ahead below.
// Built by lib/alerts-summary.ts todayTimeline.
import type { TimelineItem } from '@/lib/alerts-summary.ts';
import { stopFace } from '@/lib/stop-face.ts';
import { useT } from '@/lib/i18n/client.tsx';

const FACE = { __html: stopFace(false) };

export default function TodayCard({ items, now }: { items: TimelineItem[]; now: string }) {
  const t = useT();
  const ahead = items.filter(i => i.state === 'later'), done = items.filter(i => i.state !== 'later');
  const stop = (i: TimelineItem, k: number) => (
    <li key={`${i.state}${k}`} className={i.state}>
      <span className="al-tm">{i.time}</span>
      <span className="al-rail"><i data-cat={i.cat} /></span>
      <span className="al-ev"><b>{i.title}</b><small>{i.sub}</small></span>
    </li>
  );
  return (
    <ol className="al-today">
      {done.map(stop)}
      <li className="al-now">
        <span className="al-tm">{now}</span>
        <span className="al-rail" dangerouslySetInnerHTML={FACE} />
        <span className="al-ev"><b>{t(ahead.length ? 'alerts.today.now' : items.length ? 'alerts.today.done' : 'alerts.today.empty')}</b></span>
      </li>
      {ahead.map(stop)}
    </ol>
  );
}
