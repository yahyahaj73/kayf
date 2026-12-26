import qrcode from 'qrcode-generator';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

function chunk(type: string, data: Uint8Array) {
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
  body.set(data, 4);
  const out = new Uint8Array(8 + body.length);
  out.set(u32(data.length), 0);
  out.set(body, 4);
  out.set(u32(crc32(body)), 4 + body.length);
  return out;
}

/** A QR code as a black-and-white PNG, sharp enough to print (about 1200 pixels). */
export function qrPng(text: string): Uint8Array {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4; // the white frame scanners need
  const scale = Math.max(1, Math.round(1200 / (n + quiet * 2)));
  const size = (n + quiet * 2) * scale;
  const stride = 1 + Math.ceil(size / 8);
  const raw = new Uint8Array(stride * size); // one filter byte, then 1 bit per pixel
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / scale) - quiet;
    for (let x = 0; x < size; x++) {
      const col = Math.floor(x / scale) - quiet;
      const dark = row >= 0 && col >= 0 && row < n && col < n && qr.isDark(row, col);
      if (!dark) raw[y * stride + 1 + (x >> 3)]! |= 128 >> (x & 7);
    }
  }
  // zlib with stored (not compressed) blocks.
  const pieces: Uint8Array[] = [Uint8Array.from([0x78, 0x01])];
  for (let i = 0; i < raw.length; i += 65535) {
    const b = raw.subarray(i, i + 65535);
    const last = i + 65535 >= raw.length ? 1 : 0;
    pieces.push(Uint8Array.from([last, b.length & 255, b.length >> 8, ~b.length & 255, (~b.length >> 8) & 255]), b);
  }
  let s1 = 1;
  let s2 = 0;
  for (const x of raw) {
    s1 = (s1 + x) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  pieces.push(Uint8Array.from(u32(((s2 << 16) | s1) >>> 0)));
  return join([
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Uint8Array.from([...u32(size), ...u32(size), 1, 0, 0, 0, 0])),
    chunk('IDAT', join(pieces)),
    chunk('IEND', new Uint8Array()),
  ]);
}

function join(list: Uint8Array[]) {
  const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of list) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}
