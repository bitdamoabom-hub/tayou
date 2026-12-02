'use client';
// 홈 = 시안 A "오늘 한 끼": 니즈 하나 고르면 지금 걸어갈 수 있는 집만, 가까운 순. 아래 판정 대기 띠 → 판정 카드 (시안 D).
// Spec: docs/superpowers/specs/2026-12-02-hidden-gems-pivot-design.md (홈 A).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown, Clock, MapPin, Plus } from 'lucide-react';
import Sheet from './Sheet.tsx';
import GemDetailSheet from './GemDetailSheet.tsx';
import JudgeDeck from './JudgeDeck.tsx';
import LocationPicker, { type Picked } from './LocationPicker.tsx';
import { defaultNeed, firstNeedWithShops, lunchLeftMin, NEEDS, type HiddenGemPick, type NeedId } from '@/lib/food-tier.ts';
import { devPos, type LatLng } from '@/lib/geo.ts';
import { KAKAO_KEY, loadKakao } from '@/lib/kakao.ts';
import { loadNaver, NAVER_KEY } from '@/lib/naver.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

type Row = HiddenGemPick & { walkMin: number | null };
const AVATARS = ['#E9A07F', '#7FA37A', '#8396C2', '#D9C27A']; // 시안 A: 인정한 사람 수만큼 (최대 4) 겹친 점
const SPLIT = '';
const boldN = (s: string, n: number) => { const [a, b = ''] = s.split(SPLIT); return <>{a}<b>{n}</b>{b}</>; };

export default function TodayMeal() {
  const t = useT();
  const lang = useLang();
  const [need, setNeed] = useState<NeedId>(() => defaultNeed(new Date()));
  const [auto, setAuto] = useState(true); // need still the time-based default: an empty list may move to a need that has shops
  const [lunch, setLunch] = useState<number | null>(null);
  const [at, setAt] = useState<LatLng | null | undefined>(undefined); // undefined = still locating
  const [place, setPlace] = useState<string | null>(null); // picked 동 name; null = my location
  const [rows, setRows] = useState<Row[] | null | false>(null);
  const [open, setOpen] = useState<HiddenGemPick | null>(null);
  const [judgeLeft, setJudgeLeft] = useState(0);
  const [deck, setDeck] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [sdk, setSdk] = useState<{ naver: any | false; kakao: any | false } | null>(null);
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    setLunch(lunchLeftMin(new Date())); // client clock only: the server's render time would go stale
    const dev = devPos();
    if (dev) return setAt(dev);
    if (!navigator.geolocation) return setAt(null);
    navigator.geolocation.getCurrentPosition(p => setAt({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setAt(null), { timeout: 8000 });
  }, []);

  useEffect(() => {
    if (at === undefined) return;
    setRows(null);
    const qs = new URLSearchParams({ need });
    if (at) qs.set('at', `${at.lng},${at.lat}`);
    let alive = true;
    fetch(`/api/picks?${qs}`).then(r => r.ok ? r.json() : Promise.reject())
      .then(async d => {
        if (!alive) return;
        if (auto && !d.picks.length) { // e.g. 11:30 with no 점심특선 shops yet: show a need that has some instead of an empty home
          setAuto(false);
          const all = await fetch(`/api/picks?${qs.toString().replace(/need=[^&]*&?/, '')}`).then(r => r.ok ? r.json() : null).catch(() => null);
          const next = all && firstNeedWithShops(all.picks);
          if (alive && next && next !== need) return setNeed(next);
        }
        setRows(d.picks);
      }, () => { if (alive) setRows(false); });
    return () => { alive = false; };
  }, [need, at, seq]);

  useEffect(() => {
    if (!at) return;
    fetch(`/api/picks/judge-queue?at=${at.lng},${at.lat}`).then(r => r.ok ? r.json() : null) // logged out → 401 → no strip
      .then(d => setJudgeLeft(d?.cards?.length ? d.left : 0), () => {});
  }, [at]);

  useEffect(() => { // map SDKs only for 동네 고르기
    if (!picking || sdk) return;
    Promise.all([
      NAVER_KEY ? loadNaver(NAVER_KEY, lang).catch(() => false) : false,
      KAKAO_KEY ? loadKakao(KAKAO_KEY).catch(() => false) : false,
    ]).then(([naver, kakao]) => setSdk({ naver, kakao }));
  }, [picking, sdk, lang]);

  const usePicked = () => {
    if (!picked) return;
    setAt(picked.at);
    setPlace(picked.dong?.name ?? picked.spot);
    setPicking(false);
  };
  const needLabel = t(`need.${need}`);

  return (
    <div className="page tm">
      <header className="tm-top">
        <button className="tm-where" onClick={() => setPicking(true)}>
          <MapPin size={17} aria-hidden />
          <span>{at === undefined ? t('today.locating') : place ? t('today.base', { place }) : at ? t('today.here') : t('today.pick')}</span>
          <ChevronDown size={14} aria-hidden />
        </button>
        {lunch !== null && <span className="tm-lunch"><Clock size={14} aria-hidden /> {t('today.lunchLeft', { n: lunch })}</span>}
      </header>

      <h1 className="tm-q">{t('today.q1')}<br />{t('today.q2')}</h1>
      <p className="tm-sub">{t('today.sub')}</p>

      <div className="tm-needs" role="group" aria-label={t('today.needs')}>
        {NEEDS.map(n => (
          <button key={n.id} aria-pressed={need === n.id} onClick={() => { setAuto(false); setNeed(n.id); }}>
            <b>{t(`need.${n.id}`)}</b><small>{t(`need.${n.id}.sub`)}</small>
          </button>
        ))}
      </div>

      <div className="tm-list-h">
        <h2>{need === 'lunch' ? t('today.lunchList') : t('today.list', { need: needLabel })}</h2>
        <Link href="/map">{t('today.mapLink')} <ArrowRight size={14} aria-hidden /></Link>
      </div>

      {rows === null ? <><div className="skeleton card-skel" /><div className="skeleton card-skel" /></> : rows === false ? (
        <div className="empty"><p>{t('today.fail')}</p><button className="btn ghost" onClick={() => setSeq(s => s + 1)}>{t('today.retry')}</button></div>
      ) : rows.length === 0 ? (
        <div className="empty"><p>{t('today.empty')}</p><Link className="btn tm-add" href="/add"><Plus size={16} aria-hidden /> {t('today.addFirst')}</Link></div>
      ) : (
        <ul className="tm-list">
          {rows.map(p => (
            <li key={p.id}>
              <button className="tm-card" onClick={() => setOpen(p)}>
                <div className="tm-card-h"><h3>{p.name}</h3>{p.walkMin !== null && <span>{t('today.walk', { n: p.walkMin })}</span>}</div>
                <div className="tm-tags">
                  {p.needs.map(id => <span key={id} className="tm-badge">{t(`need.${id}`)}</span>)}
                  {p.category && <span className="tm-cat">{p.category}</span>}
                </div>
                {p.trust > 0 && (
                  <p className="tm-trust">
                    <span className="tm-avs" aria-hidden>{AVATARS.slice(0, Math.min(p.trust, 4)).map(c => <i key={c} style={{ background: c }} />)}</span>
                    <span>{boldN(t('gem.trust', { n: SPLIT }), p.trust)}</span>
                    {p.againRate !== null && <><span className="tm-sep" aria-hidden>·</span><span>{t('gem.again', { n: p.againRate })}</span></>}
                  </p>
                )}
                {p.topMenu && <p className="tm-order"><b>{t('gem.order')}</b> <span>{p.topMenu}</span></p>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {judgeLeft > 0 && (
        <button className="tm-judge" onClick={() => setDeck(true)}>{t('judge.strip', { n: judgeLeft })} <ArrowRight size={15} aria-hidden /></button>
      )}

      {open && <GemDetailSheet pick={open} onClose={() => setOpen(null)} onUpdated={() => setSeq(s => s + 1)} />}
      {deck && <JudgeDeck at={at ?? null} onClose={() => setDeck(false)} onDone={setJudgeLeft} />}
      {picking && (
        <Sheet label={t('today.pick')} onClose={() => setPicking(false)}>
          {sdk ? <LocationPicker naver={sdk.naver} kakao={sdk.kakao} start={at ?? null} onPick={setPicked} /> : <div className="skeleton card-skel" />}
          <button className="btn block tm-use" disabled={!picked} onClick={usePicked}>{t('add.next')}</button>
        </Sheet>
      )}
    </div>
  );
}
