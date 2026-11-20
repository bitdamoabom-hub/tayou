// One alert in 알림 설정: name + status, when, schedule, an on/off switch (not for one-off alerts) and 삭제.
// Bus and subway alerts used to repeat this markup; app/alerts/settings/page.tsx renders both with it.
import StatusPill from '@/components/StatusPill.tsx';

type Props = { title: string; status: Parameters<typeof StatusPill>[0]['status']; when: string; schedule: string;
  active?: boolean; switchLabel: string; onToggle?: () => void; onDelete: () => void };

export default function AlertRow({ title, status, when, schedule, active, switchLabel, onToggle, onDelete }: Props) {
  return (
    <div className="card">
      <div className="row" style={{ padding: 0, border: 0, alignItems: 'flex-start' }}>
        <div className="grow">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="route ellipsis" style={{ minWidth: 0 }}>{title}</span><StatusPill status={status} />
          </div>
          <div className="muted" style={{ marginTop: 4 }}>{when}</div>
          <div className="muted">{schedule}</div>
        </div>
        {onToggle && <button className="switch" role="switch" aria-checked={!!active} aria-label={switchLabel} onClick={onToggle} />}
      </div>
      <div style={{ textAlign: 'right', marginTop: 10 }}>
        <button className="btn danger" onClick={onDelete}>삭제</button>
      </div>
    </div>
  );
}
