import type { Metadata } from 'next';
import Guide from '@/components/Guide.tsx';

export const metadata: Metadata = { title: '사용법 · TAYOU' };

export default function GuidePage() {
  return <Guide />;
}
