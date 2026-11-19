import PostView from '@/components/PostView.tsx';

// 글 보기: /town/<post id>
export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PostView id={id} />;
}
