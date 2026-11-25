'use client';
// 알림 tab, one page (C): 오늘 (alert windows, received alerts, legs ahead), 출퇴근 루틴 (+ 루틴 만들기), 버스 알림, 지하철 알림 (on/off, ⋯ → 수정·삭제
// with 되돌리기), then 휴대폰 알림 and 휴가 모드. Plan: docs/superpowers/plans/2026-11-20-alerts-one-page.md · Design: docs/design/alerts-one-page.html (C)
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import SkyHeader from '@/components/SkyHeader.tsx';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import RoutineSets from '@/components/RoutineSets.tsx';
import RoutineBuilder from '@/components/RoutineBuilder.tsx';
import AlertRow from '@/components/alerts/AlertRow.tsx';
import TodayCard from '@/components/alerts/TodayCard.tsx';
import RoutineCard from '@/components/alerts/RoutineCard.tsx';
import PushRow from '@/components/alerts/PushRow.tsx';
import VacationCard from '@/components/alerts/VacationCard.tsx';
import LoginCard from '@/components/alerts/LoginCard.tsx';
import LoadError from '@/components/LoadError.tsx';
import { useMyAlerts } from '@/components/alerts/useMyAlerts.ts';
import { useNotifications } from '@/components/alerts/useNotifications.ts';
import { scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayWhenText, type AlertItem, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import Sheet from '@/components/Sheet.tsx';
import AlertForm from '@/components/AlertForm.tsx';
import SubwayAlertSheet from '@/components/SubwayAlertSheet.tsx';
import { buzz } from '@/lib/haptics.ts';
import { routineCard, todayTimeline } from '@/lib/alerts-summary.ts';
import { categoryOf } from '@/lib/notifications.ts';
import { LINES, stationTitle } from '@/lib/subway.ts';

function Section({ title, count, add, children }: { title: string; count?: number; add?: string; children: ReactNode }) {
  return (
    <section className="al-sec">
      <h2>{title}{count ? <span className="al-n">{count}</span> : null}{add && <Link className="al-add" href={add}>＋ 추가</Link>}</h2>
      {children}
    </section>
  );
}

export default function AlertsPage() {
  const m = useMyAlerts();
  const { me, sets } = m;
  const { items: got } = useNotifications(!!me);
  const [making, setMaking] = useState(false);
  const [editing, setEditing] = useState<{ bus: AlertItem } | { subway: SubwayAlertItem } | { set: number } | null>(null);
  const saved = () => { setEditing(null); buzz(); m.loadSets(); m.load(); };
  const legs = sets.max ? sets.legs : []; // lapsed: the sets stay saved but their alerts are off
  const bus = (m.alerts ?? []).filter(a => !a.routine), subway = (m.subAlerts ?? []).filter(a => !a.routine); // routine alerts show as their set
  const now = new Date();
  const card = routineCard(legs, now);
  const today = todayTimeline({ bus: m.alerts ?? [], subway: m.subAlerts ?? [], legs, now,
    got: (got ?? []).map(n => ({ sentAt: n.sentAt, title: n.title, body: n.body, cat: categoryOf(n) })) });

  return (
    <div className="page af al">
      <SkyHeader className={`al-hero${me === null ? ' al-hero-out' : ''}`}>
        <div className="af-eyebrow al-eyebrow">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
          알림
        </div>
        {me === null ? <h1 className="al-out-h">기다리지 말고,<br /><em>알림</em> 받고 나가요</h1> : <h1>기다리지 말고, 알림 받고 나가요</h1>}
      </SkyHeader>
      {m.failed ? <div className="al-sec"><LoadError what="내 알림을" onRetry={m.load} /></div>
        : me === undefined || (me && m.alerts === null) ? <div className="skeleton af-card-skel" /> : !me ? <LoginCard /> : (
        <>
          {m.msg && <p className="error">{m.msg}</p>}
          {m.msg && m.upgrade && <UpgradeLink />}
          <Section title="오늘"><TodayCard items={today} /></Section>
          <Section title="출퇴근 루틴">
            {card && <RoutineCard card={card} />}
            <RoutineSets legs={sets.legs} max={sets.max} onMake={() => setMaking(true)} onEdit={no => setEditing({ set: no })} onChange={() => { m.loadSets(); m.load(); }} onError={m.setMsg} />
          </Section>
          <Section title="버스 알림" count={bus.length} add="/map?find=1">
            {bus.length ? (
              <div className="al-card">
                {bus.map(a => (
                  <AlertRow key={a.id} mode="bus" title={a.route_name} status={statusOf(a, me.pausedUntil)} active={a.active}
                    lines={[`${a.station_name} · ${whenText(a)}`, scheduleText(a)]} switchLabel={`${a.route_name}번 알림 켜기`}
                    onToggle={a.once_on ? undefined : () => m.toggle(a)} onEdit={a.once_on ? undefined : () => setEditing({ bus: a })} onDelete={() => m.remove(a)} />
                ))}
              </div>
            ) : <div className="al-card al-none"><span>정류장에서 버스를 골라 알림을 만들어 보세요.</span><Link className="btn" href="/map">정류장 찾기</Link></div>}
          </Section>
          <Section title="지하철 알림" count={subway.length} add="/subway">
            {subway.length ? (
              <div className="al-card">
                {subway.map(a => {
                  const line = LINES[a.line_id];
                  return (
                    <AlertRow key={`s${a.id}`} mode="subway" title={stationTitle(a.name)} status={subwayStatusOf(a, me.pausedUntil)} active={a.active}
                      badge={line ? { text: line.name.replace('호선', ''), color: line.color } : undefined}
                      lines={[`${line?.name ?? ''} ${a.heading} 방면 · ${subwayWhenText(a)}`.trim(), subwayScheduleText(a)]}
                      switchLabel={`${a.name} 지하철 알림 켜기`} onToggle={() => m.toggleSubway(a)} onEdit={() => setEditing({ subway: a })} onDelete={() => m.removeSubway(a)} />
                  );
                })}
              </div>
            ) : <div className="al-card al-none"><span>역을 골라 도착·막차·첫차 알림을 만들어 보세요.</span><Link className="btn" href="/subway">역 고르기</Link></div>}
          </Section>
          <div className="al-card al-foots">
            <PushRow onMessage={m.setMsg} />
            <VacationCard until={me.pausedUntil} onChange={m.pause} />
          </div>
          <p className="af-foot">받은 알림은 확인하고 30분 뒤 사라져요</p>
        </>
      )}
      {making && <RoutineBuilder onClose={() => setMaking(false)} onSaved={() => { setMaking(false); m.loadSets(); m.load(); }} />}
      {editing && 'bus' in editing && (
        <Sheet label="알림 수정" full onClose={() => setEditing(null)}>
          <AlertForm edit={editing.bus} onCancel={() => setEditing(null)} onSaved={saved} />
        </Sheet>
      )}
      {editing && 'subway' in editing && <SubwayAlertSheet edit={editing.subway} onClose={() => setEditing(null)} onSaved={saved} />}
      {editing && 'set' in editing && <RoutineBuilder edit={sets.legs.filter(l => l.setNo === editing.set)} onClose={() => setEditing(null)} onSaved={saved} />}
      {m.undo && (
        <div className="snackbar" role="status">
          <span className="grow">{m.undo.label}</span>
          <button onClick={m.restore}>되돌리기</button>
        </div>
      )}
    </div>
  );
}
