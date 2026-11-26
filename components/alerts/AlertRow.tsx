'use client';
// One alert on the 알림 tab: icon, name (+ line badge), status, where and when, an on/off switch (not for one-off alerts) and ⋯ → 삭제
// (the page shows 되돌리기 for 5 s). Design: docs/design/alerts-one-page.html (C).
import { useState } from 'react';
import { Bus, MoreHorizontal, TrainFront } from 'lucide-react';
import StatusPill from '@/components/StatusPill.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type Props = { mode: 'bus' | 'subway'; title: string; badge?: { text: string; color: string }; status: Parameters<typeof StatusPill>[0]['status'];
  lines: string[]; active?: boolean; switchLabel: string; onToggle?: () => void; onEdit?: () => void; onDelete: () => void };

export default function AlertRow({ mode, title, badge, status, lines, active, switchLabel, onToggle, onEdit, onDelete }: Props) {
  const t = useT();
  const [menu, setMenu] = useState(false);
  const Icon = mode === 'bus' ? Bus : TrainFront;
  return (
    <div className={`al-item${active === false ? ' off' : ''}`}>
      <span className={`al-ic ${mode}`}><Icon size={20} aria-hidden /></span>
      <span className="al-tx">
        <span className="al-head">
          {badge && <span className="al-badge" style={{ background: badge.color }}>{badge.text}</span>}
          <b>{title}</b><StatusPill status={status} />
        </span>
        {lines.map(l => <small key={l}>{l}</small>)}
      </span>
      {onToggle && <button className="switch" role="switch" aria-checked={!!active} aria-label={switchLabel} onClick={onToggle} />}
      <span className="al-more">
        <button className="al-dots" aria-label={t('alerts.row.more', { name: title })} aria-expanded={menu} onClick={() => setMenu(m => !m)}><MoreHorizontal size={18} aria-hidden /></button>
        {menu && (
          <span className="al-menu" role="menu">
            {onEdit && <button role="menuitem" onClick={() => { setMenu(false); onEdit(); }}>{t('alerts.edit')}</button>}
            <button role="menuitem" className="danger" onClick={() => { setMenu(false); onDelete(); }}>{t('alerts.delete')}</button>
            <button role="menuitem" onClick={() => setMenu(false)}>{t('common.close')}</button>
          </span>
        )}
      </span>
    </div>
  );
}
