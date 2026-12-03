// Lucian UX/UI Prompt #429 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#429
'use client';
// Search box with an autocomplete list (지도 탭 정류장·역 검색). The parent fetches; this draws the box, the list,
// one sliding highlight pill, ↑↓/Enter/Esc and ⌘K (Ctrl K).
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import './SearchSuggest.css';
import { useT } from '@/lib/i18n/client.tsx';

export type Suggestion = { key: string; title: string; meta?: string; icon: ReactNode; onRemove?: () => void }; // onRemove: a ✕ on the row (최근 검색)

type Props = {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (v: string) => void;
  onClear: () => void;
  items: Suggestion[] | null; // null = nothing searched yet (list closed)
  searching: boolean;
  onPick: (i: number) => void;
  placeholder: string;
  ariaLabel: string;
};

const ROW = 52; // px, row height = pill height (keep in sync with .u429-o / .u429-pill)

function highlight(s: string, q: string) {
  const i = q ? s.toLowerCase().indexOf(q) : -1;
  return i < 0 ? s : <>{s.slice(0, i)}<mark>{s.slice(i, i + q.length)}</mark>{s.slice(i + q.length)}</>;
}

export default function SearchSuggest({ inputRef, value, onChange, onClear, items, searching, onPick, placeholder, ariaLabel }: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const dd = useRef<HTMLDivElement>(null);
  const [act, setAct] = useState(-1);
  const [closed, setClosed] = useState(false); // Esc / focus left; typing or clicking opens again
  const t = useT();
  const [ver, setVer] = useState(0); // new list → pill remounts in place instead of sliding from the old row
  const [kbd, setKbd] = useState('Ctrl K');
  const open = !closed && (items !== null || searching);
  const q = value.trim().toLowerCase();

  const sig = items ? items.map(s => s.key).join('\n') : null; // parent rebuilds the array each render; compare by keys
  useEffect(() => { setAct(sig ? 0 : -1); setVer(v => v + 1); }, [sig]);
  useEffect(() => { if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setKbd('⌘K'); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); inputRef.current?.focus({ preventScroll: true }); inputRef.current?.select(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inputRef]);
  useEffect(() => { // keyboard moves keep the chosen row in view when the list scrolls
    if (act >= 0) dd.current?.querySelector(`[id="${id}-${act}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [act, id]);

  const n = items?.length ?? 0;
  const reopen = () => { setClosed(false); setAct(n ? 0 : -1); setVer(v => v + 1); }; // like a fresh list: first row, pill in place
  const status = searching ? t('search.searching') : items ? (n ? t('search.count', { n }) : t('search.none')) : '';

  return (
    <div ref={root} className={`u429${open ? ' is-open' : ''}`}
      onBlur={e => { if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setClosed(true); }}>
      <label className="u429-f">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
        <input ref={inputRef} className="u429-in" type="text" role="combobox" aria-expanded={open} aria-autocomplete="list" aria-controls={`${id}-lb`}
          aria-activedescendant={open && act >= 0 ? `${id}-${act}` : undefined} aria-label={ariaLabel} placeholder={placeholder}
          value={value} autoComplete="off" spellCheck={false} enterKeyHint="search"
          onChange={e => { setClosed(false); onChange(e.target.value); }}
          onClick={() => { if (closed) reopen(); }}
          onKeyDown={e => {
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
              e.preventDefault();
              if (!open) return reopen();
              setAct(a => (a + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
            } else if (e.key === 'Enter' && n && act >= 0) { e.preventDefault(); onPick(act); }
            else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setClosed(true); }
          }} />
        {searching && <span className="spinner in-input" aria-hidden />}
        {value && !searching && <button type="button" className="u429-x" onClick={onClear} aria-label={t('search.clear')}>×</button>}
        <kbd className="u429-kb" aria-hidden="true">{kbd}</kbd>
      </label>
      <div ref={dd} className="u429-dd" onMouseDown={e => e.preventDefault()}>
        <div className="u429-sc">
          <i key={ver} className="u429-pill" aria-hidden="true"
            style={{ '--py': `${Math.max(0, act) * ROW}px`, '--po': act >= 0 ? 1 : 0 } as CSSProperties} />
          <div className="u429-lb" role="listbox" id={`${id}-lb`} aria-label={ariaLabel}>
            {items?.map((s, i) => (
              <div key={s.key} className={s.onRemove ? 'u429-w' : undefined} role="none">
              <div className="u429-o" role="option" id={`${id}-${i}`} aria-selected={i === act}
                style={{ '--i': Math.min(i, 8) } as CSSProperties}
                onPointerMove={() => { if (i !== act) setAct(i); }} onClick={() => onPick(i)}>
                <span className="u429-ic" aria-hidden="true">{s.icon}</span>
                <span className="u429-tx">
                  <span className="u429-t">{highlight(s.title, q)}</span>
                  {s.meta && <span className="u429-m">{s.meta}</span>}
                </span>
                <span className="u429-en" aria-hidden="true">↵</span>
              </div>
              {s.onRemove && <button type="button" className="u429-rm" aria-label={t('route.recentDel', { name: s.title })}
                onClick={e => { if (document.activeElement === e.currentTarget) inputRef.current?.focus(); s.onRemove!(); }}>×</button>}
              </div>
            ))}
          </div>
          {items?.length === 0 && <div className="u429-no">{t('search.none')}</div>}
          {!items && searching && <div className="u429-no" aria-hidden>{[0, 1, 2].map(i => <div key={i} className="skeleton row-skel" />)}</div>}
        </div>
      </div>
      <p className="u429-live" role="status">{status}</p>
    </div>
  );
}
