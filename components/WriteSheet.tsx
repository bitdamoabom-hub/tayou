'use client';
// ✏️ 글쓰기, 5 steps: kind → where (map pin, or one of 내 장소) → photos (2, optional) → title·text → preview and post.
// Map reports (SPOTS) need a map location; other kinds pick a place as before and may add one. Posted under my 닉네임.
// Step 1 (user's design, 11-23; mockup docs/design/write-step1.html): [지도에 제보하기] → the report kinds list, 동네 이야기 chips,
// and shortcuts straight to 유기동물·승하차 불편·정류장 문제.
// Spec: docs/superpowers/specs/2026-11-20-map-report-design.md (and 2026-11-19-community-plan.md §3).
import { useEffect, useState } from 'react';
import { CATEGORIES, kindLabel, POST_MAX, SPOTS, TITLE_MAX, type MyPlace } from '@/lib/community.ts';
import { useCommunityMe } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { shrinkPhoto } from '@/lib/photo-client.ts';
import type { LatLng } from '@/lib/geo.ts';
import Sheet from './Sheet.tsx';
import LocationPicker, { type Picked } from './LocationPicker.tsx';
import { CAT_ICON } from './PostList.tsx';
import { track } from '@/lib/track.ts';
import type { Key, Tr } from '@/lib/i18n/index.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { Bus, Car, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock, Heart, ImagePlus, Info, Landmark, MapPin, MapPinned, Megaphone,
  MessageCircleMore, PenLine, Send, ShieldCheck, ShoppingBag, Smile, TrainFront, TriangleAlert, UserRound, Utensils, X, type LucideIcon } from 'lucide-react';

const PlaceIcon = ({ mode }: { mode: MyPlace['mode'] }) => (mode === 'bus' ? <Bus size={14} aria-hidden /> : mode === 'dong' ? <MapPin size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />);
// each step's hero title (the highlighted part in <em>) and the line under it (step 1's depends on the map)
const HERO: Key[] = ['town.ws.hero0', 'town.ws.hero1', 'town.ws.hero2', 'town.ws.hero3', 'town.ws.hero4'];
const SUB: Key[] = ['town.ws.sub0', 'town.ws.subPlace', 'town.ws.sub2', 'town.ws.sub3', 'town.ws.sub4'];
const MAX_PHOTOS = 2, MAX_BYTES = 600 * 1024;
// 동네 이야기 chips (design icons), the report kinds' line under the name, and the shortcuts under the chips
const STORY_ICON: Record<string, LucideIcon> = { food: Utensils, life: ShoppingBag, daily: Heart, question: CircleHelp, news: Smile };
const spotSub = (k: string) => `town.ws.spotSub.${k}` as Key;
const QUICK: [string, LucideIcon][] = [['animal', TriangleAlert], ['boarding', Car], ['stop_issue', ShieldCheck]]; // line: town.ws.quick.<k>
const pinFor = (h: number, t: Tr) => (h % 24 ? t('town.ws.hours', { n: h }) : t('town.ws.days', { n: h / 24 }));
type Shot = { blob: Blob; w: number; h: number; url: string };

/** board: 문의·건의 on 타유 운영 (places = [that board]) — starts at 사진, a 질문, no kind or location steps. */
type Props = { places: MyPlace[]; place?: string | null; category?: string; naver?: any | false; kakao?: any | false; me?: LatLng | null; board?: boolean;
  onClose: () => void; onSaved: (id: number) => void };

export default function WriteSheet({ places, place, category, naver = false, kakao = false, me: myPos = null, board = false, onClose, onSaved }: Props) {
  const t = useT();
  useStopNames();
  const { me, reload } = useCommunityMe();
  const first = board ? 2 : 0; // the board skips 무엇을 and 어디예요
  const [step, setStep] = useState(first);
  const [key, setKey] = useState(place ?? places[0]?.key ?? '');
  const [cat, setCat] = useState(board ? 'question' : category && CATEGORIES[category] ? category : ''); // '' = not picked yet
  const [spotList, setSpotList] = useState(false); // step 1 showing the 지도에 제보하기 kinds
  const [storyOpen, setStoryOpen] = useState(true);
  const [useMap, setUseMap] = useState(false); // a non-report kind with a map location too
  const [picked, setPicked] = useState<Picked | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [walkMin, setWalkMin] = useState('');
  const [handle, setHandle] = useState<string | null>(null); // non-null = editing my 닉네임
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spot = !!SPOTS[cat], withMap = spot || useMap;
  const p = places.find(x => x.key === key);
  // a map report lives under the 동네 it is in; without one (no Kakao), under the place picked below
  const where = spot ? (picked?.dong ? { key: picked.dong.key, name: picked.dong.name } : p ? { key: p.key, name: p.name } : null)
    : p ? { key: p.key, name: p.name } : null;

  useEffect(() => () => shots.forEach(s => URL.revokeObjectURL(s.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveHandle() {
    const r = await fetch('/api/community/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return setError(d?.error ?? t('town.ws.handleFail'));
    setHandle(null); setError(null); reload();
  }

  async function addPhotos(files: FileList | null) {
    setError(null);
    for (const f of [...(files ?? [])].slice(0, MAX_PHOTOS - shots.length)) {
      const s = await shrinkPhoto(f).catch(() => null);
      if (!s) { setError(t('town.ws.photoBad')); continue; }
      if (s.blob.size > MAX_BYTES) { setError(t('town.ws.photoBig')); continue; }
      setShots(x => x.length < MAX_PHOTOS ? [...x, { ...s, url: URL.createObjectURL(s.blob) }] : x);
    }
  }
  function dropPhoto(i: number) {
    URL.revokeObjectURL(shots[i].url);
    setShots(x => x.filter((_, j) => j !== i));
  }

  function check(n: number): string | null { // what keeps step n from moving on
    if (n === 0 && !cat) return t(spotList ? 'town.ws.needSpotKind' : 'town.ws.needKind');
    if (n === 1) {
      if (withMap && !picked) return t(naver || kakao ? 'town.ws.needPin' : 'town.ws.needHere');
      if (!where) return t(spot ? 'town.ws.needWhereSpot' : 'town.ws.needWhere');
    }
    if (n === 3 && !title.trim()) return t('town.ws.needTitle');
    return null;
  }
  function next() {
    const e = check(step);
    setError(e);
    if (!e) setStep(step + 1);
  }

  async function send() {
    if (!where) return setError(t('town.ws.needWhere'));
    setBusy(true); setError(null);
    const f = new FormData();
    f.set('data', JSON.stringify({ place: where.key, placeName: where.name, category: cat, title, body,
      at: withMap && picked ? picked.at : null, spot: withMap && picked ? picked.spot : null,
      walkMin: walkMin === '' ? null : Number(walkMin) }));
    shots.forEach((s, i) => { f.set(`photo${i}`, s.blob, `photo${i}.jpg`); f.set(`w${i}`, String(s.w)); f.set(`h${i}`, String(s.h)); });
    const r = await fetch('/api/community/posts', { method: 'POST', body: f }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('login.why.post');
    const d = await r?.json().catch(() => null);
    if (r?.ok) { track('post_create', { category: cat, photos: shots.length, map: !!(withMap && picked) }); buzz(); reload(); return onSaved(d.id); }
    setError(d?.error ?? t('town.ws.postFail'));
  }

  const area = places.find(x => x.mode === 'dong')?.name;
  const KindIcon = CAT_ICON[cat];
  const last = HERO.length - 1;
  const sub = t(step === 1 ? (withMap ? 'town.ws.subMap' : 'town.ws.subPlace') : step === 0 && spotList ? 'town.ws.subSpot' : SUB[step]);
  const hero = t(step === 0 && spotList ? 'town.ws.heroSpot' : HERO[step]);
  const official = t('town.ws.official').split('{link}'); // the 안전신문고 link sits inside the sentence
  const go = (k: string) => { setCat(k); setError(null); setStep(1); }; // a shortcut: straight to 어디예요

  const placeChooser = (
    places.length ? (
      <div className="ws-chips">
        {places.map(x => <button key={x.key} className="ws-chip" aria-pressed={key === x.key} onClick={() => setKey(x.key)}><PlaceIcon mode={x.mode} /> {stopLabel(x.name)}</button>)}
      </div>
    ) : <p className="ws-empty">{t('town.ws.noPlaces')}</p>
  );

  return (
    <Sheet label={t('town.write')} full onClose={onClose}>
      <div className="ws-hero">
        {step === 0 ? area && <span className="ws-area"><MapPin size={13} aria-hidden /> {area}</span> : (
          <>
            <div className="ws-hero-top">
              <span className="ws-area"><span className={`ws-ic xs ${cat}`}><KindIcon size={11} aria-hidden /></span> {board ? t('town.ws.boardTag') : kindLabel(cat, t)}</span>
              <span className="ws-step" aria-label={t('town.ws.stepOf', { total: HERO.length - first, n: step - first + 1 })}><b>{step - first + 1}</b>/{HERO.length - first}</span>
            </div>
            <div className="ws-prog" aria-hidden>{HERO.slice(first).map((_, i) => <i key={i} data-on={i + first <= step || undefined} />)}</div>
          </>
        )}
        <h2>{rich(hero)}</h2>
        <p>{sub}</p>
      </div>

      {step === 0 && !spotList && (
        <div className="wk">
          <button className="wk-row" onClick={() => { setSpotList(true); setError(null); if (!SPOTS[cat]) setCat(''); }}>
            <span className="wk-ic"><Megaphone size={26} aria-hidden /></span>
            <span className="grow"><b>{t('town.ws.spotRow')}</b><small>{t('town.ws.spotRowSub')}</small></span>
            <ChevronRight size={20} aria-hidden />
          </button>
          <section className="wk-story">
            <button className="wk-story-h" aria-expanded={storyOpen} onClick={() => setStoryOpen(!storyOpen)}>
              <span className="wk-ic round"><MessageCircleMore size={26} aria-hidden /></span>
              <span className="grow"><b>{t('town.ws.storyRow')}</b><span className="wk-badge">{t('town.ws.catCount', { n: Object.keys(CATEGORIES).length })}</span>
                <small>{t('town.ws.storySub')}</small></span>
              <ChevronDown size={20} className="wk-fold" aria-hidden />
            </button>
            {storyOpen && (
              <div className="wk-chips">
                {Object.keys(CATEGORIES).map(k => {
                  const Icon = STORY_ICON[k];
                  return <button key={k} className={`wk-chip ${k}`} aria-pressed={cat === k} onClick={() => { setCat(k); setError(null); }}><Icon size={19} aria-hidden /> {kindLabel(k, t)}</button>;
                })}
              </div>
            )}
          </section>
          {QUICK.map(([k, Icon]) => (
            <button key={k} className="wk-row" onClick={() => go(k)}>
              <span className="wk-ic plain"><Icon size={28} aria-hidden /></span>
              <span className="grow"><b>{kindLabel(k, t)}</b><small>{t(`town.ws.quick.${k}` as Key)}</small></span>
              <ChevronRight size={20} aria-hidden />
            </button>
          ))}
        </div>
      )}

      {step === 0 && spotList && (
        <div className="wk">
          <button className="wk-back" onClick={() => { setSpotList(false); setError(null); }}><ChevronLeft size={16} aria-hidden /> {t('town.ws.backKinds')}</button>
          {Object.keys(SPOTS).map(k => {
            const Icon = CAT_ICON[k];
            return (
              <button key={k} className="wk-spot" aria-pressed={cat === k} onClick={() => { setCat(k); setError(null); }}>
                <span className={`ws-ic ${k}`}><Icon size={20} aria-hidden /></span>
                <span className="grow"><b>{kindLabel(k, t)}</b><small>{t(spotSub(k))}</small></span>
                <span className="wk-ttl">{pinFor(SPOTS[k].hours, t)}</span>
                <span className="wk-radio" aria-hidden />
              </button>
            );
          })}
        </div>
      )}

      {step === 1 && (
        <>
          {withMap && (
            <section className="ws-card">
              <div className="ws-card-h"><MapPinned size={16} aria-hidden /> <b>{t('town.ws.mapCard')}</b></div>
              <LocationPicker naver={naver} kakao={kakao} start={picked?.at ?? myPos} onPick={setPicked} />
            </section>
          )}
          {(!spot || (!naver && !kakao) || (picked && !picked.dong)) && (
            <section className="ws-card">
              <div className="ws-card-h"><MapPin size={16} aria-hidden /> <b>{t(spot ? 'town.ws.whereSpot' : 'town.ws.where')}</b></div>
              {placeChooser}
            </section>
          )}
          {!spot && (
            <button className="ws-free" onClick={() => { setUseMap(!useMap); setPicked(null); }}>
              <span className="ws-ic locate"><MapPinned size={18} aria-hidden /></span>
              <span className="grow">
                <b>{t(useMap ? 'town.ws.mapOff' : 'town.ws.mapOn')}</b>
                <small>{t(useMap ? 'town.ws.mapOffSub' : 'town.ws.mapOnSub')}</small>
              </span>
              {useMap ? <X size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
            </button>
          )}
        </>
      )}

      {step === 2 && (
        <>
          <section className="ws-card">
            <div className="ws-card-h"><ImagePlus size={16} aria-hidden /> <b>{t('town.ws.photos')}</b><span className="ws-badge">{t('town.ws.photoCount', { n: shots.length, max: MAX_PHOTOS })}</span></div>
            <div className="ws-photos">
              {shots.map((s, i) => (
                <div key={s.url} className="ws-shot">
                  <img src={s.url} alt={t('town.photo', { n: i + 1 })} />
                  <button onClick={() => dropPhoto(i)} aria-label={t('town.ws.photoDrop', { n: i + 1 })}><X size={14} aria-hidden /></button>
                </div>
              ))}
              {shots.length < MAX_PHOTOS && (
                <label className="ws-add"><span className="ws-ic photo"><ImagePlus size={18} aria-hidden /></span><b>{t('town.ws.photoAdd')}</b><small>{t('town.optional')}</small>
                  <input type="file" accept="image/*" multiple hidden onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} /></label>
              )}
            </div>
          </section>
          <div className="ws-tip"><ShieldCheck size={16} aria-hidden />
            <p>{rich(t('town.ws.photoTip'))}</p></div>
        </>
      )}

      {step === 3 && (
        <>
          {handle === null ? (
            <div className="ws-who">
              <span className="ws-av"><UserRound size={16} aria-hidden /></span>
              <span className="grow">{me?.handle ? rich(t('town.ws.asHandle', { handle: me.handle })) : t('town.ws.asAuto')}</span>
              {!me?.handle && <button className="link-btn" onClick={() => setHandle('')}>{t('handle.label')}</button>}
            </div>
          ) : (
            <section className="ws-card">
              <div className="ws-card-h"><UserRound size={16} aria-hidden /> <b>{t('handle.label')}</b><span className="ws-badge">{t('town.ws.handleOnce')}</span></div>
              <div className="cm-handle">
                <input className="rp-input" value={handle} onChange={e => setHandle(e.target.value)} maxLength={12} placeholder={t('town.ws.handlePh')} aria-label={t('handle.input')} />
                <button className="btn" onClick={saveHandle}>{t('town.save')}</button>
              </div>
            </section>
          )}
          <section className="ws-card">
            <div className="ws-field">
              <label htmlFor="cm-title"><span>{t('town.ws.title')}</span><small>{title.length}/{TITLE_MAX}</small></label>
              <input id="cm-title" className="rp-input" value={title} onChange={e => setTitle(e.target.value)} maxLength={TITLE_MAX}
                placeholder={board ? t('town.ws.titlePhBoard') : spot ? t('town.ws.titlePhSpot', { kind: kindLabel(cat, t) }) : t('town.ws.titlePh')} />
            </div>
            {cat === 'food' && (
              <div className="ws-field">
                <label htmlFor="cm-walk"><span>{t(p?.mode === 'dong' ? 'town.ws.walkDong' : 'town.ws.walkStop')}<i>{t('town.optional')}</i></span></label>
                <input id="cm-walk" className="rp-input" inputMode="numeric" value={walkMin} onChange={e => setWalkMin(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder={t('town.ws.walkPh')} />
              </div>
            )}
            <div className="ws-field">
              <label htmlFor="cm-body"><span>{t('town.ws.body')}<i>{t('town.optional')}</i></span><small>{body.length}/{POST_MAX}</small></label>
              <textarea id="cm-body" className="rp-input cm-text" value={body} onChange={e => setBody(e.target.value)} maxLength={POST_MAX}
                placeholder={t(board ? 'town.ws.bodyPhBoard' : spot ? 'town.ws.bodyPhSpot' : 'town.ws.bodyPh')} />
            </div>
          </section>
          <div className="ws-tip"><Info size={16} aria-hidden />
            <p>{t('town.ws.rulesTip')} <a href="/community-rules">{t('town.rules')}</a></p></div>
        </>
      )}

      {step === 4 && (
        <>
          <article className="ws-card ws-preview">
            <div className="ws-pv-kind"><span className={`ws-ic sm ${cat}`}><KindIcon size={13} aria-hidden /></span> <b>{kindLabel(cat, t)}</b> · {stopLabel(where?.name ?? '')}</div>
            <h3>{title}</h3>
            {withMap && picked && <div className="ws-pv-spot"><MapPin size={13} aria-hidden /> {picked.spot}</div>}
            {body && <p>{body}</p>}
            {shots.length > 0 && <div className="ws-photos">{shots.map((s, i) => <div key={s.url} className="ws-shot"><img src={s.url} alt={t('town.photo', { n: i + 1 })} /></div>)}</div>}
          </article>
          {spot && (
            <div className="ws-tip"><Clock size={16} aria-hidden />
              <p>{rich(t('town.ws.showFor', { time: pinFor(SPOTS[cat].hours, t) }))}</p></div>
          )}
          {SPOTS[cat]?.official && (
            <div className="ws-tip warn"><Landmark size={16} aria-hidden />
              <p>{official[0]}<a href="https://www.safetyreport.go.kr" target="_blank" rel="noopener noreferrer"><b>{t('town.ws.officialName')}</b></a>{official[1]}</p></div>
          )}
        </>
      )}

      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        {step > first && <button className="btn ghost ws-back" onClick={() => { setError(null); setStep(step - 1); }} style={{ flex: 1 }}><ChevronLeft size={16} aria-hidden /> {t('town.ws.prev')}</button>}
        {step < last
          ? <button className={`btn ws-go${step === 0 && !cat ? ' dim' : ''}`} onClick={next} style={{ flex: 2 }}>
              {step === 0 && (spotList ? <MapPin size={17} aria-hidden /> : <PenLine size={17} aria-hidden />)}
              {t(step === 0 && spotList ? 'town.ws.pickSpot' : step === 2 && !shots.length ? 'town.ws.noPhotoNext' : 'town.ws.next')} <ChevronRight size={16} aria-hidden /></button>
          : <button className="btn ws-go" onClick={send} disabled={busy} style={{ flex: 2 }}><Send size={16} aria-hidden /> {t(busy ? 'town.ws.posting' : 'town.post')}</button>}
      </div>
    </Sheet>
  );
}
