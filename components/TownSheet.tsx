'use client';
// The 동네 tab's "동네 한 바퀴" sheet over the map: peek (its title and the first line) or up (just under the chips), never closed.
// Drag the head, or pull down from the top of the list; tap the head to switch. The map takes every other touch.
// Android back puts it down first. fixed = no map (내 장소, location off, no Kakao): always up, no dragging.
// Spec: docs/superpowers/specs/2026-11-25-town-map-sheet-design.md (drag handling follows components/Sheet.tsx).
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { townSheetStop } from '@/lib/sheet-snap.ts';
import { useT } from '@/lib/i18n/client.tsx';

export const PEEK = 140; // keep in sync with --tw-peek in globals.css

export default function TownSheet({ up, fixed, onUp, head, children }: {
  up: boolean; fixed: boolean; onUp: (up: boolean) => void; head: ReactNode; children: ReactNode;
}) {
  const t = useT();
  const el = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const onUpRef = useRef(onUp);
  useEffect(() => { onUpRef.current = onUp; });
  const upRef = useRef(up);
  useEffect(() => { upRef.current = up; }, [up]);

  useEffect(() => { // one history entry while up, so the back button puts the sheet down instead of leaving the page
    if (!up || fixed) return;
    history.pushState({ twSheet: 1 }, '');
    const onPop = () => { if (!history.state?.twSheet) onUpRef.current(false); }; // a sheet opened on top went back to us: stay up
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      if (history.state?.twSheet) history.back(); // put down by a drag or a tap: drop our entry
    };
  }, [up, fixed]);

  useEffect(() => {
    if (fixed) return;
    const s = el.current!, b = body.current!, stage = s.parentElement!;
    let mode: 'idle' | 'wait' | 'drag' | 'scroll' = 'idle';
    let onHead = false, startY = 0, startH = 0, lastY = 0, lastT = 0, v = 0;

    const begin = (y: number, head: boolean) => {
      mode = 'wait'; onHead = head; startY = lastY = y; lastT = performance.now(); v = 0; startH = s.offsetHeight; dragged.current = false;
    };
    const move = (y: number, e: Event) => {
      if (mode === 'idle' || mode === 'scroll') return;
      const dy = y - startY;
      if (mode === 'wait') {
        if (Math.abs(dy) < 6) return;
        // peeking: any drag moves the sheet (the list doesn't scroll there); up: only a pull down from the list's top
        mode = onHead || !upRef.current || (b.scrollTop <= 0 && dy > 0) ? 'drag' : 'scroll';
        if (mode === 'scroll') return;
        dragged.current = true;
        stage.classList.add('tw-dragging');
      }
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      v = (y - lastY) / Math.max(1, now - lastT);
      lastY = y; lastT = now;
      const h = Math.max(PEEK / 2, Math.min(stage.clientHeight, startH - dy));
      s.style.height = `${h}px`;
      stage.style.setProperty('--tw-sh', `${h}px`); // the 글쓰기 button and a pin's card ride on the sheet
    };
    const end = () => {
      const was = mode;
      mode = 'idle';
      if (was !== 'drag') return;
      const full = stage.clientHeight;
      const isUp = townSheetStop(s.offsetHeight, v, PEEK, full) === full;
      stage.classList.remove('tw-dragging');
      s.classList.toggle('up', isUp); stage.classList.toggle('up', isUp); // now, not on React's next render, so it never dips first
      s.style.height = ''; stage.style.removeProperty('--tw-sh');
      onUpRef.current(isUp);
    };

    const ts = (e: TouchEvent) => begin(e.touches[0].clientY, !!(e.target as Element).closest('.tw-sh-head'));
    const tm = (e: TouchEvent) => move(e.touches[0].clientY, e);
    const pd = (e: PointerEvent) => { // mouse: the head only
      if (e.pointerType !== 'mouse' || !(e.target as Element).closest('.tw-sh-head')) return;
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
  }, [fixed]);

  function tapHead(e: MouseEvent) {
    if (dragged.current) { dragged.current = false; return; } // the click that ends a mouse drag
    if (fixed || (e.target as Element).closest('a, button:not(.tw-grip)')) return;
    onUp(!up);
  }

  return (
    <section ref={el} className={`tw-sheet${up || fixed ? ' up' : ''}${fixed ? ' fixed' : ''}`} aria-label={t('town.sheetTitle')}>
      <div className="tw-sh-head" onClick={tapHead}>
        {!fixed && <button className="tw-grip" aria-label={t(up ? 'town.sheetDown' : 'town.sheetUp')} aria-expanded={up}><span /></button>}
        {head}
      </div>
      <div ref={body} className="tw-sh-body">{children}</div>
    </section>
  );
}
