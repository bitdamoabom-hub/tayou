'use client';
// 닉네임 input: person icon, the text, and a clear button once something is typed.
import { CircleX, UserRound } from 'lucide-react';

export default function HandleInput({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <div className={`hs-input${invalid ? ' bad' : ''}`}>
      <UserRound size={20} strokeWidth={1.8} aria-hidden />
      <input value={value} onChange={e => onChange(e.target.value)} maxLength={12} placeholder="한글·영문·숫자 2~12자"
        aria-label="닉네임" aria-invalid={invalid || undefined} autoComplete="off" enterKeyHint="done" />
      {value && (
        <button type="button" className="hs-clear" onClick={() => onChange('')} aria-label="지우기">
          <CircleX size={20} strokeWidth={1.8} aria-hidden />
        </button>
      )}
    </div>
  );
}
