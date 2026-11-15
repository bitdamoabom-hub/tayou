'use client';
// "내 알림": the first 3 alerts (bus, then subway), or a login card. Shown on the home picker and the bus screen.
import Link from 'next/link';
import { scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayTitle, subwayWhenText, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import StatusPill from './StatusPill.tsx';

export default function MyAlerts({ me, alerts, subway = [] }: { me: Me | undefined; alerts: AlertItem[]; subway?: SubwayAlertItem[] }) {
  const total = alerts.length + subway.length;
  return (
    <>
      <div className="section-title"><span>내 알림</span>{me && total > 0 && <Link href="/alerts">전체 보기</Link>}</div>
      {me === null && (
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>로그인하면 버스가 가까워질 때 알림을 받고, 자주 가는 곳을 즐겨찾기할 수 있어요.</p>
          <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
        </div>
      )}
      {me && total === 0 && <div className="card"><p className="muted" style={{ margin: 0 }}>아직 알림이 없어요. 버스 카드의 <b>＋ 알림</b>이나 지하철의 <b>🌙 막차</b>로 만들어 보세요.</p></div>}
      {me && alerts.slice(0, 3).map(a => (
        <div className="card" key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="grow">
            <div style={{ fontWeight: 800 }}>{a.route_name} <span className="muted" style={{ fontWeight: 500 }}>· {whenText(a)}</span></div>
            <div className="muted">{a.station_name} · {scheduleText(a)}</div>
          </div>
          <StatusPill status={statusOf(a, me.pausedUntil)} />
        </div>
      ))}
      {me && subway.slice(0, Math.max(0, 3 - alerts.length)).map(a => (
        <div className="card" key={`s${a.id}`} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="grow">
            <div style={{ fontWeight: 800 }}>{subwayTitle(a)}</div>
            <div className="muted">{subwayWhenText(a)} · {subwayScheduleText(a)}</div>
          </div>
          <StatusPill status={subwayStatusOf(a, me.pausedUntil)} />
        </div>
      ))}
    </>
  );
}
