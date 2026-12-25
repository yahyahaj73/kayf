/**
 * End-to-end smoke test against a running server with a fresh database and
 * an owner account already created.
 *
 *   API_URL=http://localhost:4000 OWNER_USERNAME=owner OWNER_PASSWORD=... npm run smoke
 *
 * Exits non-zero on the first failed check.
 */
const API = process.env.API_URL ?? 'http://localhost:4000';
const OWNER = { username: process.env.OWNER_USERNAME ?? 'owner', password: process.env.OWNER_PASSWORD };
if (!OWNER.password) {
  console.error('Set OWNER_PASSWORD');
  process.exit(1);
}

let passed = 0;
function check(name, cond, extra) {
  if (!cond) {
    console.error(`FAIL  ${name}`, extra ?? '');
    process.exit(1);
  }
  passed += 1;
  console.log(`ok    ${name}`);
}

async function call(method, path, { token, body } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  return { status: res.status, body: json };
}

const run = Date.now().toString(36);
const ahmed = { username: `ahmed_${run}`, displayName: 'أحمد', password: 'ahmed-pass-1' };
const sara = { username: `sara_${run}`, displayName: 'سارة', password: 'sara-pass-1' };

// ---- Registration and approval ----
let r = await call('POST', '/api/auth/register', { body: ahmed });
check('register → active and signed in at once', r.status === 201 && r.body.status === 'active' && !!r.body.accessToken && !!r.body.refreshToken && r.body.user.role === 'member', r);
const fresh = await call('GET', '/api/auth/me', { token: r.body.accessToken });
check('…the new session works', fresh.status === 200 && fresh.body.user.username === ahmed.username, fresh);

r = await call('POST', '/api/auth/register', { body: { ...ahmed, username: ahmed.username.toUpperCase() } });
check('duplicate username (any case) → 409', r.status === 409 && r.body.error.code === 'USERNAME_TAKEN', r);

r = await call('POST', '/api/auth/register', { body: { ...sara, password: 'short' } });
check('weak password → 400', r.status === 400, r);

r = await call('POST', '/api/auth/register', { body: sara });
check('register second user', r.status === 201, r);

r = await call('POST', '/api/auth/login', { body: ahmed });
check('a new user logs in without approval', r.status === 200, r);

r = await call('POST', '/api/auth/login', { body: { username: 'nobody_here', password: 'whatever1' } });
check('unknown user → generic INVALID_CREDENTIALS', r.status === 401 && r.body.error.code === 'INVALID_CREDENTIALS', r);

r = await call('POST', '/api/auth/login', { body: OWNER });
check('owner logs in', r.status === 200 && r.body.user.role === 'owner', r);
const ownerToken = r.body.accessToken;

r = await call('GET', '/api/admin/stats', { token: ownerToken });
check('owner sees the member count', r.status === 200 && r.body.active >= 2 && r.body.pending === 0, r);

r = await call('GET', '/api/admin/users?status=active', { token: ownerToken });
const pendingA = r.body.users.find((u) => u.username === ahmed.username);
const pendingS = r.body.users.find((u) => u.username === sara.username);
check('members list has both users', !!pendingA && !!pendingS, r);
check('admin list never contains password data', !JSON.stringify(r.body).includes('argon2') && !('passwordHash' in pendingA));


// ---- Login, tokens ----
r = await call('POST', '/api/auth/login', { body: ahmed });
check('member logs in', r.status === 200 && r.body.accessToken && r.body.refreshToken, r);
let ahmedToken = r.body.accessToken;
let ahmedRefresh = r.body.refreshToken;

r = await call('GET', '/api/admin/stats', { token: ahmedToken });
check('member cannot open admin panel', r.status === 403 && r.body.error.code === 'OWNER_ONLY', r);

r = await call('POST', '/api/auth/refresh', { body: { refreshToken: ahmedRefresh } });
check('refresh rotates tokens', r.status === 200 && r.body.refreshToken !== ahmedRefresh, r);
const oldRefresh = ahmedRefresh;
ahmedRefresh = r.body.refreshToken;
ahmedToken = r.body.accessToken;

r = await call('POST', '/api/auth/refresh', { body: { refreshToken: oldRefresh } });
check('reusing an old refresh token is rejected', r.status === 401 && r.body.error.code === 'TOKEN_REUSED', r);

r = await call('POST', '/api/auth/refresh', { body: { refreshToken: ahmedRefresh } });
check('…and kills the whole session (stolen-token protection)', r.status === 401, r);

r = await call('POST', '/api/auth/login', { body: ahmed });
ahmedToken = r.body.accessToken;
r = await call('POST', '/api/auth/login', { body: sara });
const saraToken = r.body.accessToken;

// ---- Search ----
r = await call('GET', `/api/users/search?username=${sara.username.slice(0, -2)}`, { token: ahmedToken });
check('partial username finds nothing', r.status === 200 && r.body.user === null, r);

r = await call('GET', `/api/users/search?username=${sara.username.toUpperCase()}`, { token: ahmedToken });
check('exact username finds user (case-insensitive)', r.body.user?.username === sara.username && r.body.user.relation === 'none', r);
const saraId = r.body.user.id;
check('search result exposes no role/status', !('role' in r.body.user) && !('status' in r.body.user));

// ---- Friend requests ----
r = await call('POST', '/api/friends/requests', { token: ahmedToken, body: { userId: saraId } });
check('send friend request', r.body.relation === 'outgoing', r);

r = await call('GET', '/api/friends/requests', { token: saraToken });
const incoming = r.body.incoming.find((x) => x.user.username === ahmed.username);
check('sara sees incoming request', !!incoming, r);

r = await call('POST', `/api/friends/requests/${incoming.id}/decline`, { token: saraToken });
check('sara declines', r.status === 200, r);

r = await call('GET', `/api/users/search?username=${sara.username}`, { token: ahmedToken });
check('decline is silent: ahmed still sees "outgoing"', r.body.user.relation === 'outgoing', r);

r = await call('GET', '/api/friends', { token: ahmedToken });
check('no friendship after decline', r.body.friends.length === 0, r);

// Sara changes her mind and adds Ahmed.
r = await call('GET', `/api/users/search?username=${ahmed.username}`, { token: saraToken });
const ahmedId = r.body.user.id;
r = await call('POST', '/api/friends/requests', { token: saraToken, body: { userId: ahmedId } });
check('sara sends request back', r.body.relation === 'outgoing', r);

r = await call('GET', '/api/friends/requests', { token: ahmedToken });
const back = r.body.incoming.find((x) => x.user.username === sara.username);
r = await call('POST', `/api/friends/requests/${back.id}/accept`, { token: ahmedToken });
check('ahmed accepts', r.body.relation === 'friend', r);

r = await call('GET', '/api/friends', { token: saraToken });
check('both are friends', r.body.friends.some((f) => f.username === ahmed.username), r);

// ---- Block ----
r = await call('POST', '/api/blocks', { token: saraToken, body: { userId: ahmedId } });
check('sara blocks ahmed', r.status === 204, r);
r = await call('GET', '/api/friends', { token: ahmedToken });
check('block removes friendship', r.body.friends.length === 0, r);
r = await call('POST', '/api/friends/requests', { token: ahmedToken, body: { userId: saraId } });
check('blocked user gets a fake "sent" (blocker stays hidden)', r.status === 200 && r.body.relation === 'outgoing', r);
r = await call('GET', '/api/friends/requests', { token: saraToken });
check('…and sara receives nothing', !r.body.incoming.some((x) => x.user.username === ahmed.username), r);
await call('DELETE', `/api/blocks/${ahmedId}`, { token: saraToken });

// ---- Temporary password ----
r = await call('POST', `/api/admin/users/${ahmedId}/temp-password`, { token: ownerToken, body: { password: 'short' } });
check('typed temp password: too short is refused', r.status === 400, r);
r = await call('POST', `/api/admin/users/${ahmedId}/temp-password`, { token: ownerToken, body: { password: 'Owner-typed-123' } });
check('owner can type the temp password himself', r.status === 200 && r.body.tempPassword === 'Owner-typed-123', r);
r = await call('POST', '/api/auth/login', { body: { username: ahmed.username, password: 'Owner-typed-123' } });
check('…and it signs in (must change)', r.status === 200 && r.body.user.mustChangePassword === true, r);
r = await call('POST', `/api/admin/users/${ahmedId}/temp-password`, { token: ownerToken });
check('owner issues a temp password', r.status === 200 && /^[\w]{4}-[\w]{4}-[\w]{4}$/.test(r.body.tempPassword), r);
const temp = r.body.tempPassword;

r = await call('GET', '/api/friends', { token: ahmedToken });
check('old session is signed out immediately', r.status === 401, r);

r = await call('POST', '/api/auth/login', { body: { ...ahmed } });
check('old password no longer works', r.status === 401, r);

r = await call('POST', '/api/auth/login', { body: { username: ahmed.username, password: temp } });
check('login with temp password → must change', r.status === 200 && r.body.user.mustChangePassword === true, r);
const tempToken = r.body.accessToken;

r = await call('GET', '/api/friends', { token: tempToken });
check('everything blocked until password is changed', r.status === 403 && r.body.error.code === 'PASSWORD_CHANGE_REQUIRED', r);

r = await call('POST', '/api/auth/change-password', {
  token: tempToken,
  body: { currentPassword: temp, newPassword: 'ahmed-new-pass-2' },
});
check('change password', r.status === 200 && r.body.user.mustChangePassword === false, r);
ahmedToken = r.body.accessToken;

r = await call('GET', '/api/friends', { token: ahmedToken });
check('app works with the new password', r.status === 200, r);

// ---- Suspend ----
r = await call('POST', `/api/admin/users/${ahmedId}/suspend`, { token: ownerToken });
check('owner suspends ahmed', r.body.user.status === 'suspended', r);
r = await call('GET', '/api/friends', { token: ahmedToken });
check('suspension takes effect immediately', r.status === 401 || r.status === 403, r);
r = await call('POST', '/api/auth/login', { body: { username: ahmed.username, password: 'ahmed-new-pass-2' } });
check('suspended user cannot log in', r.status === 403 && r.body.error.code === 'ACCOUNT_SUSPENDED', r);

r = await call('POST', `/api/admin/users/${ahmedId}/unsuspend`, { token: ownerToken });
check('owner reactivates', r.body.user.status === 'active', r);

// ---- Owner protection ----
r = await call('GET', '/api/auth/me', { token: ownerToken });
r = await call('POST', `/api/admin/users/${r.body.user.id}/suspend`, { token: ownerToken });
check('owner account cannot be suspended', r.status === 403 && r.body.error.code === 'CANNOT_MODIFY_OWNER', r);

// ---- Lockout ----
for (let i = 0; i < 5; i += 1) {
  await call('POST', '/api/auth/login', { body: { username: sara.username, password: 'wrong-password' } });
}
r = await call('POST', '/api/auth/login', { body: sara });
check('5 wrong passwords lock the account', r.status === 423 || r.status === 429, r);

// ---- Hardening ----
r = await call('GET', '/api/friends');
check('no token → 401', r.status === 401, r);
r = await call('GET', '/api/friends', { token: 'abc.def.ghi' });
check('forged token → 401', r.status === 401, r);
const health = await fetch(API + '/health');
check('security headers present', !!health.headers.get('strict-transport-security') && !health.headers.get('x-powered-by'));

console.log(`\nAll ${passed} checks passed.`);
