// Naver Cloud Platform Web Dynamic Map JS SDK v3 (supports ko, en, ja, zh map tiles).
// Reuses one map instance per slot name (keptNaverMap), matching lib/kakao.ts.
import type { Lang } from './i18n/index.ts';
import type { LatLng } from './geo.ts';

declare global {
  interface Window {
    naver?: any;
    navermap_authFailure?: () => void;
  }
}

export const NAVER_KEY = process.env.NEXT_PUBLIC_NAVER_MAP_KEY_ID;

const AUTH_NO = 'tayou.naverAuthNo'; // sessionStorage: Naver refused our key this visit, so every screen uses its fallback map
const authNo = () => { try { return sessionStorage.getItem(AUTH_NO) === '1'; } catch { return false; } };

let loadedLang: Lang | null = null;
let loading: { lang: Lang; promise: Promise<any> } | null = null;
const kept = new Map<string, { box: HTMLDivElement; map: any }>();

/** Load Naver Maps JS v3 in `lang` (ko/en/ja/zh). Reloads cleanly if the user switched language. */
export function loadNaver(key: string, lang: Lang): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('ssr'));
  if (authNo()) return Promise.reject(new Error('naver auth'));
  if (window.naver?.maps && loadedLang === lang) return Promise.resolve(window.naver);
  if (loading && loading.lang === lang) return loading.promise;

  // Switching language: drop cached maps & previous SDK script so tiles reload in the new language.
  if (loadedLang && loadedLang !== lang) {
    kept.forEach(k => { try { k.map.destroy?.(); } catch { /* ignore */ } k.box.remove(); });
    kept.clear();
    document.querySelectorAll('script[data-naver-maps]').forEach(el => el.remove());
    try { delete window.naver; } catch { window.naver = undefined; }
    loadedLang = null;
  }

  const promise = new Promise<any>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      loading = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    // Called about 1 s after the first map is made, long after onload resolved. The SDK has wiped itself by then: any call on a map or
    // marker throws, and one thrown while a screen closes takes the whole app down. So start over once, without Naver.
    window.navermap_authFailure = () => {
      console.error('naver auth');
      try { sessionStorage.setItem(AUTH_NO, '1'); } catch { return; } // can't remember it: a reload would loop
      location.reload();
    };

    const s = document.createElement('script');
    const sdkLang = lang === 'tw' ? 'zh' : lang;
    s.setAttribute('data-naver-maps', lang);
    s.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(key)}&language=${sdkLang}`;
    s.onload = () => {
      if (settled) return;
      if (window.naver?.maps) {
        settled = true;
        loadedLang = lang;
        loading = null;
        resolve(window.naver);
      } else {
        fail(new Error('naver sdk'));
      }
    };
    s.onerror = () => fail(new Error('naver load'));
    document.head.appendChild(s);
  });

  loading = { lang, promise };
  return promise;
}

/** Reuse the Naver map named `name` inside `parent` (created once per language visit, resized on re-attach). */
export function keptNaverMap(naver: any, name: string, parent: HTMLElement, center: LatLng, zoom: number) {
  const at = new naver.maps.LatLng(center.lat, center.lng);
  const w = parent.clientWidth || 360;
  const h = parent.clientHeight || 640;
  const k = kept.get(name);
  if (k) {
    parent.appendChild(k.box);
    k.map.setSize(new naver.maps.Size(w, h));
    k.map.setZoom(zoom, false);
    k.map.setCenter(at);
    naver.maps.Event.trigger(k.map, 'resize');
    return { map: k.map, fresh: false };
  }
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;inset:0';
  parent.appendChild(box);
  const map = new naver.maps.Map(box, {
    center: at,
    zoom,
    minZoom: 7,
    maxZoom: 18, // Naver raster tiles stop at 18: z19+ answers HTTP 400 and the map goes grey
    scaleControl: false,
    logoControl: true,
    mapDataControl: false,
    zoomControl: false,
  });
  kept.set(name, { box, map });
  return { map, fresh: true };
}

/** Wrap a dynamic-width HTML/DOM pin in a 0x0 anchor box so Naver Marker centers it cleanly without measuring DOM size. */
export function naverPinBox(content: HTMLElement | string, yAnchor = 0.5): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;width:0;height:0;overflow:visible;';
  const inner = document.createElement('div');
  const ty = yAnchor > 1
    ? `calc(-100% - ${Math.round((yAnchor - 1) * 24)}px)`
    : `${Math.round(-yAnchor * 100)}%`;
  inner.style.cssText = `position:absolute;left:0;top:0;transform:translate(-50%,${ty});pointer-events:auto;`;
  if (typeof content === 'string') inner.innerHTML = content;
  else inner.appendChild(content);
  wrap.appendChild(inner);
  return wrap;
}

/** Create a custom HTML/DOM overlay Marker on Naver Maps with exact anchor alignment. */
export function naverOverlay(naver: any, map: any, pos: LatLng, content: HTMLElement | string, zIndex: number, yAnchor = 0.5) {
  return new naver.maps.Marker({
    map,
    position: new naver.maps.LatLng(pos.lat, pos.lng),
    icon: { content: naverPinBox(content, yAnchor), anchor: new naver.maps.Point(0, 0) },
    zIndex,
  });
}
