/** Per-instance memo: the same key within ms shares one promise. Rejections and values keep() refuses (default: null) are
 *  dropped so the next request retries. has(key): reading it now costs no call (kept or in flight); at(key): when it was asked. */
export function memo<K, T>(ms: number, fn: (key: K) => Promise<T>, keep: (v: T) => boolean = v => v != null) {
  const m = new Map<K, { at: number; p: Promise<T> }>();
  const fresh = (key: K) => { const hit = m.get(key); return hit && Date.now() - hit.at < ms ? hit : undefined; };
  const get = (key: K) => {
    const hit = m.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.p;
    if (m.size > 5000) m.clear(); // shortcut: crude bound on memory, fine for one instance's working set
    const p = fn(key);
    const entry = { at: Date.now(), p };
    m.set(key, entry);
    const drop = () => { if (m.get(key) === entry) m.delete(key); };
    p.then(v => { if (!keep(v)) drop(); }, drop);
    return p;
  };
  return Object.assign(get, { has: (key: K) => !!fresh(key), at: (key: K) => fresh(key)?.at });
}
