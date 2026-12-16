import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { plansOn } from '@/lib/plan.ts';
import { TAG_ID } from '@/lib/analytics.ts';
import { isLang } from '@/lib/i18n/index.ts';
import * as ko from './content.ko.tsx';
import * as en from './content.en.tsx';
import * as zh from './content.zh.tsx';
import * as ja from './content.ja.tsx';

// One full document per language (too long for the dictionary). The Korean one is official; the others say so at the top.
const CONTENT = { ko, en, zh, tw: zh, ja };
type Props = { params: Promise<{ lang: string }> };

async function pick(params: Props['params']) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return CONTENT[lang];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await pick(params)).title };
}

// Play Console requires this URL (https://tayou.co.kr/privacy). Keep it in step with the 데이터 보안 form there.
export default async function PrivacyPage({ params }: Props) {
  const { default: Privacy } = await pick(params);
  // subscription and ad lines only once plans launch (docs/PROJECT_SUMMARY.md 8-3); Google Analytics lines only where app/layout.tsx loads it
  return <Privacy plans={plansOn()} ga={!!TAG_ID} />;
}
