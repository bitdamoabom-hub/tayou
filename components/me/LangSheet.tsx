'use client';
// 내 정보 › 언어 · Language: a row (always in two languages, so a lost reader finds it) that opens a sheet of languages,
// each written in its own script. Hidden until a language besides Korean is READY (or ?i18n=1 for review).
import { useEffect, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import Sheet from '../Sheet.tsx';
import SettingRow from './SettingRow.tsx';
import { LANG_NAMES, type Lang } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { chooseLang, offeredLangs, phoneLang, readLangCookie } from '@/lib/lang-choice.ts';

export default function LangRow() {
  const t = useT(), lang = useLang();
  const [langs, setLangs] = useState<readonly Lang[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => setLangs(offeredLangs()), []);
  if (langs.length < 2) return null;
  return (
    <section>
      <h2 className="me-sec">{t('lang.title')}</h2>
      <div className="me-card me-list">
        <SettingRow icon={Languages} tone="plain" title={<span lang={lang}>{LANG_NAMES[lang]}</span>} onClick={() => setOpen(true)} />
      </div>
      {open && <LangSheet langs={langs} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** First onboarding page: 한국어 · English · 中文 · 日本語 before starting. The page reloads in the new language, onboarding still open. */
export function LangChips() {
  const lang = useLang();
  const [langs, setLangs] = useState<readonly Lang[]>([]);
  useEffect(() => setLangs(offeredLangs()), []);
  if (langs.length < 2) return null;
  return (
    <div className="lang-chips" role="radiogroup" aria-label="Language">
      {langs.map(l => (
        <button key={l} role="radio" aria-checked={l === lang} lang={l} onClick={() => l !== lang && chooseLang(l, phoneLang(navigator.languages))}>
          {l === 'zh' ? '中文' : LANG_NAMES[l]}
        </button>
      ))}
    </div>
  );
}

function LangSheet({ langs, onClose }: { langs: readonly Lang[]; onClose: () => void }) {
  const t = useT();
  const [chosen, setChosen] = useState<Lang | 'auto'>('auto');
  const [auto, setAuto] = useState<Lang>('ko');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setChosen(readLangCookie(document.cookie) ?? 'auto'); setAuto(phoneLang(navigator.languages)); }, []);

  function pick(next: Lang | 'auto') {
    if (busy || next === chosen) return onClose();
    setChosen(next); setBusy(true);
    chooseLang(next, auto);
  }

  const row = (value: Lang | 'auto', label: string, sub?: string, lang?: Lang) => (
    <button key={value} role="radio" aria-checked={chosen === value} className="lang-opt" lang={lang} disabled={busy} onClick={() => pick(value)}>
      <span><b>{label}</b>{sub && <small>{sub}</small>}</span>
      {chosen === value && <Check size={18} aria-hidden />}
    </button>
  );

  return (
    <Sheet label={t('lang.title')} onClose={onClose}>
      <div className="lang-sheet">
        <h2>{t('lang.title')}</h2>
        <div role="radiogroup" aria-label={t('lang.title')}>
          {row('auto', t('lang.auto'), t('lang.autoNow', { name: LANG_NAMES[auto] }))}
          {langs.map(l => row(l, LANG_NAMES[l], undefined, l))}
        </div>
        {busy && <p className="lang-busy" role="status">{t('lang.changing')}</p>}
      </div>
    </Sheet>
  );
}
