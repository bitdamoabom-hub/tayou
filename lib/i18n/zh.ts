import type { Dict } from './index.ts';
import { PARTS } from './parts.ts';

export const zh: Dict = Object.assign({}, ...PARTS.map(p => p.zh));
