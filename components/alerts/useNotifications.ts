'use client';
// The 받은 알림 list: first page on open, more on demand, and "seen" once the list was shown (their 30 minutes start then).
// The cards keep their unseen look until the next visit. Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md
import { useCallback, useEffect, useState } from 'react';
import type { NotifItem } from '@/lib/notifications.ts';

export function useNotifications(enabled: boolean) {
  const [items, setItems] = useState<NotifItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async (before?: number) => {
    const r = await fetch(`/api/notifications${before ? `?before=${before}` : ''}`).catch(() => null);
    const d = r?.ok ? await r.json().catch(() => null) : null;
    if (!d) { setError(true); return; }
    setError(false);
    setItems(list => (before ? [...(list ?? []), ...d.items] : d.items));
    setMore(d.more);
    if (!before && d.items.some((n: NotifItem) => !n.readAt)) fetch('/api/notifications/read', { method: 'POST' }).catch(() => {});
  }, []);

  useEffect(() => { if (enabled) load(); }, [enabled, load]);
  const loadMore = () => { const last = items?.at(-1); if (last) load(last.id); };
  return { items, more, error, loadMore, reload: () => load() };
}
