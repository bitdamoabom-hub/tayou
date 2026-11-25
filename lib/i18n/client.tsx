'use client';
// 화면용: 루트 레이아웃이 그 언어 사전(빠진 키는 한국어)을 한 번 내려 주고, 컴포넌트는 useT()로 꺼내 쓴다.
import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { fill, type FullDict, type Key, type Lang, type Vars } from './index.ts';
import { ko } from './ko.ts';

const Ctx = createContext<{ lang: Lang; dict: FullDict }>({ lang: 'ko', dict: ko });

export function I18nProvider({ lang, dict, children }: { lang: Lang; dict: FullDict; children: ReactNode }) {
  return <Ctx.Provider value={{ lang, dict }}>{children}</Ctx.Provider>;
}

export type T = (key: Key, vars?: Vars) => string;

export function useT(): T {
  const { dict } = useContext(Ctx);
  return useCallback((key: Key, vars?: Vars) => fill(dict, key, vars), [dict]);
}

export const useLang = (): Lang => useContext(Ctx).lang;

/** The address without the language: the server renders /en/alerts while the browser shows /alerts (proxy rewrite), and both must
 *  agree or hydration breaks. Use this instead of usePathname(). */
export function usePath(): string {
  return usePathname().replace(/^\/(?:ko|en|zh|ja)(?=\/|$)/, '') || '/';
}
