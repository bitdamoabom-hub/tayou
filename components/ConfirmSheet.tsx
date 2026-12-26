'use client';
// Asks before something is done (replaces the browser's confirm()): what it is, what will happen, one button and 닫기.
import { useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import Sheet from './Sheet.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type Props = {
  title: string;
  lead: string;
  icon: LucideIcon;
  /** The button's words when they are not the title, and while it works. */
  go?: string;
  going?: string;
  children?: ReactNode;
  /** The buttons go off with the tap: close the sheet when it is done, also when it failed. */
  onGo: () => Promise<unknown>;
  onClose: () => void;
};

export default function ConfirmSheet({ title, lead, icon: Icon, go = title, going = go, children, onGo, onClose }: Props) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet label={title} fit onClose={onClose}>
      <div className="dl">
        <h2>{title}</h2>
        <p className="dl-lead">{lead}</p>
        {children}
        <button className="btn block dl-go" disabled={busy} onClick={() => { setBusy(true); onGo(); }}><Icon size={20} aria-hidden /> {busy ? going : go}</button>
        <button className="btn ghost block dl-close" disabled={busy} onClick={onClose}>{t('common.close')}</button>
      </div>
    </Sheet>
  );
}
