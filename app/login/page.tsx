// Landing page for failed logins (the callback redirects here with ?error=).
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="page">
      <h1>로그인</h1>
      {error && <p className="error">로그인하지 못했어요. 다시 시도해 주세요.</p>}
      <a className="btn block kakao" href="/api/auth/kakao" style={{ textAlign: 'center' }}>카카오로 시작하기</a>
    </div>
  );
}
