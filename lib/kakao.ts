// Kakao Maps JS SDK, loaded once and shared by the stop map and the bus position map.
declare global { interface Window { kakao: any } }

export const KAKAO_KEY = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

export function loadKakao(key: string): Promise<any> {
  return new Promise((resolve, reject) => {
    if (window.kakao?.maps) return window.kakao.maps.load(() => resolve(window.kakao));
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&libraries=clusterer&autoload=false`;
    s.onload = () => window.kakao.maps.load(() => resolve(window.kakao));
    s.onerror = reject;
    document.head.appendChild(s);
  });
}
