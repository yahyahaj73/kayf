/**
 * Sessions («الجلسات») and last seen («آخر ظهور») against a running test server.
 *   OWNER_PASSWORD=... npm run test:presence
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
async function member(name) {
  const username = `${name}_${tag}`;
  const reg = await json('POST', '/api/auth/register', { body: { username, displayName: name, password: 'member-pass-1' } });
  // Registering signs in; end that session so only the sign-ins below count.
  await json('POST', '/api/auth/logout', { body: { refreshToken: reg.body.refreshToken } });
  const u = (await json('GET', '/api/admin/users?status=active', { token: owner })).body.users.find((x) => x.username === username);
  await json('POST', `/api/admin/users/${u.id}/approve`, { token: owner });
  return { id: u.id, username };
}
const login = (u, device, platform = 'android') =>
  json('POST', '/api/auth/login', {
    body: { username: u.username, password: 'member-pass-1', deviceName: device },
    headers: { 'X-Platform': platform, 'X-App-Version-Name': '0.1.0-build13', 'User-Agent': `test-${device}` },
  }).then((r) => r.body);
const A = await member('a'), B = await member('b'), C = await member('c');
const a1 = await login(A, 'Galaxy S24'), a2 = await login(A, 'Safari iPhone', 'web');
const b = await login(B, 'Pixel 9'), c = await login(C, 'Redmi');

// ---- sessions ----
let r = await json('GET', '/api/sessions', { token: a1.accessToken });
check('two sessions are listed with device, platform and version', r.body.sessions.length === 2 &&
  r.body.sessions.some((s) => s.deviceName === 'Galaxy S24' && s.platform === 'android' && s.appVersion === '0.1.0-build13' && s.ip), r.body);
check('the current session is marked', r.body.sessions.filter((s) => s.current).length === 1 && r.body.sessions.find((s) => s.current).deviceName === 'Galaxy S24');
const other = r.body.sessions.find((s) => !s.current);
r = await json('GET', '/api/sessions', { token: b.accessToken });
check('another member does not see these sessions', !JSON.stringify(r.body).includes('Galaxy S24'));
r = await json('DELETE', `/api/sessions/${other.id}`, { token: b.accessToken });
check('another member cannot end them', r.status === 404, r);
r = await json('DELETE', `/api/sessions/${other.id}`, { token: a1.accessToken });
check('ending a session', r.status === 204, r);
r = await json('GET', '/api/friends', { token: a2.accessToken });
check('…its access token stops working at once', r.status === 401 && r.body.error.code === 'SESSION_ENDED', r);
r = await json('POST', '/api/auth/refresh', { body: { refreshToken: a2.refreshToken } });
check('…and so does its refresh token', r.status === 401, r);
r = await json('POST', '/api/auth/refresh', { body: { refreshToken: a1.refreshToken } });
check('refreshing keeps the same session', r.status === 200 && (await json('GET', '/api/sessions', { token: r.body.accessToken })).body.sessions.length === 1, r);
const a1b = r.body;
const a3 = await login(A, 'Tablet');
r = await json('POST', '/api/sessions/end-others', { token: a1b.accessToken });
check('«إنهاء كل الجلسات الأخرى» ends the others', r.body.ended === 1 && (await json('GET', '/api/friends', { token: a3.accessToken })).status === 401, r);

// ---- last seen ----
const befriend = async (x, xt, y, yt) => {
  await json('POST', '/api/friends/requests', { token: xt, body: { userId: y.id } });
  const req = (await json('GET', '/api/friends/requests', { token: yt })).body.incoming.find((q) => q.user.id === x.id);
  await json('POST', `/api/friends/requests/${req.id}/accept`, { token: yt });
};
await befriend(A, a1b.accessToken, B, b.accessToken);
await befriend(A, a1b.accessToken, C, c.accessToken);
const p = (token, ids) => json('GET', `/api/presence?ids=${ids.join(',')}`, { token }).then((x) => x.body.presence);
let pr = await p(b.accessToken, [A.id, C.id]);
check('friends see exact last seen; non-friends get nothing', pr.length === 1 && pr[0].userId === A.id && 'lastSeen' in pr[0] && pr[0].online === false, pr);

r = await json('PUT', '/api/privacy/last-seen', { token: a1b.accessToken, body: { mode: 'nobody', always: [C.id] } });
check('A hides last seen from everyone except C', r.body.lastSeen.mode === 'nobody' && r.body.lastSeen.always[0].id === C.id, r.body);
pr = await p(b.accessToken, [A.id]);
check('B now sees only an approximate status for A', pr[0].approx === 'recently' && !('lastSeen' in pr[0]), pr);
pr = await p(c.accessToken, [A.id]);
check('C (exception) still sees A exactly', 'lastSeen' in pr[0], pr);
pr = await p(a1b.accessToken, [B.id, C.id]);
check('reciprocal: A sees B only approximately, C exactly', pr.find((x) => x.userId === B.id).approx && 'lastSeen' in pr.find((x) => x.userId === C.id), pr);
r = await json('PUT', '/api/privacy/last-seen', { token: a1b.accessToken, body: { mode: 'friends', never: [B.id] } });
pr = await p(b.accessToken, [A.id]);
check('«إخفاء دائماً عن» hides from that friend only', pr[0].approx && (await p(c.accessToken, [A.id]))[0].lastSeen !== undefined, pr);
r = await json('PUT', '/api/privacy/last-seen', { token: a1b.accessToken, body: { mode: 'friends', never: [owner ? '00000000-0000-4000-8000-000000000000' : ''] } });
check('exceptions must be friends', r.status === 403, r);

// online through the live channel
const ws = new WebSocket(API.replace(/^http/, 'ws') + '/api/chat/ws');
await new Promise((res) => (ws.onopen = res));
ws.send(JSON.stringify({ type: 'auth', token: c.accessToken }));
await new Promise((res) => setTimeout(res, 400));
pr = await p(a1b.accessToken, [C.id]);
check('C shows «متصل الآن» while the app is open', pr[0].online === true, pr);
ws.close();
await new Promise((res) => setTimeout(res, 400));
pr = await p(a1b.accessToken, [C.id]);
check('…and a fresh last seen after closing it', pr[0].online === false && Date.now() - Date.parse(pr[0].lastSeen) < 10_000, pr);

// The real phone IP (Cloudflare's header, trusted only via a private proxy) and
// the phone name sent on every request.
{
  const e = await member('ipcheck');
  const login = await json('POST', '/api/auth/login', {
    body: { username: e.username, password: 'member-pass-1' },
    headers: { 'CF-Connecting-IP': '203.0.113.77', 'X-Device-Name': encodeURIComponent('HONOR Magic6 Pro'), 'X-App-Version-Name': '0.1.0-build20' },
  });
  let s = (await json('GET', '/api/sessions', { token: login.body.accessToken })).body.sessions[0];
  check('the session shows the real phone IP from Cloudflare', s.ip === '203.0.113.77', s);
  check('…the phone name and app version', s.deviceName === 'HONOR Magic6 Pro' && s.appVersion === '0.1.0-build20', s);
  r = await json('GET', '/api/sessions', { token: login.body.accessToken, headers: { 'CF-Connecting-IP': 'not-an-ip' } });
  check('a malformed IP header is ignored', r.status === 200, r);
}

console.log(`\nAll ${passed} session and last-seen checks passed.`);
