'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { keyboardBox, snapHeight } from '@/lib/sheet-snap.ts';
import { useT } from '@/lib/i18n/client.tsx';

type Props = {
  label: string;
  onClose: () => void;
  /** Open at full height with no half step (forms). Can change while open. */
  full?: boolean;
  children: ReactNode;
};

const HALF = 0.6; // keep in sync with --sheet-half in globals.css
const TOP_GAP = 24; // keep in sync with --sheet-full
const CLOSE_MS = 220;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Bottom sheet: opens at ~60% (or full), drag the top / pull down from the top of the list to resize or close,
 * Android back and Esc close it.
 */
export default function Sheet({ label, onClose, full = false, children }: Props) {
  const t = useT();
  const el = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(full);
  const [closing, setClosing] = useState(false);
  const [kb, setKb] = useState<{ bottom: number; max: number } | null>(null);
  const done = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  const expandedRef = useRef(full);
  useEffect(() => { expandedRef.current = expanded; }, [expanded]);
  useEffect(() => { setExpanded(full); }, [full]);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setClosing(true);
    setTimeout(() => onCloseRef.current(), reduced() ? 0 : CLOSE_MS);
  }, []);

  // One history entry per open sheet, so the back button closes the sheet instead of leaving the page.
  useEffect(() => {
    const id = Math.random().toString(36).slice(2);
    if (history.state?.sheet) history.replaceState({ sheet: id }, ''); // a sheet that just closed left its entry
    else history.pushState({ sheet: id }, '');
    const onPop = () => { if (history.state?.sheet !== id) finish(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') history.back(); };
    addEventListener('popstate', onPop);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('popstate', onPop);
      removeEventListener('keydown', onKey);
      // closed by the app (saved, navigated): drop our entry, unless another sheet already took it over
      setTimeout(() => { if (history.state?.sheet === id) history.back(); }, 0);
    };
  }, [finish]);

  const close = () => (history.state?.sheet ? history.back() : finish());

  // Dragging: touch anywhere (the list only when scrolled to its top), mouse on the handle.
  useEffect(() => {
    const s = el.current!, b = body.current!;
    let mode: 'idle' | 'wait' | 'drag' | 'scroll' = 'idle';
    let handle = false, startY = 0, startH = 0, lastY = 0, lastT = 0, v = 0;

    const begin = (y: number, onHandle: boolean) => {
      mode = 'wait'; handle = onHandle; startY = lastY = y; lastT = performance.now(); v = 0;
      startH = s.offsetHeight;
    };
    const move = (y: number, e: Event) => {
      if (mode === 'idle' || mode === 'scroll') return;
      const dy = y - startY;
      if (mode === 'wait') {
        if (Math.abs(dy) < 6) return;
        const atTop = b.scrollTop <= 0;
        mode = handle || (atTop && dy > 0) || (atTop && dy < 0 && !expandedRef.current) ? 'drag' : 'scroll';
        if (mode === 'scroll') return;
        s.classList.add('dragging');
      }
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      v = (y - lastY) / Math.max(1, now - lastT);
      lastY = y; lastT = now;
      s.style.height = `${Math.max(0, Math.min(maxH(s), startH - dy))}px`;
    };
    const end = () => {
      const was = mode;
      mode = 'idle';
      if (was !== 'drag') return;
      s.classList.remove('dragging');
      const fullH = maxH(s);
      const target = snapHeight(s.offsetHeight, v, full ? [fullH] : [Math.round(fullH * HALF), fullH]);
      if (target === 0) return close(); // keeps the dragged height and slides out from there
      s.classList.toggle('full', target === fullH); // now, not on React's next render, so the height never dips toward half
      s.style.height = '';
      setExpanded(target === fullH);
    };

    const ts = (e: TouchEvent) => {
      if ((e.target as Element).closest('[data-sheet-nodrag]')) { mode = 'scroll'; return; } // a map inside: its own gestures
      begin(e.touches[0].clientY, !!(e.target as Element).closest('.sheet-handle'));
    };
    const tm = (e: TouchEvent) => move(e.touches[0].clientY, e);
    const pd = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !(e.target as Element).closest('.sheet-handle') || (e.target as Element).closest('button')) return;
      begin(e.clientY, true);
      const pm = (ev: PointerEvent) => move(ev.clientY, ev);
      const pu = () => { end(); removeEventListener('pointermove', pm); removeEventListener('pointerup', pu); };
      addEventListener('pointermove', pm);
      addEventListener('pointerup', pu);
    };
    s.addEventListener('touchstart', ts, { passive: true });
    s.addEventListener('touchmove', tm, { passive: false });
    s.addEventListener('touchend', end);
    s.addEventListener('touchcancel', end);
    s.addEventListener('pointerdown', pd);
    return () => {
      s.removeEventListener('touchstart', ts);
      s.removeEventListener('touchmove', tm);
      s.removeEventListener('touchend', end);
      s.removeEventListener('touchcancel', end);
      s.removeEventListener('pointerdown', pd);
    };
    // close() only reads history, so binding once per `full` is enough
  }, [full]);

  // On-screen keyboard: sit on top of it instead of behind it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setKb(keyboardBox(innerHeight, vv.height, vv.offsetTop));
    on(); // an autoFocus input may have opened the keyboard before this ran
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on); // iOS pans the page without resizing
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
  }, []);

  return (
    <>
      <div className={`sheet-backdrop${closing ? ' closing' : ''}`} onClick={close} />
      <section ref={el} className={`sheet${expanded ? ' full' : ''}${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label={label}
        style={kb ? { bottom: kb.bottom, height: kb.max, maxHeight: kb.max } : undefined}>
        <div className="sheet-handle">
          <div className="grip" />
          <button className="sheet-close" onClick={close} aria-label={t('common.close')}>×</button>
        </div>
        <div ref={body} className="sheet-body">{children}</div>
      </section>
    </>
  );
}

/** Navigate away from an action inside an open sheet (saved, deleted): call it instead of closing the sheet and then router.push.
 *  Closing first schedules the history.back() above, and that back cancels the push still in flight (11-28: 글 지우기 stayed on the
 *  post). Here the sheet's entry goes first; the popstate closes the sheet, then `go` runs. */
export function leaveSheet(go: () => void) {
  if (!history.state?.sheet) return go();
  addEventListener('popstate', () => setTimeout(go, 0), { once: true });
  history.back();
}

/** Full height = from the sheet's bottom edge to TOP_GAP below the top of the screen. Layout offsets, so the
 * slide-in transform doesn't count. */
const maxH = (s: HTMLElement) => s.offsetTop + s.offsetHeight - TOP_GAP;
