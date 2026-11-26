import Link from 'next/link';
import BusView from '@/components/BusView.tsx';
import AgainButton from '@/components/AgainButton.tsx';
import { isLang, tFor } from '@/lib/i18n/index.ts';

// Opened from a bus alert: /bus?route=…&name=…&s=<stationId>&o=<stop order>&p=<plate>[&ride=1 arrival push][&rg=<seoul|gg> the stop's region][&again=<alert id> from the Android app]
export default async function BusPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const { lang } = await params;
  const t = tFor(isLang(lang) ? lang : 'ko');
  const one = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : null);
  const route = one('route'), s = one('s');
  const again = one('again');
  const valid = !!route && /^\d{6,12}$/.test(route) && !!s && /^\d{6,12}$/.test(s);
  return (
    <div className="page">
      <Link href="/buses" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>{t('bus.page.back')}</Link>
      {valid && again && /^\d{1,12}$/.test(again) && <AgainButton alertId={again} plate={one('p')} />}
      {valid ? (
        <BusView target={{ routeId: route!, routeName: (one('name') ?? '').slice(0, 20), stationId: s!, staOrder: Number(one('o')) || null, plate: one('p'), ride: one('ride') === '1',
          region: one('rg') === 'seoul' || one('rg') === 'gg' ? (one('rg') as 'seoul' | 'gg') : null }} />
      ) : <p className="muted">{t('bus.page.notFound')}</p>}
    </div>
  );
}
