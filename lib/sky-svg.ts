// The home header's Seoul skyline (Namsan + N Seoul Tower) as an SVG string, per scene and weather. Seeded, so the same
// scene always draws the same city. Only our own numbers go into the markup. Design: docs/design/home-a-daynight.html
import type { Scene, SkyWeather } from './sky-scene.ts';

export const SKY_W = 400, SKY_H = 268;

function rng(seed: number) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const PAL: Record<Scene, { far: string; mid: string; front: string; lit: number; tower: string }> = {
  dawn: { far: '#3a3a6e', mid: '#2a2a52', front: '#17173a', lit: .14, tower: '#d8d4ff' },
  day: { far: '#6f98bf', mid: '#56789a', front: '#3c5670', lit: 0, tower: '#f2f6fa' },
  dusk: { far: '#5a3460', mid: '#3a2448', front: '#1e1430', lit: .28, tower: '#ffe0d0' },
  night: { far: '#1a2150', mid: '#121838', front: '#090c1c', lit: .42, tower: '#cfd7ff' },
};

/** Halfway to grey: rain and snow wash the city out. */
function grey(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255], g = (c[0] + c[1] + c[2]) / 3;
  return '#' + c.map(v => Math.round(v + (g - v) * k).toString(16).padStart(2, '0')).join('');
}

const f1 = (n: number) => n.toFixed(1);

export function skySvg(scene: Scene, wx: SkyWeather): string {
  const W = SKY_W, H = SKY_H, r = rng(7), wet = wx !== 'clear', P = { ...PAL[scene] };
  if (wet) { P.far = grey(P.far, .55); P.mid = grey(P.mid, .55); P.front = grey(P.front, .55); }
  const lit = scene === 'night' || scene === 'dusk';
  let s = '';
  if (!wet && (scene === 'night' || scene === 'dawn')) for (let i = 0; i < 52; i++) {
    const k = scene === 'dawn' ? .35 : 1;
    s += `<circle cx="${f1(r() * W)}" cy="${f1(r() * H * .5)}" r="${(r() * 1.1 + .3).toFixed(2)}" fill="#fff" opacity="${(k * (.3 + r() * .6)).toFixed(2)}"${r() < .3 ? ` class="sky-tw" style="animation-delay:${f1(r() * 3)}s"` : ''}/>`;
  }
  if (!wet && scene === 'night') s += `<circle cx="${W * .44}" cy="${H * .13}" r="26" fill="#fff6d8" opacity=".08"/><circle cx="${W * .44}" cy="${H * .13}" r="11" fill="#fff4cf"/><circle cx="${W * .44 + 5}" cy="${H * .13 - 3}" r="10" fill="#141d48"/>`;
  if (!wet && scene === 'day') s += `<circle cx="${W * .45}" cy="${H * .1}" r="34" fill="#fff" opacity=".22"/><circle cx="${W * .45}" cy="${H * .1}" r="15" fill="#fffbe6"/>`;
  if (!wet && scene === 'dawn') s += `<circle cx="${W * .16}" cy="${H - 52}" r="40" fill="#ffd6a0" opacity=".25"/><circle cx="${W * .16}" cy="${H - 52}" r="14" fill="#ffe4b8" opacity=".9"/>`;
  if (!wet && scene === 'dusk') s += `<circle cx="${W * .25}" cy="${H - 60}" r="46" fill="#ffb070" opacity=".25"/><circle cx="${W * .25}" cy="${H - 60}" r="16" fill="#ffc890"/>`;
  // clouds: on clear skies only right of the greeting, so white text never sits on a white cloud
  const cFill = scene === 'day' ? '#ffffff' : scene === 'night' ? '#8a93c0' : '#f3c6c0';
  const n = wet ? 7 : scene === 'day' ? 3 : scene === 'night' ? 1 : 2;
  s += '<g class="sky-drift">';
  for (let i = 0; i < n; i++) {
    const cx = wet ? r() * W : W * (.55 + r() * .5), cy = wet ? 30 + r() * H * .35 : H * (.42 + r() * .14), k = wet ? .8 + r() * .9 : .6 + r() * .5;
    const op = wet ? (scene === 'day' ? .55 : .2) : scene === 'day' ? .85 : scene === 'night' ? .12 : .35;
    s += `<g opacity="${op}" fill="${wet ? grey(cFill, .7) : cFill}"><ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(34 * k)}" ry="${f1(10 * k)}"/><ellipse cx="${f1(cx - 12 * k)}" cy="${f1(cy - 7 * k)}" rx="${f1(16 * k)}" ry="${f1(11 * k)}"/><ellipse cx="${f1(cx + 10 * k)}" cy="${f1(cy - 9 * k)}" rx="${f1(19 * k)}" ry="${f1(13 * k)}"/></g>`;
  }
  s += '</g>';
  // Namsan and the tower
  const px = W * .62, py = H - 96, tw = wet ? grey(P.tower, .5) : P.tower;
  s += `<path d="M${W * .32} ${H} C ${W * .44} ${H - 50}, ${px - 40} ${py}, ${px} ${py} S ${W + 30} ${H - 50}, ${W + 40} ${H} Z" fill="${P.far}"/>`;
  s += `<path d="M-20 ${H} C 20 ${H - 70}, 80 ${H - 82}, 130 ${H - 64} S 210 ${H - 40}, 260 ${H} Z" fill="${P.far}" opacity=".85"/>`;
  s += `<rect x="${px - 3}" y="${py - 52}" width="6" height="54" fill="${P.far}"/><rect x="${px - 1.6}" y="${py - 52}" width="3.2" height="54" fill="${tw}" opacity=".6"/>`;
  s += `<rect x="${px - 10}" y="${py - 66}" width="20" height="10" rx="4" fill="${tw}" opacity=".9"/><rect x="${px - 8}" y="${py - 70}" width="16" height="5" rx="2" fill="${tw}" opacity=".65"/>`;
  s += `<rect x="${px - 9}" y="${py - 62.5}" width="18" height="2" fill="${lit ? '#ffd27a' : '#9fb3c8'}" opacity=".9"/><rect x="${px - .8}" y="${py - 96}" width="1.6" height="27" fill="${tw}" opacity=".85"/>`;
  if (lit) s += `<ellipse cx="${px}" cy="${py - 61}" rx="34" ry="14" fill="#9fb0ff" opacity=".08"/><circle cx="${px}" cy="${py - 97}" r="6" fill="#ff4a4a" opacity=".25" class="sky-blink"/><circle cx="${px}" cy="${py - 97}" r="2.2" fill="#ff5a5a" class="sky-blink"/>`;
  // two rows of buildings, lit windows by scene
  const layer = (fill: string, minH: number, maxH: number, share: number, step: number) => {
    let x = -6, out = '';
    while (x < W + 6) {
      const w = 12 + r() * step, h = minH + r() * (maxH - minH), y = H - h;
      out += `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="${fill}"/>`;
      if (scene === 'day' && !wet && r() < .5) out += `<rect x="${f1(x + 2)}" y="${f1(y + 3)}" width="${f1(w * .28)}" height="${f1(h - 6)}" fill="#fff" opacity=".12"/>`;
      if (r() < .18) out += `<rect x="${f1(x + w / 2 - .6)}" y="${f1(y - 8)}" width="1.2" height="8" fill="${fill}"/>`;
      if (share) for (let wy = y + 5; wy < H - 4; wy += 6) for (let wx2 = x + 3; wx2 < x + w - 3; wx2 += 4.5)
        if (r() < share) out += `<rect x="${f1(wx2)}" y="${f1(wy)}" width="2" height="2.6" fill="#ffd27a" opacity="${(.35 + r() * .6).toFixed(2)}"/>`;
      x += w + (r() < .3 ? 2 : 0);
    }
    return out;
  };
  s += layer(P.mid, 34, 96, P.lit, 22) + layer(P.front, 14, 52, P.lit * .7, 30);
  if (lit) s += `<rect x="0" y="${H - 30}" width="${W}" height="30" fill="url(#sky-glow)"/>`;
  if (wx === 'rain') { s += '<g class="sky-rain" stroke="#a9c8ff" stroke-width="1" opacity=".4">'; for (let i = 0; i < 80; i++) { const x = r() * (W + 40), y = r() * H; s += `<line x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x - 4)}" y2="${f1(y + 14)}" style="animation-delay:-${(r() * .7).toFixed(2)}s"/>`; } s += '</g>'; }
  if (wx === 'snow') { s += '<g class="sky-snow" fill="#fff">'; for (let i = 0; i < 70; i++) s += `<circle cx="${f1(r() * (W + 30))}" cy="${f1(r() * H)}" r="${f1(1 + r() * 1.6)}" opacity="${(.5 + r() * .5).toFixed(2)}" style="animation-delay:-${(r() * 5).toFixed(2)}s"/>`; s += '</g>'; }
  if (wet) s += `<rect width="${W}" height="${H}" fill="#3a4258" opacity="${scene === 'day' ? .12 : .18}"/>`;
  const defs = '<defs><linearGradient id="sky-glow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb46a" stop-opacity="0"/><stop offset="1" stop-color="#ffb46a" stop-opacity=".12"/></linearGradient>'
    + `<linearGradient id="sky-scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1020" stop-opacity="${scene === 'day' ? .32 : .22}"/><stop offset=".7" stop-color="#0a1020" stop-opacity="0"/></linearGradient>`
    + '<linearGradient id="sky-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".72" style="stop-color:var(--bg);stop-opacity:0"/><stop offset="1" style="stop-color:var(--bg);stop-opacity:1"/></linearGradient></defs>';
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">${defs}${s}`
    + `<rect width="${W}" height="${H * .7}" fill="url(#sky-scrim)"/><rect width="${W}" height="${H}" fill="url(#sky-fade)"/></svg>`;
}
