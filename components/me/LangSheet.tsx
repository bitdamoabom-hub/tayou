'use client';
// 내 정보 › 언어 · Language: one button per language, each in its own script; a tap switches at once (cookie + account, then reload).
// The title stays in two languages so a lost reader finds it.
import { useState } from 'react';
import { LANGS, LANG_NAMES } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { chooseLang } from '@/lib/lang-choice.ts';

export default function LangRow() {
  const t = useT(), lang = useLang();
  const [busy, setBusy] = useState(false);
  return (
    <section>
      <h2 className="me-sec">{t('lang.title')}</h2>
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
