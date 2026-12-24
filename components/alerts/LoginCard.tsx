// 알림 tab when logged out: what an alert looks like (the real push wording, lib/i18n/dict/server.ts), marked as a sample, and the Google
// button (same /login?go=1 link as everywhere).
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';

export default function LoginCard() {
  const t = useT(), lang = useLang();
  const at = stationLabel('강남', lang), line = lineName('2호선', lang), min = t('push.bus.min', { n: 6 });
  const more = [
    { when: t('alerts.out.leave'), title: t('push.bus.leave', { route: '146', min, seat: '' }), body: at },
    { when: t('alerts.out.off'), title: t('push.ride.next', { dest: stationName('강남', lang) }), body: '' },
    { when: t('alerts.kind.lastTrain'), title: t('push.sub.last', { line, n: 20, time: '23:52', dest: stationName('성수', lang) }), body: `${at} · ${t('alerts.toward', { name: stationName('역삼', lang) })}` },
  ];
  return (
    <>
      <section className="al-out">
        <div className="al-out-line" aria-hidden><i /><i /><i /><i /><b /></div>
        <div className="al-out-ends" aria-hidden><span>{t('bus.stopsAway', { n: 3 })}</span><span>{t('bus.view.mine')}</span></div>
        <div className="al-out-push">
          <img src="/icon.svg" alt="" width={40} height={40} />
          <div><b>{t('push.bus.at', { route: '146', n: 3, detail: ` (${min})` })}</b><small><span>{at}</span><span>{t('alerts.out.sample')}</span></small></div>
        </div>
        <a className="btn block google al-out-g" href="/login?go=1">
          <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          {t('common.google')}
        </a>
        <p className="al-out-why">{rich(t('login.desc'))}</p>
      </section>
      <section className="al-sec al-out-more">
        <h2>{t('alerts.out.more')} <span className="al-n">{t('alerts.out.sample')}</span></h2>
        <ul className="al-today">
          {more.map(m => (
            <li key={m.when}><span className="al-tm">{m.when}</span><span className="al-rail" aria-hidden><i /></span><div className="al-ev"><b>{m.title}</b>{m.body && <small>{m.body}</small>}</div></li>
          ))}
        </ul>
      </section>
    </>
  );
}
