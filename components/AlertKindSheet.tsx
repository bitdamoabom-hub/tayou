'use client';
// "알림 받기" on the bus and subway screens: one sheet to pick what kind of alert (매일 / 한 번만 / 막차 / 첫차), with how many are left
// on this plan, then (when the screen didn't say which) which bus. Design: 2026-11-26 시안 (one clear button instead of small pills).
import { useState } from 'react';
import { ChevronLeft, type LucideIcon } from 'lucide-react';
import Sheet from './Sheet.tsx';
import { notify } from '@/lib/fav-store.ts';
import { useT } from '@/lib/i18n/client.tsx';

export type KindOption = {
  key: string; icon: LucideIcon; title: string; sub?: string;
  left?: number; // still allowed on this plan; undefined = not known (no count shown)
  on?: boolean; // already set here
  choose?: boolean; // needs a pick from `choices` first
};
export type Choice = { key: string; title: string; sub?: string; aside?: string };

type Props = {
  label: string; title: string; sub?: string; options: KindOption[];
  choices?: Choice[]; chooseTitle?: string;
  onPick: (option: string, choice?: string) => void; onClose: () => void;
};

export default function AlertKindSheet({ label, title, sub, options, choices = [], chooseTitle, onPick, onClose }: Props) {
  const t = useT();
  const [step, setStep] = useState<KindOption | null>(null); // the kind waiting for a choice

  const pick = (o: KindOption) => {
    if (o.left === 0 && !o.on) return notify(t('alerts.kind.full'));
    if (o.choose) return setStep(o);
    onPick(o.key);
  };

  return (
    <Sheet label={label} fit onClose={onClose}>
      {step ? (
        <>
          <button className="title-btn ak-back" onClick={() => setStep(null)}><ChevronLeft size={16} aria-hidden /> {t('alerts.kind.back')}</button>
          <h2>{chooseTitle}</h2>
          <div className="field" role="list">
            {choices.length === 0 && <p className="muted">{t('alerts.once.none')}</p>}
            {choices.map(c => (
              <button key={c.key} className="once-row" onClick={() => onPick(step.key, c.key)}>
                <span className="route">{c.title}</span>
                <span className="grow muted">{c.sub}</span>
                {c.aside && <span className="eta">{c.aside}</span>}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <h2>{title}</h2>
          {sub && <div className="muted">{sub}</div>}
          <div className="ak-list">
            {options.map(o => (
              <button key={o.key} className={`ak-opt${o.on ? ' on' : ''}`} onClick={() => pick(o)}>
                <span className="ak-ic"><o.icon size={20} aria-hidden /></span>
                <span className="grow"><b>{o.title}</b>{o.sub && <small>{o.sub}</small>}</span>
                {o.on ? <span className="pill on">{t('alerts.kind.set')}</span>
                  : o.left !== undefined && <span className={`ak-left${o.left ? '' : ' none'}`}>{o.left ? t('alerts.kind.left', { n: o.left }) : t('alerts.kind.none')}</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}
