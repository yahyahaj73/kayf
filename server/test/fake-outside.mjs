/** Stand-ins for Telegram and the map server, for tests on this machine. */
import http from 'node:http';
import { gzipSync, deflateSync, crc32 } from 'node:zlib';

const chunk = (type, data) => {
  const b = Buffer.concat([Buffer.from(type), data]);
  const len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(b));
  return Buffer.concat([len, b, crc]);
};
/** A plain square with a border (PNG). */
export function png(size, [r, g, b, a = 255], border = true) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const edge = border && (x === 0 || y === 0);
    raw.set(edge ? [120, 120, 120, 255] : [r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const circle = {
  v: '5.5.2', fr: 60, ip: 0, op: 60, w: 512, h: 512, nm: 'dot', ddd: 0, assets: [],
  layers: [{ ddd: 0, ind: 1, ty: 4, nm: 'c', sr: 1, ip: 0, op: 60, st: 0, bm: 0, ao: 0,
    ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [256, 256, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } },
    shapes: [{ ty: 'gr', nm: 'g', it: [
      { ty: 'el', d: 1, nm: 'e', s: { a: 0, k: [380, 380] }, p: { a: 0, k: [0, 0] } },
      { ty: 'fl', nm: 'f', c: { a: 0, k: [0.2, 0.8, 0.4, 1] }, o: { a: 0, k: 100 }, r: 1 },
      { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 } },
    ] }] }],
};
const files = {
  still1: png(256, [255, 180, 0]), still2: png(256, [0, 160, 255]),
  anim: gzipSync(JSON.stringify(circle)),
  evil: gzipSync(JSON.stringify({ ...circle, assets: [{ id: 'a', u: 'https://example.com/', p: 'x.png' }] })),
  clip: Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(200)]), clipstill: png(128, [255, 0, 120]),
  junk: Buffer.from('<html>not a sticker</html>'),
};
const st = (id, extra = {}) => ({ file_id: id, width: 512, height: 512, emoji: '😀', is_animated: false, is_video: false, ...extra });
const sets = {
  kayf_emoji: { name: 'Kayf_Emoji', title: '@me my emoji', sticker_type: 'custom_emoji', stickers: [st('still1', { emoji: '❤️' }), st('anim', { is_animated: true, emoji: '👑' }), st('still2', { emoji: '🅰️', needs_repainting: true })] },
  kayf_test: { name: 'Kayf_Test', title: 'حزمة تجربة', stickers: [st('still1'), st('still2', { emoji: '🔥' }), st('anim', { is_animated: true }), st('clip', { is_video: true, thumbnail: { file_id: 'clipstill' } }), st('junk'), st('evil', { is_animated: true })] },
};
export const seen = { map: 0, agents: new Set() };
export const listen = (port = 4555) => new Promise((ok) => {
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    if (u.pathname.startsWith('/map/')) {
      seen.map += 1; seen.agents.add(req.headers['user-agent']);
      const [, , z, x, y] = u.pathname.split('/');
      return send(200, png(256, (Number(x) + parseInt(y, 10)) % 2 ? [214, 232, 214] : [238, 234, 222]), 'image/png');
    }
    const file = /^\/file\/bot[^/]+\/(\w+)$/.exec(u.pathname);
    if (file) return files[file[1]] ? send(200, files[file[1]], 'application/octet-stream') : send(404, {});
    if (u.pathname.endsWith('/getStickerSet')) {
      const set = sets[u.searchParams.get('name').toLowerCase()];
      return set ? send(200, { ok: true, result: set }) : send(400, { ok: false, description: 'Bad Request: STICKERSET_INVALID' });
    }
    if (u.pathname.endsWith('/getFile')) return send(200, { ok: true, result: { file_path: u.searchParams.get('file_id') } });
    return send(404, {});
  }).listen(port, '127.0.0.1', () => ok(s));
});
if (process.argv[1]?.endsWith('fake-outside.mjs')) await listen();
