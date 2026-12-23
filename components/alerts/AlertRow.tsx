'use client';
// One alert on the 알림 tab: the home's bus or train face, name (+ line badge), status when it says more than the switch, where and when, an on/off switch (not for one-off alerts) and ⋯ → 삭제
// (the page shows 되돌리기 for 5 s). Design: docs/design/alerts-one-page.html (C).
import { useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import StatusPill from '@/components/StatusPill.tsx';
import { stopFace } from '@/lib/stop-face.ts';
import { useT } from '@/lib/i18n/client.tsx';

type Props = { mode: 'bus' | 'subway'; title: string; badge?: { text: string; color: string }; status: Parameters<typeof StatusPill>[0]['status'];
  lines: string[]; active?: boolean; switchLabel: string; onToggle?: () => void; onEdit?: () => void; onDelete: () => void; children?: ReactNode }; // children: a line under it all

export default function AlertRow({ mode, title, badge, status, lines, active, switchLabel, onToggle, onEdit, onDelete, children }: Props) {
  const t = useT();
  const [menu, setMenu] = useState(false);
  const says = !onToggle || (status !== 'waiting' && status !== 'off');
  return (
    <div className={`al-item${active === false ? ' off' : ''}`}>
      <span className="al-face" dangerouslySetInnerHTML={{ __html: stopFace(mode === 'subway') }} />
      <span className="al-head">
        {badge && <span className="al-badge" style={{ background: badge.color }}>{badge.text}</span>}
        <b>{title}</b>{says && <StatusPill status={status} />}
      </span>
      <span className="al-lines">{lines.map(l => <small key={l}>{l}</small>)}</span>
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
      {children}
    </div>
  );
}
