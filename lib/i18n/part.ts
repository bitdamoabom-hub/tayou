// One screen group's dictionary: Korean (the keys) and the three translations, which must cover every key
// (`_one` adds an English singular for n === 1). Kept apart from index.ts so dict files don't import the whole core.
export type Part<K extends Record<string, string>> = {
  ko: K;
  en: Record<keyof K, string> & Partial<Record<`${keyof K & string}_one`, string>>;
  zh: Record<keyof K, string>;
  ja: Record<keyof K, string>;
};
