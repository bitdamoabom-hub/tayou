'use client';
// + 올리기: 카카오 장소 검색으로 가게를 고르고 (없으면 지도에 직접 찍기), 이미 올라온 집이면 거기에 내 추천을 얹는다.
// Spec: docs/superpowers/specs/2026-12-02-hidden-gems-pivot-design.md (가게 올리기).
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, MapPinned, ChevronLeft } from 'lucide-react';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { devPos, type LatLng } from '@/lib/geo.ts';
import { KAKAO_KEY, loadKakao } from '@/lib/kakao.ts';
import { loadNaver, NAVER_KEY } from '@/lib/naver.ts';
import type { HiddenGemPick, NewShop, RecInput } from '@/lib/food-tier.ts';
import type { Place } from '@/lib/attractions.ts';
import LocationPicker, { type Picked } from './LocationPicker.tsx';
import RecForm from './RecForm.tsx';

type Target = { kind: 'old'; pick: HiddenGemPick } | { kind: 'new'; shop: NewShop };
type Step = 'search' | 'manual' | 'similar' | 'rec';

export default function AddShop() {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const [step, setStep] = useState<Step>('search');
  const [me, setMe] = useState<LatLng | null>(null);
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [similar, setSimilar] = useState<HiddenGemPick[]>([]);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [name, setName] = useState('');
  const [naver, setNaver] = useState<any | false | null>(null);
  const [kakao, setKakao] = useState<any | false | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const dev = devPos();
    if (dev) return setMe(dev);
    navigator.geolocation?.getCurrentPosition(p => setMe({ lat: p.coords.latitude, lng: p.coords.longitude }), () => {}, { timeout: 8000 });
  }, []);
  useEffect(() => { // map SDKs only for 지도에 직접 찍기
    if (step !== 'manual' || naver !== null) return;
    if (NAVER_KEY) loadNaver(NAVER_KEY, lang).then(setNaver, () => setNaver(false)); else setNaver(false);
    if (KAKAO_KEY) loadKakao(KAKAO_KEY).then(setKakao, () => setKakao(false)); else setKakao(false);
  }, [step, naver, lang]);

  const search = async () => {
    const s = q.trim();
    if (!s) return;
    setSearching(true);
    const qs = new URLSearchParams({ q: s, lang });
    if (me) qs.set('near', `${me.lng},${me.lat}`);
    const r = await fetch(`/api/places?${qs}`).then(x => x.ok ? x.json() : null).catch(() => null);
    setPlaces(((r?.places ?? []) as Place[]).filter(p => /^\d+$/.test(p.id))); // Kakao places only: their id is a number
    setSearching(false);
  };

  const choose = async (p: Place) => {
    setErr(null);
    const r = await fetch(`/api/picks?kakao=${p.id}`).then(x => x.ok ? x.json() : null).catch(() => null);
    setTarget(r?.pick ? { kind: 'old', pick: r.pick } : { kind: 'new', shop: { kakaoId: p.id, name: p.name, address: p.addr, category: p.cat, lat: p.lat, lng: p.lng } });
    setStep('rec');
  };

  const manualNext = async () => {
    if (!picked || !name.trim()) return;
    const shop: NewShop = { kakaoId: null, name: name.trim(), address: picked.spot, category: '', lat: picked.at.lat, lng: picked.at.lng };
    setTarget({ kind: 'new', shop });
    const qs = new URLSearchParams({ at: `${shop.lng},${shop.lat}`, name: shop.name });
    const r = await fetch(`/api/picks/similar?${qs}`).then(x => x.ok ? x.json() : null).catch(() => null);
    const list = (r?.picks ?? []) as HiddenGemPick[];
    setSimilar(list);
    setStep(list.length ? 'similar' : 'rec');
  };

  const save = async (rec: RecInput) => {
    if (!target) return;
    setBusy(true); setErr(null);
    const r = target.kind === 'old'
      ? await fetch(`/api/picks/${target.pick.id}/vote`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rec) }).catch(() => null)
      : await fetch('/api/picks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ shop: target.shop, rec }) }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('add.loginNeed');
    if (r?.status === 429) return setErr(t('add.dailyLimit'));
    if (!r?.ok) return setErr(t('add.fail'));
    const id = target.kind === 'old' ? target.pick.id : (await r.json()).pick?.id;
    router.push(id ? `/map?open=${id}` : '/map');
  };

  const back = () => { setErr(null); setStep(step === 'rec' && target?.kind === 'new' && !target.shop.kakaoId ? 'manual' : step === 'similar' ? 'manual' : 'search'); };
  const shopName = target?.kind === 'old' ? target.pick.name : target?.shop.name;
  const shopAddr = target?.kind === 'old' ? target.pick.address : target?.shop.address;

  return (
    <div className="page add-shop">
      <h1>{step !== 'search' && <button className="add-back" onClick={back} aria-label={t('add.back')}><ChevronLeft size={22} aria-hidden /></button>}{t('add.title')}</h1>

      {step === 'search' && (
        <>
          <form className="add-search" onSubmit={e => { e.preventDefault(); search(); }}>
            <input aria-label={t('add.search')} className="rp-input" value={q} onChange={e => setQ(e.target.value)} maxLength={50} placeholder={t('add.searchPh')} enterKeyHint="search" />
            <button className="btn" disabled={!q.trim() || searching} aria-label={t('add.search')}><Search size={18} aria-hidden /></button>
          </form>
          {searching && <p className="muted">{t('add.searching')}</p>}
          {places && !searching && (places.length ? (
            <ul className="add-list">
              {places.map(p => (
                <li key={p.id}><button onClick={() => choose(p)}><b>{p.name}</b><span className="muted">{[p.cat, p.addr].filter(Boolean).join(' · ')}</span></button></li>
              ))}
            </ul>
          ) : <p className="muted">{t('add.noResult')}</p>)}
          <button className="btn ghost block add-manual" onClick={() => setStep('manual')}><MapPinned size={18} aria-hidden /> {t('add.manual')}</button>
        </>
      )}

      {step === 'manual' && (
        <section className="ws-card">
          {naver !== null && kakao !== null && <LocationPicker naver={naver} kakao={kakao} start={picked?.at ?? me} onPick={setPicked} />}
          <div className="ws-field add-name">
            <label htmlFor="add-name"><span>{t('add.manualName')}</span></label>
            <input id="add-name" className="rp-input" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
          </div>
          <button className="btn block" disabled={!picked || !name.trim()} onClick={manualNext}>{t('add.next')}</button>
        </section>
      )}

      {step === 'similar' && (
        <>
          <p className="add-q">{t('add.similar')}</p>
          <ul className="add-list">
            {similar.map(p => (
              <li key={p.id}><button onClick={() => { setTarget({ kind: 'old', pick: p }); setStep('rec'); }}>
                <b>{p.name}</b><span className="muted">{t('add.already', { n: p.trust })}</span>
              </button></li>
            ))}
          </ul>
          <button className="btn ghost block" onClick={() => setStep('rec')}>{t('add.similarNone')}</button>
        </>
      )}

      {step === 'rec' && target && (
        <>
          <div className="add-shop-h">
            <b>{shopName}</b>
            {shopAddr && <span className="muted">{shopAddr}</span>}
            <span className="add-tag">{target.kind === 'old' ? `${t('add.already', { n: target.pick.trust })} · ${t('add.alreadyBtn')}` : t('add.newShop')}</span>
          </div>
          <RecForm initial={target.kind === 'old' ? target.pick.myRec : null} busy={busy} onSubmit={save} />
          {err && <p className="add-err" role="alert">{err}</p>}
        </>
      )}
    </div>
  );
}
