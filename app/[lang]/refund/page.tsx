import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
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

// PG review asks for this URL (https://tayou.co.kr/refund). The checkout must show the "no refund once used" line before paying.
export default async function RefundPage({ params }: Props) {
  const { default: Refund } = await pick(params);
  return <Refund />;
}
