/**
 * Profile photo / cover (who sees them), profile colour, against a running test server.
 *   OWNER_PASSWORD=... npm run test:profile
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
const A = await mk('amal'), B = await mk('badr'), C = await mk('camil');
// A and B are friends; C is not.
await json('POST', '/api/friends/requests', { token: A.token, body: { userId: B.id } });
const rq = (await json('GET', '/api/friends/requests', { token: B.token })).body.incoming[0];
await json('POST', `/api/friends/requests/${rq.id}/accept`, { token: B.token });

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const put = (tok, kind, buf, type = 'image/jpeg') =>
  fetch(`${API}/api/profile/photo/${kind}`, { method: 'PUT', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': type }, body: buf });
const get = (tok, id, kind) => fetch(`${API}/api/profile/${id}/photo/${kind}`, { headers: { Authorization: `Bearer ${tok}` } });

let r = await put(A.token, 'avatar', Buffer.from('<svg>not a photo</svg>'));
check('a file that is not a real image is refused', r.status === 400);
r = await put(A.token, 'avatar', Buffer.alloc(2 * 1024 * 1024 + 10, 0xff));
check('a photo over 2 MB is refused', r.status === 413 || r.status === 400, r.status);
r = await put(A.token, 'avatar', jpeg);
const v1 = (await r.json()).v;
check('profile photo uploaded (version 1)', r.status === 200 && v1 === 1, v1);
r = await put(A.token, 'cover', jpeg);
check('cover uploaded', r.status === 200);
r = await put(A.token, 'avatar', jpeg);
check('a new photo gets a new version', (await r.json()).v === 2);

let me = (await json('GET', '/api/auth/me', { token: A.token })).body;
me = me.user ?? me;
check('my account shows the versions + default «أصدقائي»', me.avatarV === 2 && me.coverV === 1 && me.photoVisibility === 'friends', me);

// Default «أصدقائي»
check('a friend sees the photo', (await get(B.token, A.id, 'avatar')).status === 200);
check('…with the right type', (await get(B.token, A.id, 'avatar')).headers.get('content-type') === 'image/jpeg');
check('a non-friend does not', (await get(C.token, A.id, 'avatar')).status === 404);
let fr = (await json('GET', '/api/friends', { token: B.token })).body.friends.find((f) => f.id === A.id);
check('friends list carries the versions', fr.avatarV === 2 && fr.coverV === 1, fr);
let s = (await json('GET', `/api/users/search?username=${A.u}`, { token: C.token })).body;
s = s.user ?? s;
check('search by a non-friend: no photo version', s && s.avatarV === null, s);

// «الجميع»
r = await json('PUT', '/api/profile/settings', { token: A.token, body: { photoVisibility: 'everyone', color: 'sunset' } });
check('privacy «الجميع» + colour saved', r.status === 204, r);
check('now a non-friend sees it', (await get(C.token, A.id, 'avatar')).status === 200);
s = (await json('GET', `/api/users/search?username=${A.u}`, { token: C.token })).body;
s = s.user ?? s;
check('…and search shows the version + colour', s.avatarV === 2 && s.color === 'sunset', s);

// «لا أحد»
await json('PUT', '/api/profile/settings', { token: A.token, body: { photoVisibility: 'nobody' } });
check('«لا أحد»: a friend no longer sees it', (await get(B.token, A.id, 'avatar')).status === 404);
fr = (await json('GET', '/api/friends', { token: B.token })).body.friends.find((f) => f.id === A.id);
check('…friends list hides the versions but keeps the colour', fr.avatarV === null && fr.coverV === null && fr.color === 'sunset', fr);
check('…I still see my own', (await get(A.token, A.id, 'cover')).status === 200);
let p = (await json('GET', `/api/profile/${A.id}`, { token: B.token })).body;
check('friend profile: colour, no photo', p.color === 'sunset' && p.avatarV === null, p);
check('profile of a non-friend is not found', (await json('GET', `/api/profile/${A.id}`, { token: C.token })).status === 404);

// Blocking hides it even with «الجميع»
await json('PUT', '/api/profile/settings', { token: A.token, body: { photoVisibility: 'everyone' } });
r = await json('POST', `/api/blocks`, { token: A.token, body: { userId: C.id } });
check('A blocks C', r.status === 204 || r.status === 200 || r.status === 201, r);
check('blocked: no photo even with «الجميع»', (await get(C.token, A.id, 'avatar')).status === 404);

r = await json('PUT', '/api/profile/settings', { token: A.token, body: { color: 'Bad Colour!' } });
check('a bad colour key is refused', r.status === 400, r);
r = await fetch(`${API}/api/profile/photo/avatar`, { method: 'DELETE', headers: { Authorization: `Bearer ${A.token}` } });
check('photo removed', r.status === 204);
check('…and gone for everyone', (await get(B.token, A.id, 'avatar')).status === 404);
me = (await json('GET', '/api/auth/me', { token: A.token })).body;
me = me.user ?? me;
check('…version cleared', me.avatarV === null && me.coverV === 1, me);

console.log(`\nAll ${passed} profile checks passed.`);
