'use client';
// "쿠팡 들르고 알림 켜기" (lib/pass.ts): the card a free account sees once a day before making an alert. Design: 2026-11-26 시안.
import { useEffect, useState, type ReactNode } from 'react';
import { ShoppingBag, Ticket } from 'lucide-react';
import { COUPANG_LINK, needPass, takePass } from '@/lib/pass.ts';
import { track } from '@/lib/track.ts';
import { useT } from '@/lib/i18n/client.tsx';

/** after: the action already happened (탔어요 saved), so both buttons just go on. */
export function PassCard({ onPassed, onClose, after = false }: { onPassed: () => void; onClose: () => void; after?: boolean }) {
  const t = useT();
  useEffect(() => { track('pass_show', { after }); }, [after]);
  const go = () => {
    takePass();
    track('pass_click', { after });
    setTimeout(onPassed, 0); // after the link opens: unmounting the <a> inside its own click could cancel the navigation
  };
  return (
    <div className="pass">
      <span className="pass-ic"><Ticket size={26} aria-hidden /></span>
      <h2>{t(after ? 'alerts.pass.afterTitle' : 'alerts.pass.title')}</h2>
      <p className="muted">{t(after ? 'alerts.pass.afterSub' : 'alerts.pass.sub')}</p>
      <a className="pass-card" href={COUPANG_LINK} target="_blank" rel="sponsored noopener noreferrer" onClick={go}>
        <ShoppingBag size={28} aria-hidden />
        <b>{t('alerts.pass.card')}</b>
        <small>{t('alerts.pass.notice')}</small>
      </a>
      <a className="btn block" href={COUPANG_LINK} target="_blank" rel="sponsored noopener noreferrer" onClick={go}>{t(after ? 'alerts.pass.afterGo' : 'alerts.pass.go')}</a>
      <button className="btn ghost block" onClick={onClose}>{t(after ? 'alerts.pass.afterSkip' : 'alerts.pass.close')}</button>
    </div>
  );
}

/** Inside an alert form's sheet: the pass card first when today's pass is missing, then the form. skip = editing a saved one. */
export default function PassGate({ children, onClose, skip = false }: { children: ReactNode; onClose: () => void; skip?: boolean }) {
  const [need, setNeed] = useState<boolean | null>(skip ? false : null);
  useEffect(() => { if (!skip) needPass().then(setNeed); }, [skip]);
  if (need === null) return <div className="skeleton card-skel" />;
  if (need) return <PassCard onPassed={() => setNeed(false)} onClose={onClose} />;
  return <>{children}</>;
}
