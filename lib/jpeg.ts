// Photos people post: the phone re-saves them (which drops the camera data), and the server drops any Exif (APP1) segment again,
// so a photo can never carry where it was taken. Spec: docs/superpowers/specs/2026-11-20-map-report-design.md.

/** The JPEG without its APP1 (Exif/XMP) segments; null = not a JPEG, or a broken one. Everything from the scan on is kept as is. */
export function stripExif(buf: Uint8Array): Uint8Array | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xda) { keep.push(buf.subarray(i)); return join(keep); } // start of scan: the image data
    const end = i + 2 + ((buf[i + 2] << 8) | buf[i + 3]);
    if (end > buf.length) return null;
    if (marker !== 0xe1) keep.push(buf.subarray(i, end));
    i = end;
  }
  return null; // no scan
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
