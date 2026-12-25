/**
 * Encrypted backups: our format only, one copy per user, only mine.
 *   OWNER_PASSWORD=... npm run test:backup
 */

const API = process.env.API_URL ?? 'http://localhost:4000';
const OWNER = { username: process.env.OWNER_USERNAME ?? 'owner', password: process.env.OWNER_PASSWORD };
let passed = 0;
const check = (name, cond, extra) => {
  if (!cond) { console.error(`FAIL  ${name}`, extra ?? ''); process.exit(1); }
  passed += 1; console.log(`ok    ${name}`);
};
async function json(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const owner = (await json('POST', '/api/auth/login', { body: OWNER })).body.accessToken;
const tag = Date.now().toString(36);
const PASS = 'member-pass-1';
const approve = async (username) => {
  const u = (await json('GET', '/api/admin/users?status=active', { token: owner })).body.users.find((x) => x.username === username);
  await json('POST', `/api/admin/users/${u.id}/approve`, { token: owner });
  return u.id;
};
const login = (name) => json('POST', '/api/auth/login', { body: { username: name, password: PASS } });

const mk = async (name) => {
  const u = `${name}${tag}`;
  await json('POST', '/api/auth/register', { body: { username: u, firstName: name, password: PASS } });
  await approve(u);
  return { u, token: (await login(u)).body.accessToken };
};
const A = await mk('ba'), B = await mk('bb');
const put = (tok, body) =>
  fetch(`${API}/api/backup`, { method: 'PUT', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/octet-stream' }, body });
const get = (tok) => fetch(`${API}/api/backup`, { headers: { Authorization: `Bearer ${tok}` } });

let r = await json('GET', '/api/backup/info', { token: A.token });
check('no backup at first', r.status === 200 && r.body.backup === null, r);
check('random bytes are refused (not our format)', (await put(A.token, Buffer.alloc(100, 1))).status === 400);
const blob = Buffer.concat([Buffer.from('KAYFBK1'), Buffer.alloc(700_000, 5)]);
r = await put(A.token, blob);
check('an encrypted backup is stored', r.status === 200);
r = await json('GET', '/api/backup/info', { token: A.token });
check('info shows its size', r.body.backup.size === blob.length, r.body);
r = await get(A.token);
check('the same bytes come back (several chunks)', r.status === 200 && Buffer.from(await r.arrayBuffer()).equals(blob));
check('another member gets only his own (none)', (await get(B.token)).status === 404);
const blob2 = Buffer.concat([Buffer.from('KAYFBK1'), Buffer.alloc(100, 7)]);
await put(A.token, blob2);
r = await get(A.token);
check('a new backup replaces the old one', Buffer.from(await r.arrayBuffer()).equals(blob2));
check('needs sign-in', (await fetch(`${API}/api/backup`)).status === 401);
r = await json('DELETE', '/api/backup', { token: A.token });
check('deleted', r.status === 204 && (await get(A.token)).status === 404);
console.log(`\nAll ${passed} backup checks passed.`);
