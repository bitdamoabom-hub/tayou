// 배리어프리(교통약자·유모차·캐리어) 모드 설정. 순수 파싱·저장 유틸.
export const ACCESSIBLE_KEY = 'tayou.accessible';
export const ACCESSIBLE_EVENT = 'tayou:accessible';

export const parseAccessible = (raw: string | null | undefined): boolean => raw === '1';

export function readAccessible(): boolean {
  try { return parseAccessible(localStorage.getItem(ACCESSIBLE_KEY)); } catch { return false; }
}

export function writeAccessible(on: boolean): void {
  try {
    if (on) localStorage.setItem(ACCESSIBLE_KEY, '1');
    else localStorage.removeItem(ACCESSIBLE_KEY);
  } catch { /* private mode */ }
  if (typeof dispatchEvent === 'function' && typeof Event === 'function') {
    dispatchEvent(new Event(ACCESSIBLE_EVENT));
  }
}
