'use client';
// After the first Google sign-in: pick the 동네 닉네임 once (it can't be changed later). App-wide, so people who were already
// signed in get asked too; closing it asks again on the next visit (a first post without one still gets "파란버스 4821").
// Design: the user's 닉네임 sheet (11-21) — character, title, input, one button. No suggested/random names (user's call).
import { useEffect, useState, type FormEvent } from 'react';
import { rich, usePath, useT } from '@/lib/i18n/client.tsx';
import { ChevronRight, Lock, WandSparkles } from 'lucide-react';
import Sheet from '../Sheet.tsx';
import { ONBOARDED_KEY } from '../Onboarding.tsx';
import { loadMe } from '@/lib/alerts-client.ts';
import { loadCommunityMe } from '@/lib/community-client.ts';
import Mascot from './Mascot.tsx';
import HandleInput from './HandleInput.tsx';

const onboarded = () => { try { return localStorage.getItem(ONBOARDED_KEY) === '1'; } catch { return true; } };

export default function HandleSheet() {
  const t = useT();
  const path = usePath();
  const [open, setOpen] = useState(false);
  const [handle, setHandle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (onboarded()) loadMe().then(u => setOpen(!!u && !u.handle), () => {}); }, []); // unknown: ask next time
  if (!open || path === '/login') return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || handle.trim().length < 2) return;
    setBusy(true); setError(null);
    const r = await fetch('/api/community/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) return setError(d?.error ?? t('handle.fail'));
    loadCommunityMe(true); // 내 정보 and 글쓰기 show the new name
    setOpen(false);
  }

  return (
    <Sheet label={t('handle.label')} full onClose={() => setOpen(false)}>
      <form className="hs" onSubmit={save}>
        <div className="hs-hero">
          <svg className="hs-city" viewBox="0 0 320 60" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
            <path d="M0 60V44h14V34h12v26h8V22h16v38h10V40h12v20h8V14h18v46h6V30h14v30h10V36h12V24h14v36h8V42h10v18h12V18h16v42h8V32h12v28h10V40h14v20h12V28h14v32h10V44h16v16z" />
          </svg>
          <Mascot size={112} />
        </div>
        <h2>{rich(t('handle.title'))}</h2>
        <p className="hs-lead">{rich(t('handle.lead'))}</p>
        <HandleInput value={handle} onChange={v => { setHandle(v); setError(null); }} invalid={!!error} />
        {error && <p className="error hs-error" role="alert">{error}</p>}
        <p className="hs-note"><Lock size={13} aria-hidden /> {t('handle.note')}</p>
        <button className="btn block hs-go" disabled={busy || handle.trim().length < 2}>
          <WandSparkles size={19} aria-hidden /> {busy ? t('handle.busy') : t('handle.go')} <ChevronRight size={19} aria-hidden />
        </button>
      </form>
    </Sheet>
  );
}
