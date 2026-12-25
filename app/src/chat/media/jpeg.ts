/** Small JPEG helpers: the photo itself is never re-encoded (no quality loss). */

const u16 = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;

/** The EXIF block of a JPEG as [start, end) of its segment, or null. */
function* segments(b: Uint8Array): Generator<{ marker: number; start: number; end: number }> {
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i += 1; // padding
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return; // the picture data starts
    const end = i + 2 + u16(b, i + 2);
    if (end > b.length || end < i + 4) return;
    yield { marker, start: i, end };
    i = end;
  }
}

/** How the picture is turned (EXIF 1..8; 1 = upright). */
export function jpegOrientation(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  for (const s of segments(b)) {
    // "Exif\0\0" + TIFF header
    if (s.marker !== 0xe1 || b[s.start + 4] !== 0x45 || b[s.start + 5] !== 0x78) continue;
    const t = s.start + 10;
    const le = b[t] === 0x49;
    const r16 = (i: number) => (le ? b[i]! | (b[i + 1]! << 8) : u16(b, i));
    const r32 = (i: number) => (le ? r16(i) + r16(i + 2) * 65536 : r16(i) * 65536 + r16(i + 2));
    const ifd = t + r32(t + 4);
    if (ifd + 2 > s.end) return 1;
    const n = r16(ifd);
    for (let k = 0; k < n && ifd + 14 + k * 12 <= s.end; k += 1) {
      const e = ifd + 2 + k * 12;
      if (r16(e) === 0x0112) {
        const v = r16(e + 8);
        return v >= 1 && v <= 8 ? v : 1;
      }
    }
  }
  return 1;
}

/** Width and height as shown (turned upright), or null. */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (const s of segments(b)) {
    const sof = s.marker >= 0xc0 && s.marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(s.marker);
    if (!sof) continue;
    const height = u16(b, s.start + 5);
    const width = u16(b, s.start + 7);
    return jpegOrientation(b) >= 5 ? { width: height, height: width } : { width, height };
  }
  return null;
}

/**
 * Removes the hidden details (GPS place, camera model, time…) and keeps only
 * how the picture is turned. The colours profile and the picture stay as they are.
 */
export function cleanJpeg(b: Uint8Array): Uint8Array {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const orientation = jpegOrientation(b);
  const keep: Uint8Array[] = [];
  let at = 2;
  for (const s of segments(b)) {
    // APP1 = EXIF / XMP, APP13 = Photoshop / IPTC, COM = comment.
    if (s.marker === 0xe1 || s.marker === 0xed || s.marker === 0xfe) {
      if (s.start > at) keep.push(b.subarray(at, s.start));
      at = s.end;
    }
  }
  // SOI + a minimal EXIF with the orientation only.
  // FFD8 · FFE1 (34 bytes) "Exif" · TIFF big-endian · one entry: 0x0112 SHORT x1 = orientation
  const hex = `ffd8ffe10022457869660000${'4d4d002a00000008'}0001${'0112000300000001'}000${orientation}0000${'00000000'}`;
  const head = Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
  const parts = [head, ...keep, b.subarray(at)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
