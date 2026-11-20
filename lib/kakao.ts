// Kakao Maps JS SDK, loaded once and shared by the stop map and the bus position map.
declare global { interface Window { kakao: any } }

export const KAKAO_KEY = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

export function loadKakao(key: string): Promise<any> {
  return new Promise((resolve, reject) => {
    if (window.kakao?.maps) return window.kakao.maps.load(() => resolve(window.kakao));
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&libraries=clusterer,services&autoload=false`;
    s.onload = () => (window.kakao?.maps ? window.kakao.maps.load(() => resolve(window.kakao)) : reject(new Error('kakao sdk')));
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

// Kakao counts one quota call per map it creates, not per tile or move. So each screen's map is made once per visit
// and moved into the screen again when it comes back, instead of a new map every time.
const kept = new Map<string, { box: HTMLDivElement; map: any }>();

/** The map called `name` inside `parent` (made on first use, re-attached after). fresh = just made, tiles still loading. */
export function keptMap(kakao: any, name: string, parent: HTMLElement, center: { lat: number; lng: number }, level: number) {
  const at = new kakao.maps.LatLng(center.lat, center.lng);
  const k = kept.get(name);
  if (k) {
    parent.appendChild(k.box);
    k.map.relayout(); // it was detached: size it to the new screen
    k.map.setLevel(level);
    k.map.setCenter(at);
    return { map: k.map, fresh: false };
  }
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;inset:0';
  parent.appendChild(box);
  const map = new kakao.maps.Map(box, { center: at, level });
  kept.set(name, { box, map });
  return { map, fresh: true };
}
