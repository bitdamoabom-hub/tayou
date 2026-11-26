'use client';
// 화면 테마: follow the phone, or always light or dark (lib/theme.ts keeps it on this device).
import { useEffect, useState } from 'react';
import { Moon, Smartphone, Sun, type LucideIcon } from 'lucide-react';
import { applyTheme, readTheme, type Theme } from '@/lib/theme.ts';
import type { Key } from '@/lib/i18n/index.ts';
import { useT } from '@/lib/i18n/client.tsx';

const THEMES: [Theme, Key, LucideIcon][] = [['system', 'me.theme.system', Smartphone], ['light', 'me.theme.light', Sun], ['dark', 'me.theme.dark', Moon]];

export default function ThemePicker() {
  const t = useT();
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => setTheme(readTheme()), []);
  return (
    <div className="me-theme" role="group" aria-label={t('me.sec.theme')}>
      {THEMES.map(([th, label, Icon]) => (
        <button key={th} aria-pressed={theme === th} onClick={() => { applyTheme(th); setTheme(th); }}><Icon size={16} aria-hidden />{t(label)}</button>
      ))}
    </div>
  );
}
