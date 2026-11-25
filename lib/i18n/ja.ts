import type { Dict } from './index.ts';
import { PARTS } from './parts.ts';

export const ja: Dict = Object.assign({}, ...PARTS.map(p => p.ja));
