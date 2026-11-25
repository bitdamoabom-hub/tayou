'use client';
// Once per device: the phone's language opened the app in English (or 中文 / 日本語) without anyone choosing — a quick way back
// to Korean for Koreans on a foreign-language phone. Plan: 2026-11-26-webapp-ui-i18n.md "언어 바꾸기 화면" 5.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { LANG_NAMES } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { chooseLang, HINT_KEY, offeredLangs, readLangCookie, shouldHint } from '@/lib/lang-choice.ts';

export default function LangHint() {
  const t = useT(), lang = useLang();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let seen = true;
    try { seen = localStorage.getItem(HINT_KEY) === '1'; } catch { /* no storage: never show */ }
    setShow(offeredLangs().length > 1 && shouldHint(readLangCookie(document.cookie), lang, seen));
  }, [lang]);
  if (!show) return null;

  const done = () => { try { localStorage.setItem(HINT_KEY, '1'); } catch { /* fine */ } setShow(false); };
  return (
    <div className="lang-hint" role="status">
      <span>{t('lang.hint', { name: LANG_NAMES[lang] })}</span>
      <button lang="ko" onClick={() => { done(); chooseLang('ko', lang); }}>{t('lang.hintBack')}</button>
      <button className="lang-hint-x" aria-label={t('lang.close')} onClick={done}><X size={16} aria-hidden /></button>
    </div>
  );
}
