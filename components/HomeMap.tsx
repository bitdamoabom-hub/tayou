'use client';
// 홈의 지도: my dot, a dotted line to the place picked, and the stops around as bus faces, the station as its line signs (lib/stop-face.ts), with their names.
// It moves and zooms like any map; the names are placed anew each time it comes to rest. As I move it comes along, unless the user has moved it.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { LocateFixed, Minus, Plus, Search } from 'lucide-react';
import { distM, type LatLng } from '@/lib/geo.ts';
import { openHomeMap, type HomeMapView, type HomePin } from '@/lib/home-map.ts';
import { placeNames, spread, type Box, type NameItem } from '@/lib/map-names.ts';
import { stationFace, stopFace } from '@/lib/stop-face.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

/** sides: the stop, and the one across the road if there is one, each with where its buses go ("과천 쪽", '' = not known); lines: a station's; must: one of the places
 *  listed first, always drawn with its name. */
export type HomeMark = { key: string; sides: { at: LatLng; way: string }[]; label: string; lines?: string[]; must: boolean };

const TAP = 44; // .hn-pin
const FACE = { on: { r: 23, up: 20 }, off: { r: 16, up: 13 }, pair: { r: 19, up: 16 }, small: { r: 13, up: 11 } }; // half its size, and how far up it stands on its place (globals.css .hn-pin)
const CONTROLS = { w: 52, h: 96 }; // the zoom buttons, top right; the way back, top left, is as wide (globals.css .hn-zoom, .hn-back)
const EDGE = 24; // my dot this near the edge of the map: time for the map to come along
const LOOK_M = 250; // the middle of the map this far from me: the stops there are others
/** The stops around a point of the map in place of these; answers what to say when it can't. */
export type OnLook = (at: LatLng, signal: AbortSignal) => Promise<Key | null>;
const node = (tag: string, cls: string, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };

/** me: what the marks are around; dot: where I am by now. from: me is this place, not where I am. */
export default function HomeMap({ me, dot = me, from, marks, sel, onPick, onLook }: { me: LatLng; dot?: LatLng; from?: string; marks: HomeMark[]; sel: string; onPick: (key: string) => void; onLook: OnLook }) {
  const t = useT();
  const lang = useLang();
  const el = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null); // names are measured here
  const [view, setView] = useState<HomeMapView | null>(null);
  const [failed, setFailed] = useState(false);
  const pick = useRef(onPick);
  pick.current = onPick;
  const here = useRef(dot);
  here.current = dot;
  const drawnSel = useRef(sel), drawnMarks = useRef(marks);
  const draw = useRef<() => void>(() => {}), fit = useRef<() => void>(() => {}), step = useRef<() => void>(() => {});
  const home = useRef({ me, x: 0, y: 0, zoom: 0 }); // where fit() left the map, and me on it
  const [moved, setMoved] = useState(false); // by the user, away from what the home shows by itself
  const [far, setFar] = useState(false); // moved to where other stops are: 여기 주변 보기
  const [look, setLook] = useState<'busy' | Key | null>(null); // asked for them; a key: why there are none, until the map moves on
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);
  const lookHere = async () => {
    const c = asking.current = new AbortController();
    setLook('busy');
    const no = await onLook(view!.center(), c.signal);
    if (!c.signal.aborted) setLook(no);
  };
  useEffect(() => {
    let v: HomeMapView | null = null, alive = true;
    openHomeMap(el.current!, lang, () => alive).then(x => { if (x) { x.onRest(() => draw.current()); setView(v = x); } }, () => { if (alive) setFailed(true); });
    return () => { alive = false; v?.detach(); };
  }, [lang]);
  // The drawing changes with these, not with the objects a refresh makes anew.
  const key = useMemo(() => JSON.stringify([me, sel, marks]), [me, sel, marks]);
  useEffect(() => {
    if (!view) return;
    const on = marks.find(m => m.key === sel)!;
    const away = () => { const f = home.current, p = view.px(f.me); return view.zoom() !== f.zoom || Math.hypot(p.x - f.x, p.y - f.y) > 2; };
    const inView = (at: LatLng, edge = 0) => { const p = view.px(at); return p.x > edge && p.y > edge && p.x < el.current!.clientWidth - edge && p.y < el.current!.clientHeight - edge; };
    fit.current = () => {
      const me = here.current;
      view.fit([me, ...[on, ...(on.must ? marks.filter(m => m.must) : [])].flatMap(m => m.sides.map(s => s.at))]);
      home.current = { me, ...view.px(me), zoom: view.zoom() };
      draw.current();
    };
    step.current = () => {
      if (!away() && !inView(here.current, EDGE)) fit.current(); else view.moveMe(here.current);
    };
    draw.current = () => {
      const me = here.current;
      const w = el.current!.clientWidth, h = el.current!.clientHeight, now = view.px(me), out = view.zoom() < home.current.zoom, back = away(), other = back && distM(view.center(), me) > LOOK_M;
      setMoved(back);
      setFar(other);
      setLook(l => (l === 'busy' ? l : null));
      const box = (p: { x: number; y: number; r: number }): Box => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
      const seen = (p: { x: number; y: number; r: number }) => p.x + p.r > 0 && p.x - p.r < w && p.y + p.r > 0 && p.y - p.r < h;
      const label = (text: string, cls: string) => {
        const s = node('span', cls);
        text.split(/(?<=\.)/).forEach((part, i) => s.append(...(i ? [document.createElement('wbr')] : []), part)); // "강남역1번출구.역삼세무서" breaks at its dot
        s.setAttribute('aria-hidden', 'true');
        probe.current!.append(s);
        return s;
      };

      // Every label with the face it hangs on: a place's name on the first of its faces in sight, the way each side goes on that side's.
      const labels: { item: NameItem; el: HTMLElement; mark: HomeMark; side: number }[] = [];
      const order = [on, ...marks.filter(m => m !== on)], faces = new Map(order.map(m => {
        const two = m.sides.length > 1, f = m === on ? (two ? FACE.pair : FACE.on) : two ? FACE.small : FACE.off, real = m.sides.map(s => view.px(s.at));
        const at = real.length > 1 ? spread(real[0], real[1], f.r * 2) : real;
        return [m.key, at.map((p, i) => ({ x: p.x, y: p.y - f.up, r: f.r, dx: p.x - real[i].x, dy: p.y - real[i].y }))] as const;
      }));
      const add = (mark: HomeMark, side: number, key: string, text: string, cls: string, must: boolean) => {
        const el = label(text, cls), f = faces.get(mark.key)!;
        labels.push({ mark, side, el, item: { key, ...f[side], w: el.offsetWidth, h: el.offsetHeight, must, twin: f[1 - side], hang: cls.endsWith('dir') ? 'own' : undefined } });
      };
      for (const m of order) {
        const f = faces.get(m.key)!, side = f.findIndex(seen);
        if (side < 0) continue;
        add(m, side, m.key, m.label, `hn-name${m === on ? ' on' : ''}`, m === on || (on.must && m.must && !out)); // zoomed out the faces crowd: only those with room
        if (m === on) m.sides.forEach((s, i) => { if (s.way && seen(f[i])) add(m, i, `${m.key}|${i}`, s.way, 'hn-name dir', true); });
      }
      const spots = placeNames(labels.map(l => l.item), w, h, [
        box({ ...now, r: 13 }), [0, h - 22, 70, h], [w - 56, h - 22, w, h], // my dot; the map's own logo (Kakao left, Naver right)
        [w - CONTROLS.w, 0, w, CONTROLS.h], ...(back ? [[0, 0, other ? w : CONTROLS.w, CONTROLS.w] as Box] : []), // with 여기 주변 보기 the whole top
      ]);
      probe.current!.replaceChildren();

      const pins: HomePin[] = [];
      for (const m of marks) {
        if (!spots.has(m.key)) continue;
        m.sides.forEach((s, i) => {
          const f = faces.get(m.key)![i], pair = m.sides.length > 1;
          const pin = node('button', `hn-pin${m === on ? ' on' : ''}${pair ? ' pair' : ''}${m === on && drawnSel.current !== sel ? ' hop' : ''}`, m.lines ? stationFace(m.lines) : stopFace(true)) as HTMLButtonElement;
          pin.type = 'button';
          pin.style.setProperty('--dx', `${f.dx}px`);
          pin.style.setProperty('--dy', `${f.dy}px`);
          pin.setAttribute('aria-label', s.way ? `${m.label}, ${s.way}` : m.label);
          pin.setAttribute('aria-pressed', String(m === on));
          let down = [0, 0];
          pin.onpointerdown = e => { down = [e.clientX, e.clientY]; };
          pin.onclick = e => { e.stopPropagation(); if (!e.detail || Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) pick.current(m.key); }; // farther: the map was dragged by this face (detail 0 = keyboard)
          for (const l of labels) if (l.mark === m && l.side === i) {
            const spot = spots.get(l.item.key)!;
            l.el.style.left = `${spot.left - f.x + TAP / 2}px`;
            l.el.style.top = `${spot.top - f.y + TAP / 2}px`;
            pin.append(l.el);
          }
          pins.push({ at: s.at, el: pin, z: m === on ? 5 : 3 });
        });
      }
      const dot = node('div', `hn-me${from ? ' spot' : ''}`);
      dot.setAttribute('role', 'img');
      dot.setAttribute('aria-label', from ?? t('home.near.here'));
      pins.push({ at: me, el: dot, z: 6 });
      const [a, b = a] = on.sides.map(s => s.at);
      view.draw({ me, to: { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }, pins }); // between the two sides: which one depends on where you go
      dot.parentElement!.style.pointerEvents = 'none'; // the face under my dot takes the tap
      drawnSel.current = sel;
    };
    // A map the user has moved stays as they left it, unless they pick a place that is not on it (the same marks, another one picked).
    const picked = drawnMarks.current === marks;
    drawnMarks.current = marks;
    if (home.current.zoom && away() && (!picked || on.sides.some(s => inView(s.at)))) draw.current(); else fit.current();
  }, [view, key]); // eslint-disable-line react-hooks/exhaustive-deps -- key holds what is drawn
  useEffect(() => step.current(), [dot]);

  if (failed) return <Link className="hn-nomap" href="/map">{t('home.near.noMap')}</Link>;
  return (
    <div className="hn-map" role="group" aria-label={t('home.near.map')}>
      <div ref={el} className="m" />
      <div className="hn-zoom">
        <button type="button" aria-label={t('bus.rmap.in')} onClick={() => view?.zoomBy(1)}><Plus size={20} aria-hidden /></button>
        <button type="button" aria-label={t('bus.rmap.out')} onClick={() => view?.zoomBy(-1)}><Minus size={20} aria-hidden /></button>
      </div>
      {moved && <button type="button" className="hn-back" aria-label={from ?? t('bus.map.locate')} onClick={() => fit.current()}><LocateFixed size={20} aria-hidden /></button>}
      {far && (look && look !== 'busy' ? <p className="look-here" role="status">{t(look)}</p>
        : <button type="button" className="look-here" disabled={look === 'busy'} onClick={lookHere}><Search size={16} aria-hidden />{t('home.look.here')}</button>)}
      <div ref={probe} className="hn-probe" aria-hidden />
    </div>
  );
}
