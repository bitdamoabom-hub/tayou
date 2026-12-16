'use client';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { TerminalId } from '@/lib/travel/geo-zone.ts';
import { hacksForContext, type TravelHackMeta } from '@/lib/travel/travel-hacks.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

export type HackAction = NonNullable<TravelHackMeta['action']>;

export default function TravelHacksStrip({
  context,
  terminal,
  layout = 'carousel',
  onAction,
}: {
  context: 'airport' | 'city' | 'kit';
  terminal?: TerminalId;
  layout?: 'carousel' | 'list';
  onAction?: (action: HackAction) => void;
}) {
  const t = useT();
  const items = hacksForContext(context);

  const badgeText = (h: TravelHackMeta) => {
    if (h.id === 'roundtrip' && terminal) {
      return t((terminal === 'T1' ? 'hack.roundtrip.badgeT1' : 'hack.roundtrip.badgeT2') as Key);
    }
    return t(`hack.${h.id}.badge` as Key);
  };

  const descText = (h: TravelHackMeta) => {
    if (h.id === 'roundtrip' && terminal) {
      return t((terminal === 'T1' ? 'hack.roundtrip.dT1' : 'hack.roundtrip.dT2') as Key);
    }
    return t(`hack.${h.id}.d` as Key);
  };

  return (
    <div className={layout === 'carousel' ? 'tr-hacks-wrap' : 'tr-hacks-list-wrap'}>
      {layout === 'carousel' && (
        <div className="section-title">
          <span>💡 {t('hack.secTitle')}</span>
          <Link href="/kit#hacks">{t('hack.allLink')} ›</Link>
        </div>
      )}
      <div className={layout === 'carousel' ? 'tr-hacks-scroll' : 'tr-hacks-stack'}>
        {items.map(h => {
          const canAct = !!(h.action && onAction);
          return (
            <article key={h.id} className={`tr-hack-card tone-${h.tone}`}>
              <div className="tr-hack-top">
                <span className="tr-hack-ico" aria-hidden>{h.icon}</span>
                <span className={`tr-hack-pill tone-${h.tone}`}>{badgeText(h)}</span>
              </div>
              <b className="tr-hack-t">{t(`hack.${h.id}.t` as Key)}</b>
              <p className="tr-hack-d">{descText(h)}</p>
              {canAct && h.action && (
                <button
                  type="button"
                  className="tr-hack-act"
                  onClick={() => onAction(h.action!)}
                >
                  {t(`hack.act.${h.action}` as Key)} <ChevronRight size={13} aria-hidden />
                </button>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
