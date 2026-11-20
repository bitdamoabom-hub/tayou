'use client';
// 화면 테마: follow the phone, or always light or dark (lib/theme.ts keeps it on this device).
import { useEffect, useState } from 'react';
import { Moon, Smartphone, Sun, type LucideIcon } from 'lucide-react';
import { applyTheme, readTheme, type Theme } from '@/lib/theme.ts';

const THEMES: [Theme, string, LucideIcon][] = [['system', '휴대폰 설정', Smartphone], ['light', '라이트', Sun], ['dark', '다크', Moon]];

export default function ThemePicker() {
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => setTheme(readTheme()), []);
  return (
    <div className="me-theme" role="group" aria-label="화면 테마">
      {THEMES.map(([t, label, Icon]) => (
        <button key={t} aria-pressed={theme === t} onClick={() => { applyTheme(t); setTheme(t); }}><Icon size={16} aria-hidden />{label}</button>
      ))}
    </div>
  );
}
