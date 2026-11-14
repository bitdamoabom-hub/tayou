'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Station } from './StationSheet.tsx';
import { addFavorites, useFavorites } from '@/lib/favorites.ts';
import { distM, formatDist, type LatLng } from '@/lib/geo.ts';

/** First run only. Re-shown from 내 정보 > 사용법 다시 보기 (which clears the key). */
export const ONBOARDED_KEY = 'tayou.onboarded';

type Step = 'intro' | 'location' | 'push' | 'ios' | 'favorites';

function stepsForDevice(): Step[] {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  // The home-screen app has its own storage, so it lands here again: only the step that needs it (push works only there).
  if (ios && standalone) return ['push'];
  // iPhone Safari can't do push at all: show how to add it to the home screen instead.
  return ios ? ['intro', 'location', 'ios', 'favorites'] : ['intro', 'location', 'push', 'favorites'];
}

const seen = () => { try { return localStorage.getItem(ONBOARDED_KEY) === '1'; } catch { return true; } };

export default function Onboarding() {
  const router = useRouter();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [i, setI] = useState(0);
  const [welcome, setWelcome] = useState(false);
  const [pos, setPos] = useState<LatLng | null>(null);
  const hasFavs = !!useFavorites()?.length;

  useEffect(() => { if (!seen()) setSteps(stepsForDevice()); }, []);

  if (welcome) return (
    <div className="welcome-back" role="dialog" aria-label="준비 완료">
      <div className="welcome-card">
        <div className="big">🎉</div>
        <h3>준비 끝!</h3>
        {hasFavs ? <>
          <p>즐겨찾기한 정류장의 버스가 홈에 실시간으로 떠요.<br />버스를 눌러 알림을 만들 수 있어요.</p>
          <button className="btn block" onClick={() => { setWelcome(false); router.push('/'); }}>홈으로</button>
        </> : <>
          <p>지도에서 자주 타는 정류장을 찾아<br /><b>☆ 즐겨찾기</b>로 저장해 보세요.</p>
          <button className="btn block" onClick={() => { setWelcome(false); router.push('/map'); }}>지도에서 정류장 찾기</button>
        </>}
      </div>
    </div>
  );
  if (!steps) return null;

  const step = steps[i];
  const finish = () => {
    try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch { /* shows again next visit */ }
    setSteps(null);
    if (step !== 'push' || steps.length > 1) setWelcome(true);
  };
  const next = () => (i + 1 < steps.length ? setI(i + 1) : finish());

  return (
    <div className="onb" role="dialog" aria-label="tayou 시작하기">
      {step !== 'intro' && <button className="skip" onClick={finish}>건너뛰기</button>}
      {steps.length > 1 && <div className="dots" aria-hidden>{steps.map((s, k) => <i key={s} className={k === i ? 'on' : ''} />)}</div>}
      {step === 'intro' && <Intro onNext={next} />}
      {step === 'location' && <Location onNext={next} onPos={setPos} />}
      {step === 'push' && <Push onNext={next} />}
      {step === 'ios' && <Ios onNext={next} />}
      {step === 'favorites' && <Favorites pos={pos} onNext={next} />}
    </div>
  );
}

function Intro({ onNext }: { onNext: () => void }) {
  return (
    <>
      <h2>버스가 <em>3정거장 전</em>에 오면<br />먼저 알려드려요</h2>
      <p className="desc">정류장에서 기다리지 말고, 알림 오면 나가세요.</p>
      <div className="art">
        <div className="stopline" aria-hidden>
          <span className="bus">🚌</span>
          {[0, 25, 50, 75, 100].map(x => <span key={x} className={`st${x === 100 ? ' me' : ''}`} style={{ left: `${x}%` }} />)}
          <span className="lbl">내 정류장</span>
        </div>
      </div>
      <button className="btn block" onClick={onNext}>시작하기</button>
    </>
  );
}

function Location({ onNext, onPos }: { onNext: () => void; onPos: (p: LatLng) => void }) {
  const [busy, setBusy] = useState(false);
  const ask = () => {
    if (!navigator.geolocation) return onNext();
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      p => { onPos({ lat: p.coords.latitude, lng: p.coords.longitude }); onNext(); },
      () => onNext(),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };
  return (
    <>
      <h2>내 주변 정류장을<br /><em>바로</em> 찾아드릴게요</h2>
      <p className="desc">위치는 정류장을 찾을 때만 쓰고 저장하지 않아요.</p>
      <div className="art"><div className="glow" aria-hidden>📍</div></div>
      <button className="btn block" onClick={ask} disabled={busy}>{busy ? '위치 확인 중…' : '위치 허용하기'}</button>
      <div className="later"><button className="link-btn" onClick={onNext}>나중에 할게요</button></div>
    </>
  );
}

function Push({ onNext }: { onNext: () => void }) {
  // Only the OS permission here: the subscription is saved once the user logs in (PushButton picks up a granted permission).
  const ask = async () => {
    if ('Notification' in window) await Notification.requestPermission().catch(() => null);
    onNext();
  };
  return (
    <>
      <h2>잠금화면으로<br /><em>바로</em> 알려드려요</h2>
      <p className="desc">휴대폰을 안 보고 있어도 알림이 떠요.</p>
      <div className="art">
        <div className="lock-preview" aria-hidden>
          <div className="clock"><b>7:42</b>평일 아침</div>
          <div className="noti">
            <img className="ic" src="/icon.svg" alt="" />
            <div><b>tayou · 지금</b><p>🚌 441번이 곧 3정거장 전이에요<br />찬우물 · 약 4분 후</p></div>
          </div>
        </div>
      </div>
      <button className="btn block" onClick={ask}>알림 허용하기</button>
      <div className="later"><button className="link-btn" onClick={onNext}>나중에 할게요</button></div>
    </>
  );
}

function Ios({ onNext }: { onNext: () => void }) {
  return (
    <>
      <h2>아이폰은 <em>홈 화면에 추가</em>해야<br />알림이 와요</h2>
      <p className="desc">애플 정책이라 한 번만 해주시면 돼요. (iOS 16.4 이상)</p>
      <div className="art">
        <div className="ios-steps">
          <div><span className="n">1</span><span>Safari 아래 <b>공유 버튼</b> 누르기</span></div>
          <div><span className="n">2</span><span><b>홈 화면에 추가</b> 누르기</span></div>
          <div><span className="n">3</span><span>홈 화면의 <b>tayou</b>로 열기</span></div>
        </div>
      </div>
      <button className="btn block" onClick={onNext}>알겠어요</button>
    </>
  );
}

function Favorites({ pos, onNext }: { pos: LatLng | null; onNext: () => void }) {
  const [stops, setStops] = useState<Station[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!pos) return setStops([]);
    fetch(`/api/stations?near=${pos.lng},${pos.lat}&r=1000`).then(r => r.json())
      .then(d => setStops((d.stations ?? []).slice(0, 10)), () => setStops([]));
  }, [pos]);

  const key = (s: Station) => `${s.region}:${s.id}`;
  const toggle = (s: Station) => setPicked(p => { const n = new Set(p); n.has(key(s)) ? n.delete(key(s)) : n.add(key(s)); return n; });
  const save = () => { addFavorites((stops ?? []).filter(s => picked.has(key(s)))); onNext(); };

  return (
    <>
      <h2>자주 타는 정류장을<br />골라주세요</h2>
      <p className="desc">{pos ? '내 위치 1km 안, 가까운 순이에요.' : '위치를 몰라서 목록이 없어요. 나중에 지도에서 ☆를 눌러 추가할 수 있어요.'}</p>
      <div className="stop-grid">
        {stops === null && <p className="muted">주변 정류장을 찾는 중…</p>}
        {stops?.map(s => (
          <button key={key(s)} aria-pressed={picked.has(key(s))} onClick={() => toggle(s)}>
            <b>{s.name}</b>
            <span>{pos ? formatDist(distM(pos, s)) : ''}{s.mobile_no?.trim() ? ` · ${s.mobile_no.trim()}` : ''}</span>
          </button>
        ))}
      </div>
      <button className="btn block" onClick={save} style={{ marginTop: 14 }}>{picked.size ? `${picked.size}개 담기` : '다음'}</button>
    </>
  );
}
