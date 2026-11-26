'use client';
// 내 정보 "구독": free vs paid, subscribe in the Android app (Google Play), manage link. Alert-limit errors link here (/me#plan).
import { useEffect, useState } from 'react';
import type { Me } from '@/lib/alerts-client.ts';
import { isNativeApp } from '@/lib/native.ts';
import { PAID_REGULAR, LIMITS, ROUTINE_SETS } from '@/lib/plan.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Key, Vars } from '@/lib/i18n/index.ts';

const PERKS: [Key, Vars?][] = [
  ['home.plan.perkRoutine', { n: ROUTINE_SETS.paid }],
  ['home.plan.perkRegular', { n: PAID_REGULAR }],
  ['home.plan.perkOnce', { n: LIMITS.paid.once }],
  ['home.plan.perkLast'],
  ['home.plan.perkNoAds'],
];

export default function PlanCard({ me, onChange }: { me: NonNullable<Me>; onChange: () => void }) {
  const [native, setNative] = useState(false);
  const [price, setPrice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const t = useT();
  const lang = useLang();

  useEffect(() => {
    const n = isNativeApp();
    setNative(n);
    if (n && me.plan !== 'paid') import('@/lib/native-billing.ts').then(b => b.subscriptionPrice()).then(setPrice).catch(() => null);
  }, [me.plan]);

  async function subscribe() {
    setBusy(true); setMsg(null);
    const { buySubscription } = await import('@/lib/native-billing.ts');
    const r = await buySubscription().catch(() => 'fail' as const);
    setBusy(false);
    if (r === 'ok') { setMsg(t('home.plan.thanks')); import('@/lib/native-ads.ts').then(a => a.hideBanner()); onChange(); }
    else if (r === 'fail') setMsg(t('home.plan.fail'));
  }

  async function manage() {
    const { SUBSCRIPTION_MANAGE_URL } = await import('@/lib/native-billing.ts');
    location.href = SUBSCRIPTION_MANAGE_URL;
  }

  if (me.plan === 'paid') {
    const until = me.planUntil ? new Date(me.planUntil).toLocaleDateString(lang, { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' }) : null;
    return (
      <div className="card" id="plan">
        <b>{t('home.plan.active')}</b>{until && <span className="muted"> · {t('home.plan.until', { d: until })}</span>}
        {native ? <button className="btn ghost block" style={{ marginTop: 12 }} onClick={manage}>{t('home.plan.manage')}</button>
          : <p className="muted" style={{ marginBottom: 0 }}>{t('home.plan.manageWeb')}</p>}
      </div>
    );
  }
  return (
    <div className="card" id="plan">
      <b>{t('home.plan.title')}</b>
      <p className="muted">{t('home.plan.free')}</p>
      <ul className="muted" style={{ margin: '0 0 12px', paddingLeft: 20 }}>{PERKS.map(([k, v]) => <li key={k}>{t(k, v)}</li>)}</ul>
      {msg && <p className="muted">{msg}</p>}
      {native
        ? <button className="btn block" onClick={subscribe} disabled={busy}>{busy ? t('home.plan.opening') : `${t('home.plan.subscribe')}${price ? ` · ${price}` : ''}`}</button>
        : <p className="muted" style={{ marginBottom: 0 }}>{t('home.plan.appOnly')}</p>}
    </div>
  );
}
