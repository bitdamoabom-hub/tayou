'use client';
// Answers requestLogin() with a login sheet and notify() with a short toast (lib/fav-store.ts).
import { useEffect, useState } from 'react';
import Sheet from './Sheet.tsx';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

const TOAST_MS = 2500;

export default function LoginNudge() {
  const t = useT();
  const [reason, setReason] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onLogin = (e: Event) => setReason((e as CustomEvent<string>).detail);
    const onNotice = (e: Event) => { setNotice((e as CustomEvent<string>).detail); clearTimeout(t); t = setTimeout(() => setNotice(null), TOAST_MS); };
    addEventListener('tayou:login', onLogin);
    addEventListener('tayou:notice', onNotice);
    return () => { removeEventListener('tayou:login', onLogin); removeEventListener('tayou:notice', onNotice); clearTimeout(t); };
  }, []);

  return (
    <>
      {reason && (
        <Sheet label={t('login.title')} fit onClose={() => setReason(null)}>
          <h2>{t('login.nudgeTitle', { reason: t(reason as Key) })}</h2>
          <p className="muted">{t('login.nudgeDesc')}</p>
          <a className="btn block google" href={`/login?go=1&next=${encodeURIComponent(location.pathname + location.search)}`}>{t('common.google')}</a>
        </Sheet>
      )}
      {notice && <div className="toast nudge-toast" role="status">{t(notice as Key)}</div>}
    </>
  );
}
