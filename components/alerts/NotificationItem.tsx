// One 받은 알림: icon, title, the push text, place · time, and "지금 / N분 전". Opens what the push opened.
import Link from 'next/link';
import { ChevronRight, MapPin } from 'lucide-react';
import { agoText, categoryOf, clockOf, type NotifItem } from '@/lib/notifications.ts';
import NotifIcon from './NotifIcon.tsx';

/** The stored url is absolute (https://tayou.co.kr/bus?...): open it inside the app. */
const inApp = (url: string) => { try { const u = new URL(url); return u.pathname + u.search; } catch { return '/'; } };

export default function NotificationItem({ n, now }: { n: NotifItem; now: number }) {
  const unread = !n.readAt, ago = agoText(n.sentAt, now);
  return (
    <Link href={inApp(n.url)} className={`af-item${unread ? ' unread' : ''}`}>
      <NotifIcon category={categoryOf(n)} unread={unread} />
      <span className="af-tx">
        <span className="af-t"><b>{n.title}</b><span className={`af-ago${ago === '지금' ? ' now' : ''}`}>{ago}</span></span>
        <span className="af-m">{n.body}</span>
        <span className="af-meta"><MapPin size={12} aria-hidden />{n.place ? `${n.place} · ` : ''}{clockOf(n.sentAt)}</span>
      </span>
      <ChevronRight className="af-go" size={16} aria-hidden />
    </Link>
  );
}
