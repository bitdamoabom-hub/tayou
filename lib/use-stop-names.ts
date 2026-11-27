// The React side of lib/stop-names-client.ts (kept apart so plain modules and tests can use the lookups).
import { useEffect, useSyncExternalStore } from 'react';
import { useLang } from './i18n/client.tsx';
import { nameLang } from './stop-names.ts';
import { showStopNames, stopNamesVersion, subscribeStopNames } from './stop-names-client.ts';

/** Call in a component that shows bus stop names: loads the screen language's file and re-renders once it's in (the number changes). */
export function useStopNames(): number {
  const l = nameLang(useLang());
  useEffect(() => showStopNames(l), [l]);
  return useSyncExternalStore(subscribeStopNames, stopNamesVersion, () => 0);
}
