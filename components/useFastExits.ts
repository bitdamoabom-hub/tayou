'use client';
import { startTransition, useEffect, useState } from 'react';
import type { FastExit, FastTransfer } from '@/lib/fast-info.ts';
import type { Locker, Toilet } from '@/lib/kric.ts';
import type { StationEscalators } from '@/lib/escalators.ts';

export type Fast = { exits: Omit<FastExit, 'stn'>[]; transfers: Omit<FastTransfer, 'stn'>[]; toilets: Toilet[]; lockers: Locker[]; escalators: StationEscalators };
const NO_ESC: StationEscalators = { exits: [], inside: [] };
const NO_FAST: Fast = { exits: [], transfers: [], toilets: [], lockers: [], escalators: NO_ESC };

/** 빠른 하차 and 빠른 환승 rows of a station, and what is inside it (none until imported). */
export function useFastExits(name: string | null): Fast {
  const [fast, setFast] = useState<Fast>(NO_FAST);
  useEffect(() => {
    setFast(NO_FAST);
    if (!name) return;
    let alive = true;
    fetch(`/api/subway/fast?name=${encodeURIComponent(name)}`).then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(j => { if (alive && j) startTransition(() => setFast({ exits: j.exits ?? [], transfers: j.transfers ?? [], toilets: j.toilets ?? [], lockers: j.lockers ?? [], escalators: j.escalators ?? NO_ESC })); });
    return () => { alive = false; };
  }, [name]);
  return fast;
}
