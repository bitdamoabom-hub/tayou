'use client';
// Pieces the station screen (Subway.tsx) and the bus stop screen (MyBuses.tsx) share. CSS: .sw-* in app/globals.css
import { useState, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { buzz } from '@/lib/haptics.ts';

/** "3분" with a big number and a small unit, or a word (도착, 곧 도착). */
export function BigTime({ text }: { text: string }) {
  const m = /^(\D*)(\d+)(\D*)$/.exec(text);
  return m ? <strong>{m[1] && <i className="pre">{m[1].trim()}</i>}{m[2]}<i>{m[3]}</i></strong> : <strong className="w">{text}</strong>;
}

/** A row that opens in place: label, a short answer, the details. */
export function Fold({ label, value, children, open, onToggle }: { label: string; value?: string; children: ReactNode; open?: boolean; onToggle?: (open: boolean) => void }) {
  const [own, setOwn] = useState(false);
  const show = open ?? own;
  return (
    <>
      <button type="button" className="sw-row" aria-expanded={show} onClick={() => { (onToggle ?? setOwn)(!show); buzz(); }}><span>{label}</span><b>{value}</b><ChevronDown size={14} strokeWidth={1.75} aria-hidden /></button>
      {show && <div className="sw-in">{children}</div>}
    </>
  );
}

/** A row of the header's sheets. */
export function Item({ icon: Icon, title, sub, on, onClick }: { icon: LucideIcon; title: string; sub?: string | null; on?: boolean; onClick: () => void }) {
  return <button type="button" className="sw-it" aria-current={on || undefined} onClick={onClick}><Icon size={20} strokeWidth={1.75} aria-hidden /><span><b>{title}</b>{sub && <small>{sub}</small>}</span></button>;
}
