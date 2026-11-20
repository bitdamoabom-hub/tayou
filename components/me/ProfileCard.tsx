// 내 정보 profile: the first letter, name and email from Google (nothing to edit here).
export default function ProfileCard({ name, email }: { name: string | null; email: string | null }) {
  const n = name ?? '사용자';
  return (
    <section className="me-card me-profile">
      <span className="me-av" aria-hidden>{n.slice(0, 1)}</span>
      <span className="me-tx"><b>{n}</b><small>{email ?? 'Google 로그인'}</small></span>
      <span className="me-via">Google</span>
    </section>
  );
}
