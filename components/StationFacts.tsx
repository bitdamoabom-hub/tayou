'use client';
// 에스컬레이터, 화장실, 물품보관함 of a station as folds: the station screen and the 탑승 화면. CSS: .sw-rows
import { Fold } from './SignParts.tsx';
import StationToilets from './StationToilets.tsx';
import StationLockers from './StationLockers.tsx';
import StationEscalators from './StationEscalators.tsx';
import type { Fast } from './useFastExits.ts';
import { useT } from '@/lib/i18n/client.tsx';

export default function StationFacts({ fast, station, line }: { fast: Fast; station: string; line?: string }) {
  const tr = useT();
  const toilet = fast.toilets.find(x => x.inside && x.floor !== null) ?? fast.toilets.find(x => x.floor !== null);
  return (
    <>
      {!!(fast.escalators.exits.length || fast.escalators.inside.length) && (
        <Fold label={tr('subway.esc.title')} value={fast.escalators.exits.length ? tr('subway.esc.exitCount', { n: fast.escalators.exits.length }) : tr('subway.esc.insideOnly')}>
          <StationEscalators data={fast.escalators} station={station} line={line} />
        </Fold>
      )}
      {fast.toilets.length > 0 && (
        <Fold label={tr('subway.toilet.title')} value={toilet ? `${tr(toilet.under ? 'subway.toilet.under' : 'subway.toilet.above', { n: toilet.floor! })}` : tr('subway.sign.places', { n: fast.toilets.length })}>
          <StationToilets list={fast.toilets} line={line} />
        </Fold>
      )}
      {fast.lockers.length > 0 && (
        <Fold label={tr('subway.locker.title')} value={tr('subway.sign.places', { n: fast.lockers.length })}>
          <StationLockers list={fast.lockers} line={line} />
        </Fold>
      )}
    </>
  );
}
