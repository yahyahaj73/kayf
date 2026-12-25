/**
 * «الحساب» (names, bio, username — also the sign-in name) and the names
 * members give their friends, against a running test server.
 *   OWNER_PASSWORD=... npm run test:account   (server started with PUSH_TEST_LOG)
 */
import { readFileSync, writeFileSync } from 'fs';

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

// --- Registration and sign-in: username + password only ---
const pub = `sara${tag}`;
let r = await json('POST', '/api/auth/register', { body: { username: pub, firstName: 'سارة', lastName: 'أحمد', password: PASS } });
check('register with username + first / last name', r.status === 201, r);
const saraId = await approve(pub);
r = await login(pub);
check('the username signs in', r.status === 200, r);
let sara = r.body.accessToken;
check('names are split, display name joined', r.body.user.firstName === 'سارة' && r.body.user.lastName === 'أحمد' && r.body.user.displayName === 'سارة أحمد', r.body.user);
check('nobody is asked to choose a login name any more', r.body.user.mustChooseLoginName === false, r.body.user);
r = await login(pub.toUpperCase());
check('sign-in ignores letter case', r.status === 200, r);
r = await json('POST', '/api/auth/register', { body: { loginName: `s.old_${tag}`, username: `oldapp${tag}`, firstName: 'x', password: PASS } });
check('build 21-23 apps (still sending a loginName) can register', r.status === 201, r);
await approve(`oldapp${tag}`);
check('…and sign in with the username', (await login(`oldapp${tag}`)).status === 200);
check('…not with the ignored loginName', (await login(`s.old_${tag}`)).status === 401);
r = await json('POST', '/api/auth/register', { body: { username: pub.toUpperCase(), firstName: 'x', password: PASS } });
check('a taken username (any case) is refused on register', r.status === 409 && r.body.error.code === 'USERNAME_TAKEN', r);

// --- Older apps: one username and a display name ---
const old = `old_${tag}`;
await json('POST', '/api/auth/register', { body: { username: old, displayName: 'قديم', password: PASS } });
const oldId = await approve(old);
r = await login(old);
check('older apps still register and sign in', r.status === 200, r);
let oldTok = r.body.accessToken;
r = await json('PUT', '/api/account/login-name', { token: oldTok, body: { loginName: `secret_${tag}`, password: PASS } });
check('the login-name endpoint is gone', r.status === 404, r);

// --- Profile and username ---
r = await json('PUT', '/api/account/profile', { token: sara, body: { firstName: 'سارة', lastName: '', bio: 'بضع كلمات عني' } });
check('profile saved (first name, empty last name, bio)', r.status === 200 && r.body.user.displayName === 'سارة' && r.body.user.bio === 'بضع كلمات عني', r);
r = await json('PUT', '/api/account/profile', { token: sara, body: { firstName: 'س', bio: 'x'.repeat(141) } });
check('a bio over 140 characters is refused', r.status === 400, r);
const status = async (u, token = sara) => (await json('GET', `/api/account/username-status?u=${encodeURIComponent(u)}`, { token })).body.status;
check('username status: my own', (await status(pub)) === 'mine');
check('username status: someone else’s → taken («محجوز»)', (await status(pub, oldTok)) === 'taken');
check('username status: free', (await status(`free${tag}`)) === 'available');
check('username status: too short', (await status('ab')) === 'invalid');
check('username status: digits only', (await status('12345')) === 'invalid');
check('username status: underscore not allowed', (await status('a_b_c')) === 'invalid');
r = await json('PUT', '/api/account/username', { token: oldTok, body: { username: pub.toUpperCase() } });
check('a taken username (any case) is refused', r.status === 409 && r.body.error.code === 'USERNAME_TAKEN', r);
r = await json('PUT', '/api/account/username', { token: sara, body: { username: `sarah${tag}` } });
check('a valid new username is saved', r.status === 200, r);
check('…the new username signs in', (await login(`sarah${tag}`)).status === 200);
check('…the old one no longer does', (await login(pub)).status === 401);
r = await json('PUT', '/api/account/username', { token: oldTok, body: { username: `secret${tag}` } });
check('he changes his username too', r.status === 200, r);
const saraPub = `sarah${tag}`;

// --- Names I give my friends ---
await json('POST', '/api/friends/requests', { token: sara, body: { userId: oldId } });
const inc = (await json('GET', '/api/friends/requests', { token: oldTok })).body.incoming;
await json('POST', `/api/friends/requests/${inc[0].requestId ?? inc[0].id}/accept`, { token: oldTok });
r = await json('PUT', `/api/friends/${oldId}/name`, { token: sara, body: { name: 'جاري أبو محمد' } });
check('sara names her friend', r.status === 204, r);
let friends = (await json('GET', '/api/friends', { token: sara })).body.friends;
check('sara sees her name for him', friends[0].displayName === 'جاري أبو محمد' && friends[0].realName === 'قديم' && friends[0].customName === 'جاري أبو محمد', friends);
check('…with his public username (for his profile)', friends[0].username === `secret${tag}`, friends[0]);
friends = (await json('GET', '/api/friends', { token: oldTok })).body.friends;
check('he sees her real name and bio (he gave her no name)', friends[0].displayName === 'سارة' && friends[0].bio === 'بضع كلمات عني' && friends[0].customName === null, friends);
r = await json('PUT', `/api/friends/${saraId}/name`, { token: owner, body: { name: 'x' } });
check('only friends can be named', r.status === 404, r);

// Notifications use the name the recipient gave the sender.
const LOG = process.env.PUSH_TEST_LOG ?? '/tmp/push.log';
writeFileSync(LOG, '');
// (the notification itself is covered in test:push; here only the name)
await json('PUT', '/api/push/subscription', { token: sara, body: { kind: 'fcm', token: 'fcm-token-' + 'n'.repeat(40) } });
const dev = async (tok) => {
  const { generateKeyPairSync, sign, randomBytes } = await import('crypto');
  const unpadded = (b) => b.toString('base64').replace(/=+$/, '');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const s = (m) => unpadded(sign(null, Buffer.from(m), privateKey));
  const identityKey = unpadded(randomBytes(32));
  const k = (id) => { const key = unpadded(randomBytes(32)); return { id, key, signature: s(key) }; };
  const r = await json('PUT', '/api/chat/device', { token: tok, body: {
    identityKey, signingKey: unpadded(publicKey.export({ format: 'der', type: 'spki' }).subarray(12)),
    identitySignature: s(identityKey), fallbackKey: k('fb'), oneTimeKeys: [k('k1')],
  } });
  return r.body.deviceId;
};
const saraDev = await dev(sara);
await dev(oldTok);
r = await json('POST', '/api/chat/messages', { token: oldTok, body: { to: saraId, deviceId: saraDev, clientId: 'c' + tag, kind: 0, body: Buffer.from('x'.repeat(40)).toString('base64'), notify: true } });
await new Promise((res) => setTimeout(res, 500));
const log = readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
check('a notification uses the name the recipient gave the sender', log.length === 1 && log[0].body === 'رسالة جديدة من جاري أبو محمد', { r, log });
await json('PUT', `/api/friends/${oldId}/name`, { token: sara, body: { name: null } });
friends = (await json('GET', '/api/friends', { token: sara })).body.friends;
check('clearing the name shows his own name again', friends[0].displayName === 'قديم' && friends[0].customName === null, friends);
void saraPub;

// --- «حذف حسابي» ---
r = await json('DELETE', '/api/account', { token: oldTok, body: { password: 'wrong-pass-1' } });
check('deleting the account needs the right password', r.status === 401, r);
r = await json('DELETE', '/api/account', { token: owner, body: { password: process.env.OWNER_PASSWORD } });
check('the owner cannot delete his own account', r.status === 400 && r.body.error.code === 'OWNER_CANNOT_DELETE', r);
r = await json('DELETE', '/api/account', { token: oldTok, body: { password: PASS } });
check('a member deletes his account', r.status === 204, r);
check('…his session stops working at once', (await json('GET', '/api/friends', { token: oldTok })).status === 401);
check('…he can no longer sign in', (await login(`secret${tag}`)).status === 401);
r = await json('GET', '/api/friends', { token: sara });
check('his friend no longer has him as a friend', !r.body.friends.some((f) => f.id === oldId), r.body);
check('…but sees him under `deleted` with his name (for the old chat)', r.body.deleted.some((d) => d.id === oldId && d.displayName === 'قديم'), r.body);
r = await json('GET', `/api/account/username-status?u=secret${tag}`, { token: sara });
check('his username is free again', r.body.status === 'available', r.body);

console.log(`\nAll ${passed} account checks passed.`);
