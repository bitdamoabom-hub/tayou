import type { Dict } from './index.ts';
import { PARTS } from './parts.ts';

export const tw: Dict = Object.assign({}, ...PARTS.map(p => ('tw' in p && p.tw ? p.tw : {})));
