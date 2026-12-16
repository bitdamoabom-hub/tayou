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

// 길 위 이야기 rules and the 신고 → 임시조치 steps. Spec: docs/superpowers/specs/2026-11-19-community-plan.md §5
export default async function CommunityRulesPage({ params }: Props) {
  const { default: Rules } = await pick(params);
  return <Rules />;
}
