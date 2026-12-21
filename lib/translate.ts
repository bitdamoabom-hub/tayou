// 동네 글 번역 보기: no server and no cost. Chrome's on-device Translator API where the browser has it, else Google Translate
// in a new tab (the reader's own choice to send the public post there).
import type { Lang } from './i18n/index.ts';

type Translator = { translate(text: string): Promise<string> };
type TranslatorApi = {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(o: { sourceLanguage: string; targetLanguage: string }): Promise<Translator>;
};

export const hasOnDevice = (): boolean => 'Translator' in globalThis;

/** p, or null after ms: the API can stay silent (a model download that never ends, browsers that ship it half-done). */
export const within = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([p.catch(() => null), new Promise<null>(r => setTimeout(() => r(null), ms))]);

/** Korean → lang on this device, or null (no API, the pair isn't offered, or the model didn't load within 6 s). */
export async function onDevice(lang: Lang): Promise<Translator | null> {
  const api = (globalThis as { Translator?: TranslatorApi }).Translator;
  if (!api) return null;
  const pair = { sourceLanguage: 'ko', targetLanguage: lang };
  return within((async () => ((await api.availability(pair)) === 'unavailable' ? null : api.create(pair)))(), 6000);
}

/** Google Translate with the text filled in (cut to keep the address short). */
export const googleUrl = (text: string, lang: Lang): string =>
  `https://translate.google.com/?sl=ko&tl=${lang === 'zh' ? 'zh-CN' : lang}&op=translate&text=${encodeURIComponent(text.slice(0, 1500))}`;
