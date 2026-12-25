// The encrypted server backup and its restore. Needs a server started with
// BACKUP_PUBLIC_KEY, its private half (pkcs8 base64) in BACKUP_TEST_PRIVATE, and
// an empty database RESTORE_DATABASE_URL for the restore.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { openSealed } = createRequire(import.meta.url)('../dist/lib/sealed-stream.js');

const API = process.env.API ?? 'http://localhost:4000';
let passed = 0;
const check = (name, ok, extra) => {
  if (!ok) { console.error('FAIL ', name, extra ?? ''); process.exit(1); }
  passed += 1; console.log('ok   ', name);
};
const json = async (method, path, { token, body, base = API } = {}) => {
  const r = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let b = null; try { b = JSON.parse(t); } catch { /* none */ }
  return { status: r.status, body: b };
};
const PASS = 'member-pass-1';
const ownerPass = process.env.OWNER_PASSWORD;
const owner = (await json('POST', '/api/auth/login', { body: { username: 'owner', password: ownerPass } })).body.accessToken;
const mk = async (u, n) => { const r = await json('POST', '/api/auth/register', { body: { username: u, firstName: n, password: PASS } }); return { u, id: r.body.user.id, token: r.body.accessToken }; };
const s = Date.now().toString(36).replace(/[^a-z]/g, 'x');
const A = await mk('bka' + s, 'أحمد \u2028 "x" \\ 😀'), B = await mk('bkb' + s, 'علي');
await json('POST', '/api/friends/requests', { token: A.token, body: { userId: B.id } });
const rq = await json('GET', '/api/friends/requests', { token: B.token });
await json('POST', `/api/friends/requests/${rq.body.incoming[0].id}/accept`, { token: B.token });
await json('POST', `/api/c/chats/${B.id}/messages`, { token: A.token, body: { clientId: 'backup-msg-01', text: 'رسالة قبل النسخة' } });
// a 5 MB photo in pieces
const pic = Buffer.alloc(5 * 1024 * 1024 + 123, 7).map((v, i) => (i * 31 + (i >> 8)) & 255);
const f = (await json('POST', '/api/files', { token: A.token, body: { size: pic.length, mime: 'image/jpeg' } })).body;
for (let i = 0; i < f.chunks; i++) await fetch(`${API}/api/files/${f.id}/chunks/${i}`, { method: 'PUT', headers: { Authorization: `Bearer ${A.token}`, 'Content-Type': 'application/octet-stream' }, body: pic.subarray(i * f.chunkSize, (i + 1) * f.chunkSize) });
await json('POST', `/api/files/${f.id}/complete`, { token: A.token });
await json('POST', `/api/c/chats/${B.id}/messages`, { token: A.token, body: { clientId: 'backup-msg-02', file: { id: f.id, kind: 'image', name: 'p.jpg', mime: 'image/jpeg', size: pic.length } } });

let r = await json('POST', '/api/admin/server-backup', { token: A.token, body: { password: PASS } });
check('a member can’t make one', r.status === 403, r);
r = await json('POST', '/api/admin/server-backup', { token: owner, body: { password: 'wrong-password' } });
check('the owner needs his password', r.status === 401, r);
r = await json('POST', '/api/admin/server-backup', { token: owner, body: { password: ownerPass } });
check('with it: a one-time address', r.status === 200 && r.body.path.length > 50, r);
const d = await fetch(API + r.body.path);
const file = Buffer.from(await d.arrayBuffer());
check('the file downloads', d.status === 200 && file.subarray(0, 8).toString() === 'KAYFBAK1' && /kayf-server-.*\.kayfbak/.test(d.headers.get('content-disposition')), d.status);
check('the address works once', (await fetch(API + r.body.path)).status === 404);
check('nothing readable in it', !file.includes('schema_migrations') && !file.includes(A.u));
const priv = Buffer.from(process.env.BACKUP_TEST_PRIVATE, 'base64');
const fails = (b) => { try { openSealed(b, priv); return false; } catch { return true; } };
check('a cut file doesn’t open', fails(file.subarray(0, file.length - 40)));
const bad = Buffer.from(file); bad[file.length >> 1] ^= 1;
check('a changed file doesn’t open', fails(bad));
const plain = openSealed(file, priv);
check('the owner’s key opens it', plain.subarray(0, 2).toString('hex') === '1f8b');
writeFileSync('/tmp/restore-test.jsonl.gz', plain);

const env = { ...process.env, DATABASE_URL: process.env.RESTORE_DATABASE_URL };
const run = (args, e = env) => { try { return [0, execFileSync('node', args, { env: e, encoding: 'utf8', stdio: 'pipe' })]; } catch (x) { return [x.status, x.stderr]; } };
run(['dist/db/migrate.js']);
let o = run(['dist/scripts/restore-backup.js', '/tmp/restore-test.jsonl.gz'], { ...env, JWT_ACCESS_SECRET: 'another-secret-another-secret-another-secret-123456' });
check('another server secret: refused, with the reason', o[0] === 1 && /JWT_ACCESS_SECRET/.test(o[1]), o);
o = run(['dist/scripts/restore-backup.js', '/tmp/restore-test.jsonl.gz']);
check('restored into an empty database, every row compared', o[0] === 0 && /Restored and compared/.test(o[1]), o);
console.log('     ', o[1].trim());
o = run(['dist/scripts/restore-backup.js', '/tmp/restore-test.jsonl.gz']);
check('never over existing accounts', o[0] === 1 && /already has accounts/.test(o[1]), o);

// The restored server works: sign in, read the message, open the photo.
const { spawn } = await import('node:child_process');
const p2 = spawn('node', ['dist/index.js'], { env: { ...env, PORT: '4055' }, stdio: 'ignore' });
const N = 'http://localhost:4055';
for (let i = 0; i < 40; i++) { try { if ((await fetch(N + '/health')).ok) break; } catch { /* starting */ } await new Promise((x) => setTimeout(x, 250)); }
try {
  const login = await json('POST', '/api/auth/login', { base: N, body: { username: B.u, password: PASS } });
  check('sign in on the restored server with the same password', login.status === 200, login);
  const m = await json('GET', `/api/c/chats/${A.id}/messages`, { base: N, token: login.body.accessToken });
  check('the old message is readable there', m.body.messages?.some((x) => x.text === 'رسالة قبل النسخة'), m);
  const g = await fetch(`${N}/api/files/${f.id}`, { headers: { Authorization: `Bearer ${login.body.accessToken}` } });
  check('the photo is the same, byte for byte', Buffer.from(await g.arrayBuffer()).equals(pic), g.status);
  const w = await json('POST', `/api/c/chats/${A.id}/messages`, { base: N, token: login.body.accessToken, body: { clientId: 'after-restore-1', text: 'بعد' } });
  check('and new messages work', w.status < 300, w);
} finally { p2.kill(); }
console.log(`\nAll ${passed} server backup checks passed.`);
