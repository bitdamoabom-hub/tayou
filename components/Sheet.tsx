'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { keyboardBox, overTop, snapHeight, springStep } from '@/lib/sheet-snap.ts';
import { tapHaptic } from '@/lib/haptics.ts';
import { setNav } from './PageTransition.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type Props = {
  label: string;
  onClose: () => void;
  /** Open at full height with no peek / half steps (forms). Can change while open. */
  full?: boolean;
  /** A short menu or question: as tall as its content, no steps. Not for lists that load after opening (they would jump). */
  fit?: boolean;
  children: ReactNode;
};

const PEEK = 0.25, HALF = 0.55; // of the screen height; keep in sync with .sheet / .sheet.peek in globals.css
const TOP_GAP = 24; // keep in sync with --sheet-full
const CLOSE_MS = 220;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const GRAB = '.sheet-handle, [data-sheet-grab]'; // a header kept on screen while the list under it scrolls drags the sheet like the handle

type Stop = 'peek' | 'half' | 'full';

// Sheets on screen, bottom first. Each has its own history entry, so closing the top one leaves the one under it open.
const open: string[] = [];
const entry = (): string | undefined => history.state?.sheet;
const isLeft = (id: string | undefined) => !!id && !open.includes(id); // the entry of a sheet that is gone
let dropping = false;
/** Step back over entries of sheets the app closed itself (saved, cancelled), one at a time. */
function dropLeft() {
  if (dropping || !isLeft(entry())) return;
  dropping = true;
  addEventListener('popstate', () => { dropping = false; setTimeout(dropLeft, 0); }, { once: true });
  history.back();
}

/**
 * Bottom sheet: opens at 55% (or full) and snaps to 25% / 55% / full, springing there from the drag's speed with a light haptic.
 * Drag the top / pull down from the top of the list to resize or close; Android back and Esc close it.
 */
export default function Sheet({ label, onClose, fit = false, full = fit, children }: Props) {
  const t = useT();
  const el = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState<Stop>(full ? 'full' : 'half');
  const [closing, setClosing] = useState(false);
  const [kb, setKb] = useState<{ bottom: number; max: number } | null>(null);
  const done = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  const expandedRef = useRef(full);
  useEffect(() => { expandedRef.current = stop === 'full'; }, [stop]);
  useEffect(() => { setStop(full ? 'full' : 'half'); }, [full]);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setClosing(true);
    setTimeout(() => onCloseRef.current(), reduced() ? 0 : CLOSE_MS);
  }, []);

  // One history entry per sheet, so the back button closes the sheet instead of leaving the page.
  useEffect(() => {
    const id = Math.random().toString(36).slice(2);
    if (isLeft(entry())) history.replaceState({ sheet: id }, ''); // a sheet that just closed left its entry
    else history.pushState({ sheet: id }, '');
    open.push(id);
    const gone = () => { const i = open.indexOf(id); if (i >= 0) open.splice(i, 1); };
    const onPop = () => { if (entry() !== id) { gone(); finish(); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && entry() === id) history.back(); };
    addEventListener('popstate', onPop);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('popstate', onPop);
      removeEventListener('keydown', onKey);
      gone();
      setTimeout(dropLeft, 0); // closed by the app: drop our entry, unless another sheet already took it over
    };
  }, [finish]);

  const close = () => (history.state?.sheet ? history.back() : finish());

  // Dragging: touch anywhere (the list only when scrolled to its top), mouse on the handle.
  useEffect(() => {
    const s = el.current!, b = body.current!;
    let mode: 'idle' | 'wait' | 'drag' | 'scroll' = 'idle';
    let handle = false, startY = 0, startH = 0, lastY = 0, lastT = 0, v = 0, raf = 0, springs = 0;
    let h = 0, top = 0; // the height the finger or the spring asks for; the tallest the sheet opens
    const show = () => { s.style.height = `${overTop(h, top, TOP_GAP)}px`; }; // past the top it gives a little, never off the screen

    const begin = (y: number, onHandle: boolean) => {
      mode = raf ? 'drag' : 'wait'; // caught mid-spring: carry on from where it is, and settle again when let go
      startH = raf ? h : s.offsetHeight;
      cancelAnimationFrame(raf); raf = 0;
      handle = onHandle; startY = lastY = y; lastT = performance.now(); v = 0;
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
        top = maxH(s);
        if (full) { const was = s.style.height; s.style.height = ''; top = Math.min(top, s.offsetHeight); s.style.height = was; } // may be only as tall as its content
      }
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      v = (y - lastY) / Math.max(1, now - lastT);
      lastY = y; lastT = now;
      h = Math.max(0, startH - dy);
      show();
    };
    const end = () => {
      const was = mode;
      mode = 'idle';
      if (was !== 'drag') return;
      const stops: [Stop, number][] = full ? [['full', top]]
        : [['peek', Math.min(top, Math.round(innerHeight * PEEK))], ['half', Math.min(top, Math.round(innerHeight * HALF))], ['full', top]];
      const target = snapHeight(Math.min(h, top), v, stops.map(([, at]) => at));
      if (target === 0) { s.classList.remove('dragging'); return close(); } // keeps the dragged height and slides out from there
      const next = stops.find(([, at]) => at === target)![0];
      const at: Stop = s.classList.contains('full') ? 'full' : s.classList.contains('peek') ? 'peek' : 'half';
      if (next !== at) tapHaptic();
      // Spring from the drag's speed (finger px/ms down = height shrinking), then hand the height back to CSS.
      let hv = -v * 1000, last = performance.now();
      const settle = () => {
        raf = 0;
        s.classList.remove('dragging');
        s.classList.toggle('full', next === 'full'); // now, not on React's next render, so the height never jumps
        s.classList.toggle('peek', next === 'peek');
        s.style.height = '';
        setStop(next);
      };
      if (reduced()) return settle();
      const frame = (now: number) => {
        const r = springStep(h, hv, target, (now - last) / 1000);
        h = r.x; hv = r.v; last = now;
        show();
        if (r.done) settle(); else raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      const id = ++springs;
      // no frames (app sent to the background mid-spring): don't leave the sheet stuck mid-way
      setTimeout(() => { if (raf && springs === id) { cancelAnimationFrame(raf); settle(); } }, 1500);
    };

    const ts = (e: TouchEvent) => {
      if ((e.target as Element).closest('[data-sheet-nodrag]')) { mode = 'scroll'; return; } // a map inside: its own gestures
      begin(e.touches[0].clientY, !!(e.target as Element).closest(GRAB));
    };
    const tm = (e: TouchEvent) => move(e.touches[0].clientY, e);
    const pd = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !(e.target as Element).closest(GRAB) || (e.target as Element).closest('button')) return;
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
      if (raf) cancelAnimationFrame(raf);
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
      <section ref={el} className={`sheet${stop === 'half' ? '' : ` ${stop}`}${fit ? ' fit' : ''}${closing ? ' closing' : ''}`} role="dialog" aria-modal="true" aria-label={label}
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
 *  post). Here the open sheets' entries go first; the popstate closes the sheet, then `go` runs. */
export function leaveSheet(go: () => void) {
  if (!history.state?.sheet) return go();
  addEventListener('popstate', () => setTimeout(() => { setNav('push'); go(); }, 0), { once: true }); // that back said pop
  history.go(-Math.max(1, open.length));
}

/** A row in an open sheet that opens another screen: the screen takes over the sheet's history entry and slides in over the open sheet,
 *  in one move (leaveSheet first lowers the sheet, steps back and only then goes). Back lands on the screen under the sheet. */
export const goFromSheet = (router: { push: (href: string) => void; replace: (href: string) => void }, href: string) =>
  (entry() ? router.replace(href) : router.push(href));

/** Full height = from the sheet's bottom edge to TOP_GAP below the top of the screen. Layout offsets, so the
 * slide-in transform doesn't count. */
const maxH = (s: HTMLElement) => s.offsetTop + s.offsetHeight - TOP_GAP;
