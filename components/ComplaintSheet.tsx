'use client';
// 열차 안 민원: pick what is wrong, and the phone's SMS app opens with the desk's number and the text filled in. Nothing is sent from here.
import { useState } from 'react';
import Sheet from './Sheet.tsx';
import { buzz } from '@/lib/haptics.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { CARS } from '@/lib/platform-view.ts';
import { complaintText, PHRASES, smsHref, type Desk } from '@/lib/subway-complaint.ts';

const LONGEST = 10; // cars, where the line's usual train isn't known: the rider picks the one on the door

export default function ComplaintSheet({ desk, line, dest, trainNo, at, car, onCar, onClose }: {
  desk: Desk; line: string; dest?: string; trainNo: string; at: string | null; car?: number; onCar: (car: number | undefined) => void; onClose: () => void;
}) {
  const tr = useT();
  const [what, setWhat] = useState(PHRASES[0]);
  const [where] = useState(at); // as it was when opened: the text doesn't change under the reader
  const text = complaintText({ line, dest, trainNo, at: where, car }, what.say);
  return (
    <Sheet label={tr('subway.rp.sms')} fit onClose={onClose}>
      <h2>{tr('subway.rp.smsTitle')}</h2>
      <div className="rd-what" role="group" aria-label={tr('subway.rp.smsTitle')}>
        {PHRASES.map(p => <button type="button" key={p.name} aria-pressed={p === what} onClick={() => { setWhat(p); buzz(); }}>{p.name}</button>)}
      </div>
      <h3 className="rd-h3">{tr('subway.rp.smsCar')}</h3>
      <div className="rd-what cars" role="group" aria-label={tr('subway.rp.smsCar')}>
        {Array.from({ length: CARS[line] ?? LONGEST }, (_, i) => i + 1).map(c => (
          <button type="button" key={c} aria-pressed={c === car} aria-label={tr('subway.rp.car', { n: c })} onClick={() => { onCar(c === car ? undefined : c); buzz(); }}>{c}</button>
        ))}
      </div>
      <p className="rd-text"><small>{tr('subway.rp.smsTo', { who: desk.who, no: desk.no })}</small>{text}{!what.say && <em> {tr('subway.rp.smsRest')}</em>}</p>
      <a className="sw-cta rd-go" href={smsHref(desk.no, text)}>{tr('subway.rp.smsGo')}</a>
      <p className="muted rd-note">{tr('subway.rp.smsNote')}</p>
    </Sheet>
  );
}
