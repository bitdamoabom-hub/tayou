// 내 정보 profile: the first letter, name and email from Google (nothing to edit here).
import { useT } from '@/lib/i18n/client.tsx';

export default function ProfileCard({ name, email }: { name: string | null; email: string | null }) {
  const t = useT();
  const n = name ?? t('me.profile.user');
  return (
    <section className="me-card me-profile">
      <span className="me-av" aria-hidden>{n.slice(0, 1)}</span>
      <span className="me-tx"><b>{n}</b><small>{email ?? t('me.profile.google')}</small></span>
      <span className="me-via">Google</span>
    </section>
  );
}
