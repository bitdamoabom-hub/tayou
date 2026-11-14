'use client';
// Answers requestLogin() with a login sheet and notify() with a short toast (lib/fav-store.ts).
import { useEffect, useState } from 'react';
import Sheet from './Sheet.tsx';

const TOAST_MS = 2500;

export default function LoginNudge() {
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
        <Sheet label="로그인" onClose={() => setReason(null)}>
          <h2>로그인하면 {reason}</h2>
          <p className="muted">즐겨찾기는 계정에 저장돼서 다른 기기에서도 그대로 보여요.</p>
          <a className="btn block google" href={`/login?go=1&next=${encodeURIComponent(location.pathname + location.search)}`}>Google로 시작하기</a>
        </Sheet>
      )}
      {notice && <div className="toast nudge-toast" role="status">{notice}</div>}
    </>
  );
}
