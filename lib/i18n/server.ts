// API 라우트의 언어: 기기의 lang 쿠키, 없으면 브라우저 Accept-Language (pickLang). 오류 문구를 이 언어로 돌려준다.
import { LANG_COOKIE, pickLang, t, type Key, type Lang, type Vars } from './index.ts';

export const cookieOf = (req: Request, name: string) =>
  req.headers.get('cookie')?.split(';').map(c => c.trim().split('=')).find(([k]) => k === name)?.[1];

export const langOf = (req: Request): Lang => pickLang(cookieOf(req, LANG_COOKIE), req.headers.get('accept-language'));

/** An API error in the request's language: Response.json({ error: errText(req, 'err.noStop') }). */
export const errText = (req: Request, key: Key, vars?: Vars) => t(langOf(req), key, vars);
