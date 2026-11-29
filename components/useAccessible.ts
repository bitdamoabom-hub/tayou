'use client';
import { useEffect, useState } from 'react';
import { ACCESSIBLE_EVENT, readAccessible, writeAccessible } from '@/lib/accessibility.ts';

/** Reactive toggle for barrier-free (elevator doors, low-floor highlight, least-walking routes) mode. */
export function useAccessible(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(readAccessible());
    const sync = () => setOn(readAccessible());
    addEventListener(ACCESSIBLE_EVENT, sync);
    addEventListener('storage', sync);
    return () => { removeEventListener(ACCESSIBLE_EVENT, sync); removeEventListener('storage', sync); };
  }, []);
  return [on, (next: boolean) => { setOn(next); writeAccessible(next); }];
}
