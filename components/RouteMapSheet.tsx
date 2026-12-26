'use client';
// "전체 노선도": 서울교통공사's official map image (public/subway-map.jpg), shown as is with its source. 공공누리 제3유형 =
// source shown, no changes: don't draw on it or crop it. Re-download yearly from data.go.kr 15120713 (next ~2026-12).
// Pan with one finger or the mouse (a flick keeps going), pinch or wheel to zoom, double-tap to zoom in/out. The map takes its own gestures (touch-action: none), so page zoom never kicks in here.
import { useEffect, useRef } from 'react';
import Sheet from './Sheet.tsx';
import { clamp, coast, fitK, zoomAt, type Box, type View } from '@/lib/pan-zoom.ts';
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

    // Motion after the finger: one at a time, always from where the map is now; a touch or the wheel stops it.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, goal: number | null = null; // goal: the scale a zoom is on its way to
    const stop = () => { cancelAnimationFrame(raf); raf = 0; goal = null; };
    const run = (step: (ms: number) => boolean) => {
      stop();
      let last = 0;
      const frame = (now: number) => { const on = !last || step(Math.min(64, now - last)); last = now; if (on) raf = requestAnimationFrame(frame); else stop(); };
      raf = requestAnimationFrame(frame);
    };
    const glideTo = (k: number, px: number, py: number) => {
      const to = clamp({ ...v, k }, size(), MAX_K).k;
      if (still) return zoomTo(to, px, py);
      run(ms => { const left = (v.k / to) ** Math.exp(-ms / 70), on = Math.abs(left - 1) > 0.002; zoomTo(on ? to * left : to, px, py); return on; });
      goal = to;
    };
    const fling = (vx: number, vy: number) => run(ms => {
      const { far, keep } = coast(ms), was = v;
      set({ ...v, x: v.x + vx * far, y: v.y + vy * far });
      vx *= keep; vy *= keep;
      return Math.hypot(vx, vy) > 0.02 && (v.x !== was.x || v.y !== was.y); // slow enough, or at the edge
    });
    const toggle = (px: number, py: number) => { const f = fitK(size()); glideTo(v.k > f * 1.5 ? f : f * 3, px, py); };
    { const b = size(); set({ x: 0, y: 0, k: b.cw / W }); } // start fitting the width: tall boxes show the middle band readable
    api.current = { zoom: f => glideTo((goal ?? v.k) * f, el.clientWidth / 2, el.clientHeight / 2) };

    const pts = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; k: number } | null = null, mouse = false;
    let from: { x: number; y: number } | null = null; // where the finger went down, while it is still a tap
    let lastTap: { t: number; x: number; y: number } | null = null, trail: { t: number; x: number; y: number }[] = [];
    const onButton = (e: Event) => !!(e.target as Element).closest('button'); // ＋ － are not the map
    const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; };
    const down = (e: PointerEvent) => {
      if (onButton(e)) return;
      stop();
      mouse = e.pointerType === 'mouse';
      el.setPointerCapture(e.pointerId);
      const [x, y] = at(e);
      pts.set(e.pointerId, { x, y });
      trail = [];
      from = pts.size === 1 ? { x, y } : null;
      if (pts.size === 2) pinch = { d: two().d, k: v.k };
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const [x, y] = at(e);
      if (from && Math.hypot(x - from.x, y - from.y) > 10) from = null;
      if (pts.size === 1) { set({ ...v, x: v.x + x - p.x, y: v.y + y - p.y }); trail.push({ t: e.timeStamp, x, y }); }
      p.x = x; p.y = y;
      if (pts.size === 2 && pinch) { const t = two(); zoomTo((pinch.k * t.d) / pinch.d, t.mx, t.my); }
    };
    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size < 2) pinch = null;
      const recent = trail.filter(p => e.timeStamp - p.t < 100); // held still before letting go: nothing to carry on
      trail = [];
      if (pts.size || e.type === 'pointercancel') return;
      if (from) {
        if (mouse) return; // a mouse has dblclick
        const again = lastTap && e.timeStamp - lastTap.t < 300 && Math.hypot(from.x - lastTap.x, from.y - lastTap.y) < 40;
        lastTap = again ? null : { t: e.timeStamp, ...from };
        if (again) toggle(from.x, from.y);
        return;
      }
      const a = recent[0], b = recent[recent.length - 1];
      if (!still && a && b.t > a.t) fling((b.x - a.x) / (b.t - a.t), (b.y - a.y) / (b.t - a.t));
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); stop(); const [x, y] = at(e); zoomTo(v.k * Math.exp(-e.deltaY / 400), x, y); };
    const dbl = (e: MouseEvent) => { if (!mouse || onButton(e)) return; const [x, y] = at(e); toggle(x, y); }; // browsers send this after a finger's double tap too: up() did that one
    const resize = () => set(v);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('dblclick', dbl);
    addEventListener('resize', resize);
    return () => {
      stop();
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
