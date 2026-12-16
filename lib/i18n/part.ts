// One screen group's dictionary: Korean (the keys) and the three translations, which may miss keys (they show
// Korean: new texts are Korean only, user 2026-12-03; `_one` adds an English singular for n === 1). Kept apart from index.ts so dict files don't import the whole core.
export type Part<K extends Record<string, string>> = {
  ko: K;
  en: Partial<Record<keyof K, string>> & Partial<Record<`${keyof K & string}_one`, string>>;
  zh: Partial<Record<keyof K, string>>;
  tw?: Partial<Record<keyof K, string>>;
  ja: Partial<Record<keyof K, string>>;
};
