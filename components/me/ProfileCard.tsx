// 마이 profile (design 2026-12-01): the first letter, the nickname and a greeting; the Google email on hover.
import { useT } from '@/lib/i18n/client.tsx';

export default function ProfileCard({ name, email }: { name: string | null; email: string | null }) {
  const t = useT();
  const n = name ?? t('me.profile.user');
  return (
    <section className="me-card me-profile">
      <span className="me-av" aria-hidden>{n.slice(0, 1)}</span>
      <span className="me-tx" title={email ?? undefined}><b>{n}</b><small>{t('me.v2.sub')}</small></span>
    </section>
  );
}
