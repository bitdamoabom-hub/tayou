import type { Metadata } from 'next';
import { liveShare } from '@/lib/shares.ts';
import ShareView from '@/components/ShareView.tsx';

type Props = { params: Promise<{ token: string }> };

// No time in the preview: KakaoTalk caches it, so a time would soon be wrong.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await liveShare((await params).token).catch(() => null);
  const title = s ? `${s.label} 타고 ${s.dest_name}(으)로 가는 중` : '끝난 공유예요';
  return { title, description: '타유에서 지금 어디쯤인지 실시간으로 보여 드려요.', robots: { index: false, follow: false },
    openGraph: { title, description: '지금 어디쯤인지 실시간으로 보기' } };
}

export default async function SharePage({ params }: Props) {
  return <ShareView token={(await params).token} />;
}
