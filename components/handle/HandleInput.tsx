'use client';
// 닉네임 input: person icon, the text, and a clear button once something is typed.
import { CircleX, UserRound } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';

export default function HandleInput({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const t = useT();
  return (
    <div className={`hs-input${invalid ? ' bad' : ''}`}>
      <UserRound size={20} strokeWidth={1.8} aria-hidden />
      <input value={value} onChange={e => onChange(e.target.value)} maxLength={12} placeholder={t('handle.placeholder')}
        aria-label={t('handle.input')} aria-invalid={invalid || undefined} autoComplete="off" enterKeyHint="done" />
      {value && (
        <button type="button" className="hs-clear" onClick={() => onChange('')} aria-label={t('handle.clear')}>
          <CircleX size={20} strokeWidth={1.8} aria-hidden />
        </button>
      )}
    </div>
  );
}
