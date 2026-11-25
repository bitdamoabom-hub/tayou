// 한국어 원문 사전: 키의 기준. 화면 묶음마다 lib/i18n/dict/<묶음>.ts 한 파일에 네 언어를 같이 두고 여기서 합친다.
// 키 이름은 '묶음.화면.뜻'. 문장은 통째로 한 키(조사·어순을 사전 안에서 해결), 변수는 {name}.
import { PARTS } from './parts.ts';

type Merge<T extends readonly { ko: Record<string, string> }[]> = T extends readonly [infer H extends { ko: Record<string, string> }, ...infer R extends readonly { ko: Record<string, string> }[]]
  ? H['ko'] & Merge<R> : {};

export const ko = Object.assign({}, ...PARTS.map(p => p.ko)) as Merge<typeof PARTS>;
