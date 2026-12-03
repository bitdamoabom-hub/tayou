'use client';
// Screen changes slide like a native stack (docs/ux-motion-benchmark.md §4, CSS "page changes" in globals.css).
// Forward: React's <ViewTransition> snapshots the old and new screen on every route change; <html data-nav> says which way.
// Back: React renders popstate navigations synchronously and skips view transitions there, so the back event is held,
// replayed inside our own document.startViewTransition, and the whole page (root) slides instead.
import { ViewTransition, useEffect, useRef, type ReactNode } from 'react';
import { usePath } from '@/lib/i18n/client.tsx';

/** Set the direction before Next starts the navigation: a tap in the tab bar = no slide, any other tap = push, back = pop.
 *  shortcut: a router.push() with no tap before it reuses the last direction; tag those calls if one ever slides the wrong way. */
export const setNav = (dir: 'push' | 'pop' | 'tab') => { document.documentElement.dataset.nav = dir; };

const bare = (p: string) => p.replace(/^\/(?:ko|en|zh|ja)(?=\/|$)/, '') || '/';

export default function PageTransition({ children }: { children: ReactNode }) {
  const path = usePath(); // without /en etc., so switching language doesn't slide
  const shown = useRef(path);
  useEffect(() => { shown.current = path; }, [path]);

  useEffect(() => {
    let replaying = false;
    const onClick = (e: MouseEvent) => setNav((e.target as Element).closest?.('.tabbar') ? 'tab' : 'push');
    // Registered before Next's router listener (child effects run first), so it can hold the event back.
    const onPop = (e: PopStateEvent) => {
      if (replaying) return;
      setNav('pop');
      const to = bare(location.pathname);
      if (to === shown.current // a sheet closing (Sheet.tsx history entries), not a screen change
        || (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition // iOS swipe-back animates itself
        || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      e.stopImmediatePropagation();
      document.startViewTransition(async () => {
        replaying = true;
        try { dispatchEvent(new PopStateEvent('popstate', { state: e.state })); } finally { replaying = false; }
        // the new screen is committed a microtask or a fetch later: wait for it (at most 400 ms, then slide whatever is there)
        for (const end = performance.now() + 400; shown.current !== to && performance.now() < end;) await new Promise(requestAnimationFrame);
      });
    };
    addEventListener('click', onClick, true);
    addEventListener('popstate', onPop);
    return () => { removeEventListener('click', onClick, true); removeEventListener('popstate', onPop); };
  }, []);

  return <ViewTransition key={path} enter="page-in" exit="page-out" default="none">{children}</ViewTransition>;
}
