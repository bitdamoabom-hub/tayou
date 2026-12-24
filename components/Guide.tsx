'use client';
// 사용법 (내 정보 → 사용법): one trip as a route line, from finding a stop to getting home. Each stop of the line shows the real screen's
// parts moving with made-up times, and opens that screen. Button and alert words come from the dictionary, so they match the app.
import Link from 'next/link';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Accessibility, CalendarDays, ChevronLeft, ChevronRight, CircleHelp, Clock3, House, LogIn, Map as MapIcon, Megaphone, MessageSquare, Minus, Moon, Pin, Plus, Search, Smartphone, Star, type LucideIcon } from 'lucide-react';
import { loadMe } from '@/lib/alerts-client.ts';
import { busSpot, roadX, type BusWord } from '@/lib/bus-sign.ts';
import { etaBand, verdict } from '@/lib/eta.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';
import { installable } from '@/lib/install.ts';
import { isNativeApp } from '@/lib/native.ts';
import { titleOf } from '@/lib/notifications.ts';
import { stopFace } from '@/lib/stop-face.ts';
import { toneVars } from '@/lib/subway-sign.ts';
import { BusShape, PANEL } from './BusSign.tsx';
import { BigTime } from './SignParts.tsx';
import PushCard from './me/PushCard.tsx';
import SettingRow from './me/SettingRow.tsx';
import { minText, VERDICT } from './useDeparture.ts';

// the stops before mine; the first one's name would touch the panel's edge
const NAMES = [[], ['아가방', '빌딩'], ['역삼역', '4번출구'], ['강남역', '12번출구']];
const RIDE_NAMES = [[], ['신사동', '교회'], ['신사동', '고개'], ['신사역', '8번출구']];
const N = NAMES.length;

/** A step a second, round and round while on screen; `still` for people who asked for less motion. */
function useLoop(len: number, still: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setN(still);
    let id: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([e]) => { clearInterval(id); if (e.isIntersecting) id = setInterval(() => setN(x => x + 1), 1000); });
    io.observe(ref.current!);
    return () => { io.disconnect(); clearInterval(id); };
  }, [still]);
  return { ref, step: n % len, round: Math.floor(n / len) };
}

/** The bus screen's road with one bus on it. */
function Road({ names, me, rel, state, round }: { names: string[][]; me: string; rel: number; state: BusWord; round: number }) {
  const t = useT();
  const word = state && t(({ 진입: 'subway.sign.in', 도착: 'subway.sign.at', 출발: 'subway.sign.out' } as const)[state]);
  return (
    <div className="bs-road" aria-hidden="true">
      <i className="bs-rail" />
      {names.map((lines, i) => {
        const left = `${roadX(i - N, N)}%`;
        return <Fragment key={i}><i className="sw-dot" style={{ left }} /><span className="bs-nm" style={{ left }}>{lines[0]}{lines[1] && <><br />{lines[1]}</>}</span></Fragment>;
      })}
      <i className="sw-dot" style={{ left: `${roadX(1, N)}%` }} />
      <i className={`bs-mine${state === '도착' ? ' on' : ''}`} style={{ left: `${roadX(0, N)}%` }} />
      <span className="bs-nm me" style={{ left: `${roadX(0, N)}%` }}>{me}</span>
      <div key={round} className={`bs-bus sel${state === '도착' ? ' open' : ''}`} style={{ left: `${roadX(rel, N)}%` }}><BusShape />{word && <b className="sw-tag">{word}</b>}</div>
    </div>
  );
}

function PushMock({ title, body }: { title: string; body: string }) {
  return <div className="noti" key={body}><img className="ic" src="/icon.svg?v=2" alt="" /><div><b>{title}</b><p>{body}<br />강남역9번출구</p></div></div>;
}

function NearDemo() {
  const t = useT();
  return (
    <div className="gd-street" aria-hidden="true">
      <i className="gd-lane" /><i className="gd-zebra" />
      <div className="gd-pole far"><Face /><span><b>진흥아파트</b>래미안에스티지 방면<em>{t('home.near.across', { n: 1 })}</em></span></div>
      <div className="gd-pole near"><Face /><span><b>진흥아파트</b>서초푸르지오써밋 방면<em>{t('home.near.side')}</em></span></div>
      <span className="gd-me">{t('home.near.here')}</span>
    </div>
  );
}
const Face = () => <i className="gd-face" dangerouslySetInnerHTML={{ __html: stopFace(false) }} />;

const PER_STOP = 130, FIRST = 570, STEP = 26; // the demo's bus: seconds between stops, seconds away at the start, seconds a tick
const COMING = Math.ceil(FIRST / STEP), LEAVE_LEN = COMING + 5;
const judge = (eta: number, walk: number) => verdict(etaBand(eta, null)!, walk * 60, Math.ceil(eta / PER_STOP));

function LeaveDemo() {
  const t = useT();
  const [walk, setWalk] = useState(4);
  const { ref, step, round } = useLoop(LEAVE_LEN, 6);
  const eta = Math.max(0, FIRST - step * STEP), past = step - COMING - 2;
  const { rel, state } = busSpot(eta > 0 ? -eta / PER_STOP : Math.max(0, past * 0.35), 0);
  const first = judge(FIRST, walk), now = judge(eta, walk);
  // someone who left when told to is on the way: the words stay (the app does the same, lib/eta.ts keepGo)
  const v = (first.kind === 'relaxed' || first.kind === 'go') && now.kind !== 'relaxed' ? { ...now, kind: 'go' as const } : now;
  return (
    <div ref={ref}>
      <div className="sw-panel bs-panel" style={toneVars(PANEL.blue, 0.8) as CSSProperties}>
        <div className="bs-top" aria-hidden="true"><div><h3>740</h3><p>{t('bus.dir', { dir: '덕은동' })}</p></div><BigTime text={state === '도착' || state === '출발' ? t(state === '도착' ? 'subway.sign.at' : 'subway.sign.out') : minText(eta, t)} /></div>
        <Road names={NAMES} me={t('bus.view.mine')} rel={rel} state={state} round={round} />
        <div className={`bs-walk ${v.kind}`} aria-hidden="true"><span><b>{VERDICT[v.kind](v, t)}</b><small>{t('home.walk', { n: walk })}</small></span></div>
      </div>
      <div className="gd-walk">
        <span>정류장까지 걸음 시간</span>
        <button type="button" onClick={() => setWalk(walk - 1)} disabled={walk <= 1} aria-label="1분 줄이기"><Minus size={18} aria-hidden /></button>
        <output>{walk}분</output>
        <button type="button" onClick={() => setWalk(walk + 1)} disabled={walk >= 9} aria-label="1분 늘리기"><Plus size={18} aria-hidden /></button>
      </div>
    </div>
  );
}

function AlertDemo() {
  const t = useT();
  const [on, setOn] = useState(0);
  const kinds: { icon: LucideIcon; name: Key; when: string; title: string; body: string }[] = [
    { icon: Clock3, name: 'alerts.kind.once', when: '30분 동안 지켜보다가 한 번 울려요', title: titleOf('bus', 'once', false, '740번'), body: t('push.bus.leave', { route: '740', min: t('push.bus.min', { n: 8 }), seat: '' }) },
    { icon: CalendarDays, name: 'alerts.kind.daily', when: '출근길처럼 정한 요일과 시간마다 울려요', title: titleOf('bus', 'arrival', false, '740번'), body: t('push.bus.at', { route: '740', n: 3, detail: ` (${t('push.bus.min', { n: 5 })})` }) },
    { icon: Moon, name: 'alerts.kind.last', when: '그날 마지막 차가 오기 전에 울려요', title: titleOf('bus', 'last', false, '740번'), body: t('push.bus.last', { route: '740', min: t('push.bus.min', { n: 20 }) }) },
  ];
  return (
    <div className="gd-phone">
      <PushMock title={kinds[on].title} body={kinds[on].body} />
      <div role="radiogroup" aria-label="알림 종류">
        {kinds.map((k, i) => (
          <button key={k.name} type="button" role="radio" aria-checked={i === on} onClick={() => setOn(i)}>
            <k.icon size={18} strokeWidth={1.75} aria-hidden /><span><b>{t(k.name)}</b><small>{k.when}</small></span>
          </button>
        ))}
      </div>
    </div>
  );
}

// 충무로역 4호선, 동대문역사문화공원 쪽으로 가는 열차 (from /api/subway/fast, 2026-12-24)
const DOORS = [['엘리베이터', 8, 1], ['에스컬레이터', 5, 2], ['3호선 환승', 7, 1]] as const;
function DoorDemo() {
  const [on, setOn] = useState(0);
  const [what, car, door] = DOORS[on];
  return (
    <div className="sw-panel gd-train" style={toneVars('#00a5de') as CSSProperties}>
      <p>4호선 충무로역에서 내릴 때</p>
      <div className="gd-chips" role="radiogroup" aria-label="내려서 갈 곳">
        {DOORS.map(([name], i) => <button key={name} type="button" role="radio" aria-checked={i === on} onClick={() => setOn(i)}>{name}</button>)}
      </div>
      <strong aria-live="polite" aria-label={`${what}: ${car}번째 칸 ${door}번 문`}>{car}-{door}<small>{car}번째 칸 {door}번 문</small></strong>
      <div className="gd-cars" aria-hidden="true">
        {Array.from({ length: 10 }, (_, c) => (
          <span key={c} className={c + 1 === car ? 'on' : undefined}>{[1, 2, 3, 4].map(d => <i key={d} className={c + 1 === car && d === door ? 'on' : undefined} />)}<b>{c + 1}</b></span>
        ))}
      </div>
    </div>
  );
}

function RideDemo() {
  const t = useT();
  const { ref, step, round } = useLoop(15, 9);
  const at = Math.min(0, -4 + step * 0.4); // 10 ticks to the stop, then it stands there
  const told = at >= -1.2;
  return (
    <div ref={ref} className="sw-panel bs-panel gd-ride" style={toneVars(PANEL.green, 0.8) as CSSProperties} aria-hidden="true">
      <div className="gd-slot">{told ? <PushRide body={t('push.bride.next', { dest: '신사역4번출구', route: '4212' })} title={titleOf('bus', 'ride', false, '4212번')} /> : <p><b>4212번 타고 가는 중</b><br />휴대폰을 넣어 두어도 돼요</p>}</div>
      <Road names={RIDE_NAMES} me="내릴 곳" rel={at} state={at === 0 ? '도착' : null} round={round} />
    </div>
  );
}
const PushRide = ({ title, body }: { title: string; body: string }) => <div className="noti"><img className="ic" src="/icon.svg?v=2" alt="" /><div><b>{title}</b><p>{body}</p></div></div>;

function HomeDemo() {
  const t = useT();
  return (
    <div className="gd-ask" aria-hidden="true">
      <Search size={18} /><span>{t('home.near.ask')}</span><b><House size={17} />집으로</b>
    </div>
  );
}

function Stop({ title, children, demo, href, go }: { title: string; children: ReactNode; demo: ReactNode; href: string; go: string }) {
  return (
    <li className="gd-stop">
      <h2>{title}</h2>
      <p>{children}</p>
      {demo}
      <Link className="gd-go" href={href}>{go}<ChevronRight size={16} aria-hidden /></Link>
    </li>
  );
}

export default function Guide() {
  const t = useT();
  const [me, setMe] = useState<unknown>(undefined); // undefined = not known yet, null = signed out
  const [canInstall, setCanInstall] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { loadMe().then(setMe, () => {}); setCanInstall(installable(isNativeApp())); }, []);

  return (
    <div className="page sw gd">
      <header className="sw-hd">
        <Link className="sw-ib" href="/me" aria-label="내 정보로"><ChevronLeft size={22} aria-hidden /></Link>
        <h1>사용법</h1>
        <a className="gd-help" href="#no-alert"><CircleHelp size={16} aria-hidden />알림이 안 와요</a>
      </header>
      <p className="gd-lead">나가기 전부터 내릴 때까지, 순서대로 보여 드려요.</p>

      <ol className="gd-line">
        <li className="gd-run" aria-hidden="true"><i /></li>
        <Stop title="가까운 정류장과 역 찾기" demo={<NearDemo />} href="/" go="내 주변 보기">
          홈을 열면 주변 정류장과 역, 지금 오는 차가 바로 나와요. 길을 건너야 하는 정류장인지도 알려 드려요.
        </Stop>
        <Stop title="언제 나갈지 보기" demo={<LeaveDemo />} href="/buses" go="버스 정류장 화면 열기">
          정류장까지 걸음 시간을 정해 두면 나갈 때를 알려 드려요. 아래 시간을 바꿔 보세요.
        </Stop>
        <Stop title="기다리지 말고 알림 받기" demo={<AlertDemo />} href="/alerts" go="알림 만들기">
          버스나 열차를 고르고 <b>{t('subway.sign.getAlert')}</b>를 누르면 돼요. 이런 알림이 와요.
        </Stop>
        <Stop title="내리기 좋은 문에서 타기" demo={<DoorDemo />} href="/subway" go="지하철역 화면 열기">
          역 화면에서 엘리베이터, 에스컬레이터, 갈아타는 길에 가까운 문을 볼 수 있어요.
        </Stop>
        <Stop title="탔으면 ‘탔어요’ 누르기" demo={<RideDemo />} href="/buses" go="내 버스 고르기">
          내릴 곳을 고르면 가까워졌을 때 알려 드려요. 버스와 지하철 모두 돼요.
        </Stop>
        <Stop title="집으로 가기" demo={<HomeDemo />} href="/" go="홈 열기">
          홈에서 <b>집으로</b>를 누르면 지금 있는 곳에서 집까지 가는 길이 나와요. 처음 한 번만 집을 정해 두세요.
        </Stop>
      </ol>

      <section className="gd-sec">
        <h2>더 편하게 쓰기</h2>
        <div className="me-card me-list">
          <SettingRow icon={Star} title="즐겨찾기" sub="정류장이나 역 이름 옆의 별을 누르면 저장돼요. 별명과 걸음 시간도 기억해요." />
          <SettingRow icon={Pin} title="내 버스로 고정" sub="즐겨찾기한 정류장에서 버스를 고르고 오른쪽 위 메뉴에서 고정하세요. 열 때마다 맨 위에 보여요." />
          <SettingRow icon={Megaphone} title="제보하기" sub="만차, 붐빔, 우회를 익명으로 알려 주세요. 같은 정류장을 보는 사람에게 바로 보여요." />
          <SettingRow icon={MapIcon} title={t('home.look.here')} sub="지도를 옮기고 누르면 그 자리의 정류장과 역이 나와요." href="/map" />
          <SettingRow icon={Accessibility} title={t('me.accessible.title')} sub={`${t('me.accessible.sub')}. 내 정보에서 켜요.`} href="/me" />
        </div>
      </section>

      <section className="gd-sec" id="no-alert">
        <h2>알림이 안 오면</h2>
        <p>위에서부터 하나씩 확인해 보세요.</p>
        {me ? <PushCard onMessage={setMsg} /> : me === null && (
          <div className="me-card me-list"><SettingRow icon={LogIn} title="로그인이 필요해요" sub="알림은 로그인한 계정으로 보내 드려요." href="/login" /></div>
        )}
        {msg && <p role="status">{msg}</p>}
        <div className="me-card me-list">
          {canInstall && <SettingRow icon={Smartphone} title={t('me.install')} sub="아이폰은 홈 화면에 추가한 타유에서만 알림이 와요." onClick={() => dispatchEvent(new Event('tayou:install'))} />}
          <SettingRow icon={Clock3} title="‘지금 한 번만’은 30분이 지나면 꺼져요" sub="더 늦게 나간다면 다시 켜 주세요." />
          <SettingRow icon={CalendarDays} title="휴가 모드가 켜져 있지 않은지 보세요" sub="쉬는 동안에는 반복 알림이 오지 않아요." href="/alerts" />
          <SettingRow icon={MessageSquare} title="그래도 안 오면 알려 주세요" sub="운영 게시판에 남겨 주시면 확인할게요." href="/town/board" />
        </div>
      </section>
      <p className="gd-foot">버스는 서울·경기·대전, 지하철은 수도권과 대전에서 쓸 수 있어요. 대전 지하철은 시간표 기준이에요.</p>
    </div>
  );
}
