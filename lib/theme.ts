// Light / dark: 'system' follows the phone (prefers-color-scheme); a picked one is <html data-theme> + localStorage. CSS tokens in globals.css.
export type Theme = 'system' | 'light' | 'dark';
export const THEME_KEY = 'theme';
export const THEME_BG = { light: '#f4f5f7', dark: '#0b0c0f' } as const; // = --bg, for the status bar

/** Runs in <head> before the first paint, so a picked theme never flashes the other one. It also owns the status-bar color
 *  (meta#theme-pick; the layout sets no themeColor), following the phone's setting live in system mode. */
export const themeScript = `(function(){try{var d=document.documentElement,t=localStorage.getItem("${THEME_KEY}");
if(t==="light"||t==="dark")d.setAttribute("data-theme",t);var m=document.createElement("meta");m.name="theme-color";m.id="theme-pick";
document.head.appendChild(m);var q=matchMedia("(prefers-color-scheme: light)");
function f(){m.content=(d.getAttribute("data-theme")||(q.matches?"light":"dark"))==="light"?"${THEME_BG.light}":"${THEME_BG.dark}"}
f();q.addEventListener("change",f)}catch(e){}})()`;

export function readTheme(): Theme {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch { return 'system'; }
}

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
  try { if (t === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch { /* private mode: this visit only */ }
  const shown = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
  const m = document.getElementById('theme-pick') as HTMLMetaElement | null;
  if (m) m.content = THEME_BG[shown];
}
