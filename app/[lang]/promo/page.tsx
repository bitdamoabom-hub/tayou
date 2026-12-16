import type { Metadata } from 'next';
import { lang as rootLang } from 'next/root-params';
import { isLang, t, type Lang } from '@/lib/i18n/index.ts';
import PromoStage from '@/components/promo/PromoStage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  const raw = await rootLang();
  const l: Lang = isLang(raw) ? raw : 'ko';
  return {
    title: t(l, 'promo.metaTitle'),
    description: t(l, 'promo.metaDesc'),
    alternates: {
      canonical: l === 'ko' ? '/promo' : `/${l}/promo`,
      languages: {
        ko: '/promo',
        en: '/en/promo',
        'zh-Hans': '/zh/promo',
        ja: '/ja/promo',
        'x-default': '/promo',
      },
    },
  };
}

export default function PromoPage() {
  return <PromoStage />;
}
