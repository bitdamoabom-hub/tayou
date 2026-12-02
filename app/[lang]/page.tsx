import type { Metadata } from 'next';
import { lang as rootLang } from 'next/root-params';
import HomePicker from '@/components/HomePicker.tsx';
import IosGeoTip from '@/components/IosGeoTip.tsx';
import LangHint from '@/components/LangHint.tsx';

// The home page's own address per language, for search engines (other screens: app/sitemap.ts).
export async function generateMetadata(): Promise<Metadata> {
  const l = await rootLang();
  return {
    alternates: {
      canonical: l === 'ko' ? '/' : `/${l}`,
      languages: { ko: '/', en: '/en', 'zh-Hans': '/zh', ja: '/ja', 'x-default': '/' },
    },
  };
}

export default function Home() {
  return <><LangHint /><HomePicker /><IosGeoTip /></>;
}
