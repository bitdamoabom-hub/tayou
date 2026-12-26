'use client';
// 홈 화면에 추가 안내 (lib/install.ts). 앱 안 브라우저(카톡·인스타·네이버)는 맨 위 띠로 바깥 브라우저를 열게 하고(카톡은 자동),
// 일반 휴대폰 브라우저는 첫 알림·루틴·탔어요를 만든 뒤 한 번 시트로 묻는다 (닫든 안 닫든 7일 쉼). 내 정보 → 홈 화면에 추가(tayou:install)는 언제든. 이미 설치한 앱·안드로이드 앱에서는 안 보임.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import Sheet from './Sheet.tsx';
import { canPrompt, externalUrl, inAppOf, isAndroidUa, listenInstall, promptInstall, snooze, snoozed, standalone, type InApp } from '@/lib/install.ts';
import { isIos } from '@/lib/ios.ts';
import { isNativeApp } from '@/lib/native.ts';
import { track } from '@/lib/track.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

const EXT_KEY = 'tayou.extTried'; // the automatic KakaoTalk hop runs once per visit, so a failed hop can't loop
const SHOW_DELAY_MS = 1200; // after the saving sheet has closed

type Ask = 'prompt' | 'ios' | 'android' | 'pc';

export default function InstallPrompt() {
  const t = useT();
  const [inApp, setInApp] = useState<{ kind: InApp; out: string | null } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);

  useEffect(() => {
    if (isNativeApp() || standalone()) return;
    const ua = navigator.userAgent, kind = inAppOf(ua);
    if (kind) {
      const out = externalUrl(kind, ua, location.href);
      const show = () => setInApp({ kind, out });
      show();
      track('inapp_open', { kind, out: !!out });
      if (kind === 'kakao' && out) {
        try { if (!sessionStorage.getItem(EXT_KEY)) { sessionStorage.setItem(EXT_KEY, '1'); location.href = out; } } catch { /* the banner's button still works */ }
      }
      addEventListener('tayou:install', show); // 내 정보 → 홈 화면에 추가: the band again (installing needs a real browser first)
      return () => removeEventListener('tayou:install', show);
    }
    const ios = isIos(), android = isAndroidUa(ua);
    if (!ios && !android) { // computers: nothing to add here, 내 정보 shows the phone steps
      const onPc = () => { setAsk('pc'); track('install_show', { how: 'pc', from: 'me' }); };
      addEventListener('tayou:install', onPc);
      return () => removeEventListener('tayou:install', onPc);
    }
    listenInstall();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = (from: string) => {
      const a: Ask = ios ? 'ios' : canPrompt() ? 'prompt' : 'android';
      setAsk(a);
      track('install_show', { how: a, from });
    };
    const onMade = () => {
      if (snoozed()) return;
      clearTimeout(timer);
      timer = setTimeout(() => { snooze(); open('made'); }, SHOW_DELAY_MS);
    };
    const onAsk = () => open('me'); // asked for: no snooze either way
    addEventListener('tayou:made', onMade);
    addEventListener('tayou:install', onAsk);
    return () => { removeEventListener('tayou:made', onMade); removeEventListener('tayou:install', onAsk); clearTimeout(timer); };
  }, []);

  if (inApp) return (
    <div className="inapp-band" role="status">
      <p className="grow">{rich(t(inApp.kind === 'kakao' ? 'install.inappKakao' : 'install.inapp'))}</p>
      {inApp.out ? <a className="btn" href={inApp.out}>{t('install.openBrowser')}</a>
        : <small>{rich(t('install.inappIos'))}</small>}
      <button className="inapp-x" aria-label={t('install.close')} onClick={() => setInApp(null)}><X size={18} aria-hidden /></button>
    </div>
  );

  if (!ask) return null;
  const close = () => setAsk(null);
  const add = async () => {
    const ok = await promptInstall();
    track('install_accept', { ok });
    close();
  };
  return (
    <Sheet label={t('install.title')} fit onClose={close}>
      <div className="install">
        <img src="/icon-192.png?v=2" alt="" width={56} height={56} />
        <h2>{t('install.title')}</h2>
        <p className="muted">{t(ask === 'ios' ? 'install.subIos' : ask === 'pc' ? 'install.subPc' : 'install.sub')}</p>
        {ask === 'pc' ? (
          <>
            <b className="install-os">{t('install.android')}</b>
            <ol className="install-steps">{(['install.android1', 'install.android2'] as const).map(k => <li key={k}>{rich(t(k))}</li>)}</ol>
            <b className="install-os">{t('install.iphone')}</b>
            <ol className="install-steps">{(['onb.ios1', 'onb.ios2', 'onb.ios3'] as const).map(k => <li key={k}>{rich(t(k))}</li>)}</ol>
          </>
        ) : ask === 'prompt' ? (
          <button className="btn block" onClick={add}>{t('install.add')}</button>
        ) : (
          <ol className="install-steps">
            {(ask === 'ios' ? ['onb.ios1', 'onb.ios2', 'onb.ios3'] as const : ['install.android1', 'install.android2', 'onb.ios3'] as const)
              .map(k => <li key={k}>{rich(t(k))}</li>)}
          </ol>
        )}
        <button className="btn ghost block" onClick={close}>{t(ask === 'prompt' ? 'install.later' : 'onb.ok')}</button>
      </div>
    </Sheet>
  );
}
