'use client';
// "전체 노선도": 서울교통공사's official map image (public/subway-map.jpg), shown as is with its source. 공공누리 제3유형 =
// source shown, no changes: don't draw on it or crop it. Re-download yearly from data.go.kr 15120713 (next ~2026-12).
// Pan with one finger or the mouse, pinch or wheel to zoom, double-tap to zoom in/out. The map takes its own gestures (touch-action: none), so page zoom never kicks in here.
import { useEffect, useRef } from 'react';
import Sheet from './Sheet.tsx';
import { clamp, fitK, zoomAt, type Box, type View } from '@/lib/pan-zoom.ts';
import { useT } from '@/lib/i18n/client.tsx';

const W = 2000, H = 2000; // public/subway-map.jpg
const MAX_K = 1.5; // 3000 px wide: the smallest labels are readable

export default function RouteMapSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const api = useRef<{ zoom: (f: number) => void } | null>(null);

  useEffect(() => {
    const el = box.current!, im = img.current!;
    const size = (): Box => ({ cw: el.clientWidth, ch: el.clientHeight, w: W, h: H });
    let v: View = { x: 0, y: 0, k: 1 };
    const set = (n: View) => { v = clamp(n, size(), MAX_K); im.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`; };
    const at = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
    const zoomTo = (k: number, px: number, py: number) => set(zoomAt(v, k, px, py));
    const toggle = (px: number, py: number) => { const f = fitK(size()); zoomTo(v.k > f * 1.5 ? f : f * 3, px, py); };
    { const b = size(); set({ x: 0, y: 0, k: b.cw / W }); } // start fitting the width: tall boxes show the middle band readable
    api.current = { zoom: f => zoomTo(v.k * f, el.clientWidth / 2, el.clientHeight / 2) };

    const pts = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; k: number } | null = null, lastTap = 0;
    const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      const [x, y] = at(e);
      pts.set(e.pointerId, { x, y });
      if (pts.size === 2) pinch = { d: two().d, k: v.k };
      if (pts.size === 1 && e.pointerType !== 'mouse') {
        if (e.timeStamp - lastTap < 300) { toggle(x, y); lastTap = 0; } else lastTap = e.timeStamp;
      }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const [x, y] = at(e);
      if (pts.size === 1) set({ ...v, x: v.x + x - p.x, y: v.y + y - p.y });
      p.x = x; p.y = y;
      if (pts.size === 2 && pinch) { const t = two(); zoomTo((pinch.k * t.d) / pinch.d, t.mx, t.my); }
    };
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const [x, y] = at(e); zoomTo(v.k * Math.exp(-e.deltaY / 400), x, y); };
    const dbl = (e: MouseEvent) => { const [x, y] = at(e); toggle(x, y); };
    const resize = () => set(v);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('dblclick', dbl);
    addEventListener('resize', resize);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('dblclick', dbl);
      removeEventListener('resize', resize);
    };
  }, []);

  return (
    <Sheet label={t('bus.rmap.label')} onClose={onClose} full>
      <div ref={box} className="rmap" data-sheet-nodrag>
        {/* eslint-disable-next-line @next/next/no-img-element -- one fixed image moved by transform; next/image adds nothing here */}
        <img ref={img} src="/subway-map.jpg" width={W} height={H} alt={t('bus.rmap.alt')} draggable={false} />
        <div className="rmap-zoom">
          <button aria-label={t('bus.rmap.in')} onClick={() => api.current?.zoom(1.5)}>＋</button>
          <button aria-label={t('bus.rmap.out')} onClick={() => api.current?.zoom(1 / 1.5)}>－</button>
        </div>
      </div>
      <p className="muted ls-note">{t('bus.rmap.note')}</p>
    </Sheet>
  );
}
