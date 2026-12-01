'use client';
// 내 정보 › 언어 · Language: one button per language, each in its own script; a tap switches at once (cookie + account, then reload).
// The title stays in two languages so a lost reader finds it. Shown to everyone, unlike onboarding chips (READY only).
import { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { LANGS, LANG_NAMES, type Lang } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { chooseLang, offeredLangs, phoneLang } from '@/lib/lang-choice.ts';

/** bare: just the buttons, inside the 마이 list's 언어 설정 row. */
export default function LangRow({ bare = false }: { bare?: boolean }) {
  const t = useT(), lang = useLang();
  const [busy, setBusy] = useState(false);
  return (
    <section>
      {!bare && <h2 className="me-sec">{t('lang.title')}</h2>}
      <div className="me-theme me-lang" role="radiogroup" aria-label={t('lang.title')}>
        {LANGS.map(l => (
          <button key={l} role="radio" aria-checked={l === lang} aria-pressed={l === lang} lang={l} disabled={busy}
            onClick={() => { if (l === lang) return; setBusy(true); chooseLang(l, l); }}>
            {l === 'zh' ? '中文' : LANG_NAMES[l]}
          </button>
        ))}
      </div>
      {busy && <p className="lang-busy" role="status">{t('lang.changing')}</p>}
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
      <Globe className="lang-globe" size={20} aria-hidden />
      {langs.map(l => (
        <button key={l} role="radio" aria-checked={l === lang} lang={l} onClick={() => l !== lang && chooseLang(l, phoneLang(navigator.languages))}>
          {l === 'zh' ? '中文' : LANG_NAMES[l]}
        </button>
      ))}
    </div>
  );
}
