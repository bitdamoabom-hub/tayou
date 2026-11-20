'use client';
// "내 알림": the first 3 alerts (bus, then subway) as rows of one card, or a login card. Shown on the home picker and the bus screen.
// Design: docs/design/home-lower.html (A)
import Link from 'next/link';
import { scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayTitle, subwayWhenText, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import StatusPill from './StatusPill.tsx';
import { Bus, Moon, Sunrise, TrainFront } from 'lucide-react';

const SUB_ICON = { last: <Moon size={20} strokeWidth={1.75} />, first: <Sunrise size={20} strokeWidth={1.75} />, arrival: <TrainFront size={20} strokeWidth={1.75} /> };

/** home: an empty list offers both screens to make one (the bus screen says where its button is). */
export default function MyAlerts({ me, alerts, subway = [], home = false }: { me: Me | undefined; alerts: AlertItem[]; subway?: SubwayAlertItem[]; home?: boolean }) {
  const total = alerts.length + subway.length;
  return (
    <>
      <div className="section-title"><span>내 알림</span>{me && total > 0 && <Link href="/alerts/settings">전체 보기</Link>}</div>
      {me === null && (
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>로그인하면 버스가 가까워질 때 알림을 받고, 자주 가는 곳을 즐겨찾기할 수 있어요.</p>
          <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
        </div>
      )}
      {me && total === 0 && (
        <div className="card al-empty">
          <b>아직 알림이 없어요</b>
          {home ? (
            <>
              <p>버스가 오기 전이나 막차 전에 알려 드려요.</p>
              <div className="al-ctas"><Link className="btn" href="/buses"><Bus size={16} aria-hidden /> 버스 알림</Link><Link className="btn ghost" href="/subway"><Moon size={16} aria-hidden /> 막차 알림</Link></div>
            </>
          ) : <p>버스 카드의 <b>＋ 알림</b>으로 만들어 보세요.</p>}
        </div>
      )}
      {me && total > 0 && (
        <div className="card al-list">
          {alerts.slice(0, 3).map(a => (
            <div className="al-row" key={a.id}>
              <span className="pick-ico" aria-hidden>{a.kind === 'last' ? <Moon size={20} strokeWidth={1.75} /> : <Bus size={20} strokeWidth={1.75} />}</span>
              <div className="grow">
                <div className="al-t ellipsis">{a.route_name} <span>· {whenText(a)}</span></div>
                <div className="al-m ellipsis">{a.station_name} · {scheduleText(a)}</div>
              </div>
              <StatusPill status={statusOf(a, me.pausedUntil)} />
            </div>
          ))}
          {subway.slice(0, Math.max(0, 3 - alerts.length)).map(a => (
            <div className="al-row" key={`s${a.id}`}>
              <span className="pick-ico" aria-hidden>{SUB_ICON[a.kind]}</span>
              <div className="grow">
                <div className="al-t ellipsis">{subwayTitle(a)}</div>
                <div className="al-m ellipsis">{subwayWhenText(a)} · {subwayScheduleText(a)}</div>
              </div>
              <StatusPill status={subwayStatusOf(a, me.pausedUntil)} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
