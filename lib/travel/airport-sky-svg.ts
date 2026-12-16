// Incheon International Airport (ICN) architectural skyline SVG:
// Sweeping glass-ribbed wing terminal roof, multi-tier ATC control tower, climbing jetliner with contrail arc,
// and runway perspective edge lights — adapting seamlessly to dawn / day / dusk / night / rain / snow.
import type { Scene, SkyWeather } from '../sky-scene.ts';

export const AIRPORT_SKY_W = 480;
export const AIRPORT_SKY_H = 300;

type Pal = {
  roofBack: string;
  roofFront: string;
  glass: string;
  rib: string;
  towerShaft: string;
  towerCab: string;
  cabWindow: string;
  tarmac: string;
  light: string;
  plane: string;
  horizon: string;
};

const PAL: Record<Scene, Pal> = {
  dawn: {
    roofBack: '#2b2d5c',
    roofFront: '#181a3c',
    glass: '#ffb878',
    rib: '#9e97d6',
    towerShaft: '#34366b',
    towerCab: '#e2deff',
    cabWindow: '#ffcf86',
    tarmac: '#0e1028',
    light: '#ffd166',
    plane: '#fff6eb',
    horizon: '#f5a97f',
  },
  day: {
    roofBack: '#2d5c8c',
    roofFront: '#1d4169',
    glass: '#9cd8ff',
    rib: '#d6eeff',
    towerShaft: '#3b6fa3',
    towerCab: '#f2f8ff',
    cabWindow: '#1b3f66',
    tarmac: '#142d4c',
    light: '#bae6ff',
    plane: '#ffffff',
    horizon: '#d4eeff',
  },
  dusk: {
    roofBack: '#3e2352',
    roofFront: '#1f1233',
    glass: '#ff9d76',
    rib: '#d99bb5',
    towerShaft: '#472a5e',
    towerCab: '#ffe5d8',
    cabWindow: '#ffbe78',
    tarmac: '#110a21',
    light: '#ffd166',
    plane: '#fff2e8',
    horizon: '#f28482',
  },
  night: {
    roofBack: '#121b42',
    roofFront: '#090e26',
    glass: '#3ddcff',
    rib: '#4a5f9e',
    towerShaft: '#182454',
    towerCab: '#c9d7ff',
    cabWindow: '#3ddcff',
    tarmac: '#050816',
    light: '#ffd166',
    plane: '#d4ecff',
    horizon: '#2d3b7a',
  },
};

export function airportSkySvg(scene: Scene, wx: SkyWeather): string {
  const W = AIRPORT_SKY_W;
  const H = AIRPORT_SKY_H;
  const wet = wx !== 'clear';
  const P = PAL[scene];
  const dark = scene === 'night' || scene === 'dusk' || scene === 'dawn';
  let s = '';

  s += `<defs>
    <linearGradient id="icn-hor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${P.horizon}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${P.horizon}" stop-opacity="${scene === 'day' ? '0.28' : '0.24'}"/>
    </linearGradient>
    <linearGradient id="icn-scrim" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#060a1e" stop-opacity="${scene === 'day' ? '0.32' : '0.36'}"/>
      <stop offset="62%" stop-color="#060a1e" stop-opacity="${scene === 'day' ? '0.12' : '0.14'}"/>
      <stop offset="100%" stop-color="#060a1e" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="icn-trail" x1="0" y1="1" x2="1" y2="0">
      <stop offset="0%" stop-color="${P.plane}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${P.plane}" stop-opacity="0.65"/>
    </linearGradient>
    <linearGradient id="icn-win" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${P.glass}" stop-opacity="${dark ? '0.46' : '0.38'}"/>
      <stop offset="100%" stop-color="${P.glass}" stop-opacity="0.06"/>
    </linearGradient>
  </defs>`;

  // Subtle horizon atmospheric band
  s += `<rect x="0" y="105" width="${W}" height="120" fill="url(#icn-hor)"/>`;

  // Twinkling stars at night/dawn
  if (!wet && (scene === 'night' || scene === 'dawn')) {
    const pts = [[54, 34, 1.1], [128, 22, 0.9], [198, 40, 1.1], [278, 26, 1.3], [352, 42, 1.0], [428, 24, 1.2], [456, 58, 0.9]];
    for (const [x, y, r] of pts) {
      s += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${scene === 'dawn' ? '.38' : '.75'}" class="sky-tw"/>`;
    }
  }

  // Soft sun/moon positioned in open sky (never behind top-bar pills or text)
  if (!wet && scene === 'night') {
    s += `<circle cx="240" cy="44" r="22" fill="#fff6d8" opacity=".07"/><circle cx="240" cy="44" r="9.5" fill="#fff4cf"/><circle cx="244" cy="41.5" r="8.8" fill="#0d153b"/>`;
  } else if (!wet && scene === 'day') {
    s += `<circle cx="246" cy="48" r="28" fill="#fff" opacity=".18"/><circle cx="246" cy="48" r="12" fill="#fffce8"/>`;
  } else if (!wet && (scene === 'dawn' || scene === 'dusk')) {
    s += `<circle cx="338" cy="196" r="44" fill="#ffba7a" opacity=".20"/><circle cx="338" cy="196" r="16" fill="#ffd9a8" opacity=".52"/>`;
  }

  // Drifting high-altitude clouds
  const cFill = scene === 'day' ? '#ffffff' : dark ? '#9aa6d4' : '#f4c8c0';
  s += `<g class="sky-drift" opacity="${wet ? '.36' : scene === 'day' ? '.65' : '.18'}" fill="${cFill}">`;
  s += `<ellipse cx="344" cy="148" rx="40" ry="9"/><ellipse cx="326" cy="142" rx="20" ry="9"/><ellipse cx="362" cy="143" rx="22" ry="8"/>`;
  s += '</g>';

  // Climbing jetliner + graceful curved contrail arc in clear upper-center sky
  s += `<path d="M188,108 Q242,84 294,48" fill="none" stroke="url(#icn-trail)" stroke-width="1.8" stroke-linecap="round"/>`;
  s += `<g transform="translate(296,46) rotate(-24) scale(0.92)" fill="${P.plane}" opacity="${scene === 'day' ? '.95' : '.92'}">`;
  s += `<path d="M-16,0 L8,-1.8 L16,0 L8,1.8 Z"/>`; // fuselage
  s += `<path d="M-2,-1 L-9,-14 L-4,-14 L4,-1 Z"/>`; // upper swept wing
  s += `<path d="M-2,1 L-9,14 L-4,14 L4,1 Z"/>`; // lower swept wing
  s += `<path d="M-12,-1 L-17,-7 L-14,-7 L-9,-1 Z"/>`; // tail fin
  s += `<path d="M-12,1 L-16,6 L-13,6 L-9,1 Z"/>`; // tail stabilizer
  s += `<circle cx="-8" cy="-13" r="1.4" fill="#3ddcff" opacity=".9"/>`; // nav beacon
  s += `</g>`;

  // Iconic Incheon International Airport Multi-Tier Control Tower (cleanly below TERMINAL badge on the right)
  const tx = 424;
  const ty = 148;
  // Antenna spire + blinking aviation beacon
  s += `<line x1="${tx}" y1="${ty - 14}" x2="${tx}" y2="${ty}" stroke="${P.towerCab}" stroke-width="1.6"/>`;
  s += `<circle cx="${tx}" cy="${ty - 14}" r="5" fill="#ff4d4f" opacity=".28" class="sky-blink"/>`;
  s += `<circle cx="${tx}" cy="${ty - 14}" r="2" fill="#ff7875" class="sky-blink"/>`;
  // Radar dome & roof cap
  s += `<ellipse cx="${tx}" cy="${ty + 1}" rx="12" ry="3" fill="${P.towerCab}"/>`;
  // Tapered 360° glass ATC cab
  s += `<polygon points="${tx - 17},${ty + 2} ${tx + 17},${ty + 2} ${tx + 11.5},${ty + 16} ${tx - 11.5},${ty + 16}" fill="${P.towerCab}"/>`;
  s += `<polygon points="${tx - 14},${ty + 5} ${tx + 14},${ty + 5} ${tx + 11.5},${ty + 11.5} ${tx - 11.5},${ty + 11.5}" fill="${P.cabWindow}" opacity=".92"/>`;
  // Secondary observation ring
  s += `<rect x="${tx - 9.5}" y="${ty + 18}" width="19" height="3.8" rx="1.5" fill="${P.towerCab}" opacity=".85"/>`;
  // Tapered architectural tower shaft with subtle vertical highlight
  s += `<polygon points="${tx - 5.5},${ty + 22} ${tx + 5.5},${ty + 22} ${tx + 8},${ty + 86} ${tx - 8},${ty + 86}" fill="${P.towerShaft}"/>`;
  s += `<line x1="${tx - 1.5}" y1="${ty + 24}" x2="${tx - 2.2}" y2="${ty + 82}" stroke="${P.towerCab}" stroke-width="1.2" opacity=".32"/>`;

  // Iconic Incheon Airport Sweeping Arched Wing Terminal (back concourse + front glass wing)
  s += `<path d="M-10,236 Q135,190 265,204 Q380,216 490,196 L490,304 L-10,304 Z" fill="${P.roofBack}"/>`;
  // Sweeping parabolic main wing roof line
  s += `<path d="M-10,248 Q125,200 250,212 Q370,224 490,210 L490,304 L-10,304 Z" fill="${P.roofFront}"/>`;
  // Glowing upper roof edge trim (signature ICN steel wing silhouette)
  s += `<path d="M-6,247 Q125,199 250,211 Q370,223 486,209" fill="none" stroke="${P.rib}" stroke-width="2" opacity=".65"/>`;
  // Illuminated terminal curtain-wall glass bay under the wing roof
  s += `<path d="M38,244 Q138,213 248,221 L248,248 L38,256 Z" fill="url(#icn-win)"/>`;
  // Architectural glass mullions / ribs
  for (let gx = 56; gx <= 236; gx += 22) {
    s += `<line x1="${gx}" y1="220" x2="${gx}" y2="254" stroke="${P.roofFront}" stroke-width="1.3" opacity=".65"/>`;
  }

  // Apron / Runway tarmac base + subtle golden runway edge lights
  s += `<rect x="0" y="250" width="${W}" height="54" fill="${P.tarmac}"/>`;
  s += `<line x1="0" y1="250" x2="${W}" y2="250" stroke="${P.rib}" stroke-width="1" opacity=".28"/>`;
  // Subtle perspective runway lights
  const lights = [26, 66, 110, 158, 210, 266, 324, 384, 444];
  for (const lx of lights) {
    s += `<circle cx="${lx}" cy="260" r="3.4" fill="${P.light}" opacity=".22"/>`;
    s += `<circle cx="${lx}" cy="260" r="1.4" fill="${P.light}" opacity=".85"/>`;
  }

  // Weather overlays
  if (wx === 'rain') {
    s += '<g class="sky-rain" stroke="#cfe8ff" stroke-width="1" opacity=".42">';
    for (let x = 20; x < W; x += 28) s += `<line x1="${x}" y1="0" x2="${x - 8}" y2="34"/>`;
    s += '</g>';
  } else if (wx === 'snow') {
    s += '<g class="sky-snow" fill="#fff" opacity=".62">';
    for (let x = 18; x < W; x += 30) s += `<circle cx="${x}" cy="${(x * 7) % 130}" r="2"/>`;
    s += '</g>';
  }

  // Subtle left-side scrim so white text stays razor sharp on any sky color
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#icn-scrim)"/>`;

  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${s}</svg>`;
}
