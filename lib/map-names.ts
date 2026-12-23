// Where each stop's name goes on the home's map (components/HomeMap.tsx), so no name covers another name or a face. Pure, in pixels.
export type Box = [left: number, top: number, right: number, bottom: number];
type Face = { x: number; y: number; r: number };
/** x, y: the middle of its face, r: half the face; w, h: the name. must: shown even where nothing is free (the stops listed under the map); twin: the
 *  face across the road, which shares the name; hang 'own': it tells of this face only, not of the two. */
export type NameItem = { key: string; x: number; y: number; r: number; w: number; h: number; must: boolean; twin?: Face; hang?: 'own' };

const EDGE = 4;
const boxOf = (p: Face): Box => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
const facesOf = (i: NameItem) => (i.twin ? [i, i.twin] : [i]).map(boxOf);
const over = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/** Key → the name's left and top. items: the most important first; blocked: what else is on the map. A stop left out has no room for its
 *  face or its name: it isn't drawn (the list has it). */
export function placeNames(items: NameItem[], width: number, height: number, blocked: Box[]): Map<string, { left: number; top: number }> {
  const taken = [...blocked, ...items.filter(i => i.must).flatMap(facesOf)], out = new Map<string, { left: number; top: number }>();
  const clash = (b: Box) => taken.reduce((n, t) => n + over(b, t), 0);
  for (const i of items) {
    if (!i.must) {
      const faces = facesOf(i);
      if (faces.some(f => f[0] < 0 || f[1] < 0 || f[2] > width || f[3] > height || clash(f))) continue;
      taken.push(...faces);
    }
    const { w, h } = i;
    const spots = (i.twin && i.hang !== 'own' ? [i, i.twin] : [i]).flatMap(at => (g => (c => [[-w / 2, g], [g, -h / 2], [-g - w, -h / 2], [-w / 2, -g - h], [c, c], [-c - w, c], [c, -c - h], [-c - w, -c - h]])(g - 8))(at.r + 1).map(([dx, dy]): Box => {
      const l = Math.min(width - w - EDGE, Math.max(EDGE, at.x + dx)), t = Math.min(height - h - EDGE, Math.max(EDGE, at.y + dy));
      return [l, t, l + w, t + h];
    }));
    const best = spots.reduce((a, b) => (clash(b) < clash(a) ? b : a));
    if (!i.must && clash(best)) { taken.splice(-facesOf(i).length); continue; }
    taken.push(best);
    out.set(i.key, { left: best[0], top: best[1] });
  }
  return out;
}

type Px = { x: number; y: number };
/** Two stops across the road from each other, moved apart along their own line until they are gap apart: on a small map their faces would be one. */
export function spread(a: Px, b: Px, gap: number): [Px, Px] {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d >= gap) return [a, b];
  const [ux, uy] = d ? [(b.x - a.x) / d, (b.y - a.y) / d] : [1, 0], k = (gap - d) / 2;
  return [{ x: a.x - ux * k, y: a.y - uy * k }, { x: b.x + ux * k, y: b.y + uy * k }];
}
