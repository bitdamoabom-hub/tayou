import { isNativeApp } from './native.ts';

/** A short tap of vibration where supported (Android). iPhone has no Vibration API, so it's a no-op there. */
export const buzz = (ms = 10) => { try { navigator.vibrate?.(ms); } catch { /* not allowed */ } };

type Haptics = { impact(o: { style: 'LIGHT' }): Promise<void> };
let plugin: Promise<Haptics> | null = null;

/** App only: Capacitor Haptics impact(Light) for taps and sheet snaps (docs/ux-motion-benchmark.md §4).
 *  App builds without the Haptics plugin reject → an 8 ms vibration instead. The web stays silent: a buzz on every tap feels cheap there. */
export function tapHaptic(): void {
  if (!isNativeApp()) return;
  plugin ??= import('@capacitor/core').then(({ registerPlugin }) => registerPlugin<Haptics>('Haptics'));
  plugin.then(h => h.impact({ style: 'LIGHT' })).catch(() => buzz(8));
}
