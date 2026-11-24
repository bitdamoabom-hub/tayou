// Android widgets read this JSON from device storage (the native plugin writes it); "자동" widgets pick places from it with no JS.
import { isNativeApp } from './native.ts';
import type { WidgetSync } from './widget-slots.ts';

/** App only. Older app builds have no TayouWidget plugin: that rejects and is ignored. */
export async function syncWidget(sync: WidgetSync): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { registerPlugin } = await import('@capacitor/core');
    await registerPlugin<{ save(o: { json: string }): Promise<void> }>('TayouWidget').save({ json: JSON.stringify(sync) });
  } catch { /* plugin missing (older app) */ }
}
