// Every screen group's dictionary, in one list. Add a new lib/i18n/dict/<group>.ts here.
import common from './dict/common.ts';
import shell from './dict/shell.ts';

export const PARTS = [common, shell] as const;
