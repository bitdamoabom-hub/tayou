import type { Metadata } from 'next';
import { lang as rootLang } from 'next/root-params';
import HomeRouter from '@/components/travel/HomeRouter.tsx';
import IosGeoTip from '@/components/IosGeoTip.tsx';

// The home page's own address per language, for search engines (other screens: app/sitemap.ts).
export async function generateMetadata(): Promise<Metadata> {
  const l = await rootLang();
  return {
    alternates: {
      canonical: l === 'ko' ? '/' : `/${l}`,
      languages: { ko: '/', en: '/en', 'zh-Hans': '/zh', 'zh-Hant': '/tw', ja: '/ja', 'x-default': '/en' },
    },
  };
}

export default function Home() {
  return <><HomeRouter /><IosGeoTip /></>;
}
