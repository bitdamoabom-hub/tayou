'use client';
import { useRef } from 'react';

/** A live number (arrival minutes): when the text changes, the new one slides up 6px (.eta-tick). Not on first show. */
export default function Tick({ children }: { children: string }) {
  const prev = useRef(children);
  const changed = useRef(false);
  if (prev.current !== children) { prev.current = children; changed.current = true; }
  return <span key={children} className={changed.current ? 'eta-tick' : undefined}>{children}</span>;
}
