// Finds a class that two screens of app/globals.css both define, like the 알림 tab's `.al-row` that took over the home card's (11-21).
// The file is one stylesheet split into screens by top-level `/* … */` comments; a plain `.name { }` rule belongs to the screen above it.
// Rules inside @media/@supports and compound selectors (`.a .b`, `.a.on`, `:root[data-theme] .a`) are overrides, not definitions.

export type ClassDef = { name: string; section: string; line: number };

/** Every plain `.class { }` rule at the top level, with the section comment it sits under. */
export function classDefs(css: string): ClassDef[] {
  const defs: ClassDef[] = [];
  let section = '(top)', depth = 0, line = 1, sel = '', selLine = 1;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2), body = css.slice(i + 2, end < 0 ? css.length : end);
      if (depth === 0 && !sel.trim()) section = body.trim().split('\n')[0].slice(0, 80);
      line += body.split('\n').length - 1;
      i = end < 0 ? css.length : end + 1;
      continue;
    }
    if (ch === '\n') line++;
    if (ch === '{') {
      if (depth === 0) for (const s of splitSelectors(sel)) if (/^\.[a-zA-Z][\w-]*$/.test(s)) defs.push({ name: s.slice(1), section, line: selLine });
      depth++; sel = '';
    } else if (ch === '}') { depth = Math.max(0, depth - 1); sel = ''; }
    else if (ch === ';' && depth === 0) sel = '';
    else if (depth === 0) { if (!sel.trim() && ch.trim()) selLine = line; sel += ch; }
  }
  return defs;
}

/** Classes defined (as a plain rule) under more than one section. */
export function crossSectionClasses(css: string): { name: string; at: ClassDef[] }[] {
  const by = new Map<string, ClassDef[]>();
  for (const d of classDefs(css)) by.set(d.name, [...(by.get(d.name) ?? []), d]);
  return [...by].filter(([, at]) => new Set(at.map(d => d.section)).size > 1).map(([name, at]) => ({ name, at }));
}

function splitSelectors(sel: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
