import type { Metadata } from 'next';
import { lang as rootLang } from 'next/root-params';
import TravelKitView from '@/components/kit/TravelKitView.tsx';
import { isLang, t } from '@/lib/i18n/index.ts';

export async function generateMetadata(): Promise<Metadata> {
  const l = await rootLang();
  const lang = isLang(l) ? l : 'en';
  return { title: `${t(lang, 'kit.pageTitle')} · TAYOU` };
}

export default function KitPage() {
  return <TravelKitView />;
}
