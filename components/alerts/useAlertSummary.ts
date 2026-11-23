'use client';
// What's on: bus and subway alerts and the 출퇴근 legs (받은 알림's card, 내 정보's 내 알림 관리). null until loaded or logged out,
// false when loading failed.
import { useEffect, useState } from 'react';
import { loadAlerts, loadSubwayAlerts } from '@/lib/alerts-client.ts';
import { alertCounts, type Counts } from '@/lib/alerts-summary.ts';
import type { SetLeg } from '@/lib/routine-set.ts';

export type AlertSummary = { counts: Counts; legs: SetLeg[] };

async function loadSummary(): Promise<AlertSummary> {
  const [bus, subway, sets] = await Promise.all([loadAlerts(), loadSubwayAlerts(),
    fetch('/api/routines/sets').then(r => r.json()).catch(() => ({}))]);
  const legs: SetLeg[] = sets.max ? sets.legs ?? [] : []; // lapsed: the sets stay saved but their alerts are off
  return { counts: alertCounts(bus, subway, legs), legs };
}

export function useAlertSummary(loggedIn: boolean) {
  const [sum, setSum] = useState<AlertSummary | null | false>(null);
  useEffect(() => { if (loggedIn) loadSummary().then(setSum, () => setSum(false)); }, [loggedIn]);
  return sum;
}
