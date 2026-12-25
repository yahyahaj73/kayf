/**
 * Stories: ciphertext only to the chosen friends, views for the owner, pin, expiry.
 *   OWNER_PASSWORD=... npm run test:stories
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
  const id = await approve(u);
  return { id, u, token: (await login(u)).body.accessToken };
};
const befriend = async (X, Y) => {
  await json('POST', '/api/friends/requests', { token: X.token, body: { userId: Y.id } });
  const rq = (await json('GET', '/api/friends/requests', { token: Y.token })).body.incoming.find((x) => x.user.id === X.id);
  await json('POST', `/api/friends/requests/${rq.id}/accept`, { token: Y.token });
};
const A = await mk('sa'), B = await mk('sb'), C = await mk('sc'), D = await mk('sd');
await befriend(A, B); await befriend(A, C);
const raw = (method, path, tok, body) =>
  fetch(API + path, { method, headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/octet-stream' }, body });
const cipher = Buffer.alloc(5000, 9);

let r = await raw('POST', `/api/stories?hours=24&audience=${B.id},${D.id}`, A.token, cipher);
let st = await r.json();
check('A posts a story to B (D is not a friend: dropped)', r.status === 201 && st.audience.length === 1 && st.audience[0] === B.id, st);
r = await raw('POST', `/api/stories?hours=24&audience=${D.id}`, A.token, cipher);
check('an audience with no friends is refused', r.status === 400);
r = await raw('POST', `/api/stories?hours=5&audience=${B.id}`, A.token, cipher);
check('only 12 / 24 / 48 hours', r.status === 400);

const get = (tok) => fetch(`${API}/api/stories/${st.id}/file`, { headers: { Authorization: `Bearer ${tok}` } });
r = await get(B.token);
check('B fetches the ciphertext', r.status === 200 && Buffer.from(await r.arrayBuffer()).equals(cipher));
check('C (a friend, not chosen) cannot', (await get(C.token)).status === 404);
check('D (not a friend) cannot', (await get(D.token)).status === 404);

r = await json('POST', `/api/stories/${st.id}/view`, { token: B.token });
check('B marks it viewed', r.status === 204, r);
check('C cannot mark it viewed', (await json('POST', `/api/stories/${st.id}/view`, { token: C.token })).status === 404);
r = await json('GET', `/api/stories/${st.id}/views`, { token: A.token });
check('A sees who viewed it', r.body.views.length === 1 && r.body.views[0].id === B.id, r.body);
check('B cannot see the viewers', (await json('GET', `/api/stories/${st.id}/views`, { token: B.token })).status === 404);

r = await json('POST', '/api/stories/alive', { token: A.token, body: { ids: [st.id] } });
check('alive: the owner gets the view count', r.body.alive[0].views === 1, r.body);
r = await json('POST', '/api/stories/alive', { token: B.token, body: { ids: [st.id] } });
check('alive: a viewer gets no count', r.body.alive.length === 1 && r.body.alive[0].views === undefined, r.body);

r = await json('PUT', `/api/stories/${st.id}/pin`, { token: A.token, body: { pinned: true } });
check('A pins it to the profile', r.status === 204, r);
check('B cannot pin it', (await json('PUT', `/api/stories/${st.id}/pin`, { token: B.token, body: { pinned: false } })).status === 404);

// Text story (no file)
r = await raw('POST', `/api/stories?hours=12&audience=${B.id},${C.id}`, A.token, Buffer.alloc(0));
const txt = await r.json();
check('a text story has no file', r.status === 201 && (await fetch(`${API}/api/stories/${txt.id}/file`, { headers: { Authorization: `Bearer ${B.token}` } })).status === 404);

// Unfriend hides it at once
await json('DELETE', `/api/friends/${B.id}`, { token: A.token });
check('after unfriending, B can no longer fetch it', (await get(B.token)).status === 404);

r = await json('DELETE', `/api/stories/${txt.id}`, { token: A.token });
check('A deletes a story', r.status === 204);
r = await json('POST', '/api/stories/alive', { token: A.token, body: { ids: [txt.id, st.id] } });
check('…it is gone; the pinned one stays', r.body.alive.length === 1 && r.body.alive[0].id === st.id, r.body);

console.log(`\nAll ${passed} story checks passed.`);
