import type { Dict } from './index.ts';
import { PARTS } from './parts.ts';

export const en: Dict = Object.assign({}, ...PARTS.map(p => p.en));
