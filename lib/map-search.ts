// 지도 탭 검색 (2026-11-29 시안 B): one list for subway stations, places and bus stops, in that order.
// Spec: docs/superpowers/specs/2026-11-29-map-search-detail-design.md
export type Hit<S, P, B> = { kind: 'subway'; v: S } | { kind: 'place'; v: P } | { kind: 'bus'; v: B };
export const SUBWAY_N = 3, PLACES_N = 3;

/** null = nothing searched yet; a source that is null (not searched, or failed) just adds nothing. */
export function mergeHits<S, P, B>(subway: S[] | null, places: P[] | null, bus: B[] | null): Hit<S, P, B>[] | null {
  if (!subway && !places && !bus) return null;
  return [
    ...(subway ?? []).slice(0, SUBWAY_N).map(v => ({ kind: 'subway' as const, v })),
    ...(places ?? []).slice(0, PLACES_N).map(v => ({ kind: 'place' as const, v })),
    ...(bus ?? []).map(v => ({ kind: 'bus' as const, v })),
  ];
}
