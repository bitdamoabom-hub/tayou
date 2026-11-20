'use client';
// 알림 tab = 받은 알림: the sky header, the next 출퇴근 alert (or a summary of what's on) with 알림 설정, then the alerts that came.
// Settings moved to app/alerts/settings. Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md · Design: docs/design/alerts-feed.html (A + C, copy 2)
import { useEffect, useState } from 'react';
import PushButton from '@/components/PushButton.tsx';
import AlertsHero from '@/components/alerts/AlertsHero.tsx';
import RoutineCard from '@/components/alerts/RoutineCard.tsx';
import SummaryCard from '@/components/alerts/SummaryCard.tsx';
import NotificationFeed from '@/components/alerts/NotificationFeed.tsx';
import { loadAlerts, loadMe, loadSubwayAlerts, type Me } from '@/lib/alerts-client.ts';
import { alertCounts, countsText, routineCard, type Counts } from '@/lib/alerts-summary.ts';
import type { SetLeg } from '@/lib/routine-set.ts';

type Summary = { counts: Counts; legs: SetLeg[] };

async function loadSummary(): Promise<Summary> {
  const [bus, subway, sets] = await Promise.all([loadAlerts(), loadSubwayAlerts(),
    fetch('/api/routines/sets').then(r => r.json()).catch(() => ({}))]);
  const legs: SetLeg[] = sets.max ? sets.legs ?? [] : []; // lapsed: the sets stay saved but their alerts are off
  return { counts: alertCounts(bus, subway, legs), legs };
}

export default function AlertsPage() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [sum, setSum] = useState<Summary | null>(null);
  useEffect(() => { loadMe().then(u => { setMe(u); if (u) loadSummary().then(setSum); }); }, []);
  const card = sum ? routineCard(sum.legs, new Date()) : null;
  const counts = sum ? countsText(sum.counts) : null;

  return (
    <div className="page af">
      <AlertsHero />
      <div className="af-over">
        {me === undefined || (me && !sum) ? <div className="skeleton af-card-skel" />
          : !me ? (
            <section className="af-sum af-login">
              <p>버스·지하철이 다가오면 <b>휴대폰 알림</b>으로 알려 드려요. 먼저 로그인해 주세요.</p>
              <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
            </section>
          )
          : card ? <RoutineCard card={card} counts={counts} /> : <SummaryCard counts={counts} />}
      </div>
      {me && <PushButton quiet />}
      {me && <NotificationFeed />}
    </div>
  );
}
