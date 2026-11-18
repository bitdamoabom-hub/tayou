'use client';
// 내 정보 "구독": free vs paid, subscribe in the Android app (Google Play), manage link. Alert-limit errors link here (/me#plan).
import { useEffect, useState } from 'react';
import type { Me } from '@/lib/alerts-client.ts';
import { isNativeApp } from '@/lib/native.ts';
import { PAID_REGULAR, LIMITS, ROUTINE_SETS } from '@/lib/plan.ts';

const PERKS = [
  `출퇴근 루틴 ${ROUTINE_SETS.paid}세트 · 나갈 때 알려 드려요`,
  `기본 도착 알림 버스·지하철 합쳐서 ${PAID_REGULAR}개`,
  `한 번만 알림 ${LIMITS.paid.once}개 · "놓쳤어요, 다음 차도 알려줘"`,
  '막차 알림',
  '광고 없음',
];

export default function PlanCard({ me, onChange }: { me: NonNullable<Me>; onChange: () => void }) {
  const [native, setNative] = useState(false);
  const [price, setPrice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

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
    if (r === 'ok') { setMsg('구독했어요. 고마워요!'); import('@/lib/native-ads.ts').then(a => a.hideBanner()); onChange(); }
    else if (r === 'fail') setMsg('구독하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  async function manage() {
    const { SUBSCRIPTION_MANAGE_URL } = await import('@/lib/native-billing.ts');
    location.href = SUBSCRIPTION_MANAGE_URL;
  }

  if (me.plan === 'paid') {
    const until = me.planUntil ? new Date(me.planUntil).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' }) : null;
    return (
      <div className="card" id="plan">
        <b>구독 중</b>{until && <span className="muted"> · {until}까지 (자동 갱신)</span>}
        {native ? <button className="btn ghost block" style={{ marginTop: 12 }} onClick={manage}>구독 관리</button>
          : <p className="muted" style={{ marginBottom: 0 }}>구독 관리는 안드로이드 앱이나 Play 스토어에서 할 수 있어요.</p>}
      </div>
    );
  }
  return (
    <div className="card" id="plan">
      <b>알림 더 쓰기 · 광고 없애기</b>
      <p className="muted">무료는 버스·지하철 정기 도착 알림이 각 1개예요. 구독하면:</p>
      <ul className="muted" style={{ margin: '0 0 12px', paddingLeft: 20 }}>{PERKS.map(p => <li key={p}>{p}</li>)}</ul>
      {msg && <p className="muted">{msg}</p>}
      {native
        ? <button className="btn block" onClick={subscribe} disabled={busy}>{busy ? '여는 중…' : `월 구독하기${price ? ` · ${price}` : ''}`}</button>
        : <p className="muted" style={{ marginBottom: 0 }}>구독은 안드로이드 앱에서 할 수 있어요.</p>}
    </div>
  );
}
