/**
 * Notifications test. The server must be started with PUSH_TEST_LOG=<file>
 * (notifications are written there instead of being sent):
 *   PUSH_TEST_LOG=/tmp/push.log API_URL=... OWNER_PASSWORD=... npm run test:push
 */
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import WebSocket from 'ws';

const API = process.env.API_URL ?? 'http://localhost:4000';
const OWNER = { username: process.env.OWNER_USERNAME ?? 'owner', password: process.env.OWNER_PASSWORD };
let passed = 0;
const check = (name, cond, extra) => {
  if (!cond) { console.error(`FAIL  ${name}`, extra ?? ''); process.exit(1); }
  passed += 1; console.log(`ok    ${name}`);
};
async function json(method, path, { token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const unpadded = (b) => b.toString('base64').replace(/=+$/, '');

/** A fake device: real Ed25519 signing key, random Curve25519-sized keys. */
function device() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const signingKey = unpadded(publicKey.export({ format: 'der', type: 'spki' }).subarray(12));
  const s = (m) => unpadded(sign(null, Buffer.from(m), privateKey));
  const identityKey = unpadded(randomBytes(32));
  const k = (id) => { const key = unpadded(randomBytes(32)); return { id, key, signature: s(key) }; };
  return { signingKey, identityKey, identitySignature: s(identityKey), k, s };
}

const owner = (await json('POST', '/api/auth/login', { body: OWNER })).body.accessToken;
check('owner logs in', !!owner);

async function member(tag) {
  const username = `${tag}_${Date.now().toString(36)}`;
  await json('POST', '/api/auth/register', { body: { username, displayName: tag, password: 'member-pass-1' } });
  const pending = await json('GET', '/api/admin/users?status=active', { token: owner });
  const u = pending.body.users.find((x) => x.username === username);
  await json('POST', `/api/admin/users/${u.id}/approve`, { token: owner });
  const token = (await json('POST', '/api/auth/login', { body: { username, password: 'member-pass-1' } })).body.accessToken;
  return { id: u.id, token, username };
}
const alice = await member('alice'), bob = await member('bob'), eve = await member('eve');

// Friends: alice ↔ bob. eve is nobody's friend.
await json('POST', '/api/friends/requests', { token: alice.token, body: { userId: bob.id } });
const reqs = await json('GET', '/api/friends/requests', { token: bob.token });
await json('POST', `/api/friends/requests/${reqs.body.incoming[0].requestId ?? reqs.body.incoming[0].id}/accept`, { token: bob.token });
const fr = await json('GET', '/api/friends', { token: alice.token });
check('alice and bob are friends', JSON.stringify(fr.body).includes(bob.id), fr.body);

// ---- devices + keys ----
const A = device(), B = device();
const reg = (d, token, n = 3) =>
  json('PUT', '/api/chat/device', {
    token,
    body: {
      identityKey: d.identityKey, signingKey: d.signingKey, identitySignature: d.identitySignature,
      fallbackKey: d.k('fb'), oneTimeKeys: Array.from({ length: n }, (_, i) => d.k(`k${i}`)),
    },
  });
let r = await json('PUT', '/api/chat/device', {
  token: alice.token,
  body: { identityKey: A.identityKey, signingKey: A.signingKey, identitySignature: B.identitySignature, fallbackKey: A.k('fb'), oneTimeKeys: [] },
});
check('a device whose signature does not match is rejected', r.status === 400 && r.body.error.code === 'BAD_KEY_SIGNATURE', r);
r = await reg(A, alice.token);
const aDev = r.body.deviceId;
check('alice registers her device', r.status === 200 && r.body.changed === true, r);
r = await reg(A, alice.token);
check('registering the same keys again keeps the device', r.body.deviceId === aDev && r.body.changed === false, r);
r = await reg(B, bob.token, 2);
const bDev = r.body.deviceId;
check('bob registers his device', r.status === 200, r);


const LOG = process.env.PUSH_TEST_LOG ?? '/tmp/push.log';
writeFileSync(LOG, '');
const logged = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (notify) =>
  json('POST', '/api/chat/messages', {
    token: alice.token,
    body: { to: bob.id, deviceId: bDev, clientId: randomUUID().replace(/-/g, ''), kind: 0, body: unpadded(randomBytes(40)), ...(notify === undefined ? {} : { notify }) },
  });

r = await json('GET', '/api/push/config', { token: bob.token });
check('push config gives a Web Push public key', /^[A-Za-z0-9_-]{80,90}$/.test(r.body.webPushKey), r.body);
const key1 = r.body.webPushKey;
r = await json('GET', '/api/push/config', { token: alice.token });
check('the Web Push key is stable', r.body.webPushKey === key1);
r = await json('GET', '/api/push/config');
check('push config needs sign-in', r.status === 401, r);

r = await json('PUT', '/api/push/subscription', { token: bob.token, body: { kind: 'webpush', endpoint: 'https://evil.example.com/x', p256dh: 'abc', auth: 'abc' } });
check('a Web Push endpoint outside the browser push services is refused', r.status === 400, r);
r = await json('PUT', '/api/push/subscription', { token: bob.token, body: { kind: 'fcm', token: 'short' } });
check('a malformed FCM token is refused', r.status === 400, r);

const fcmToken = 'fcm-token-' + 'x'.repeat(40);
r = await json('PUT', '/api/push/subscription', { token: bob.token, body: { kind: 'fcm', token: fcmToken } });
check('bob registers his phone for notifications', r.status === 204, r);

r = await msg(true);
await wait(500);
let l = logged();
check('a message while bob is away → one notification', l.length === 1 && l[0].token === fcmToken, l);
check('the notification names only the sender', l[0].body === 'رسالة جديدة من alice' && l[0].title === 'كيف' && !JSON.stringify(l[0]).includes('body":"' + 'x'), l[0]);
check('notifications from one friend share a tag (they replace each other)', l[0].tag === `chat-${alice.id}`, l[0]);

await msg(false);
await msg(undefined);
await wait(500);
check('receipts and deletes (notify false/missing) never notify', logged().length === 1, logged());

// A call offer rings even while the app is open (the socket may be paused).
r = await msg('call');
await wait(500);
l = logged();
check('a call offer → «📞 مكالمة من …» on the calls channel', l.length === 2 && l[1].body === '📞 مكالمة من alice' && l[1].call === true && l[1].tag === `call-${alice.id}`, l);
writeFileSync(LOG, logged().slice(0, 1).map((x) => JSON.stringify(x)).join('\n') + '\n');

// Bob opens the app: live channel connected → no notification.
const ws = new WebSocket(API.replace(/^http/, 'ws') + '/api/chat/ws');
await new Promise((res) => ws.on('open', res));
ws.send(JSON.stringify({ type: 'auth', token: bob.token }));
await new Promise((res) => ws.on('message', (d) => JSON.parse(String(d)).type === 'ready' && res()));
await msg(true);
await wait(500);
check('no notification while bob is in the app', logged().length === 1, logged());
ws.close();
await wait(500);
await msg(true);
await wait(500);
check('after leaving the app notifications come back', logged().length === 2, logged());

// A new token for the same phone replaces the old one.
const fcmToken2 = 'fcm-token-' + 'y'.repeat(40);
await json('PUT', '/api/push/subscription', { token: bob.token, body: { kind: 'fcm', token: fcmToken2 } });
await msg(true);
await wait(500);
l = logged();
check('a refreshed token replaces the old one (one notification, new token)', l.length === 3 && l[2].token === fcmToken2, l);

// Signing out (ending the session) stops notifications.
r = await json('DELETE', '/api/push/subscription', { token: bob.token });
check('bob turns notifications off on this device', r.status === 204, r);
await msg(true);
await wait(500);
check('no notification after turning them off', logged().length === 3, logged());

// A newer session (younger than 24 h) can't end older ones, so the older one ends the newer.
const bob2 = (await json('POST', '/api/auth/login', { body: { username: bob.username, password: 'member-pass-1' } })).body.accessToken;
await json('PUT', '/api/push/subscription', { token: bob2, body: { kind: 'fcm', token: fcmToken } });
r = await json('GET', '/api/sessions', { token: bob2 });
const newer = r.body.sessions.find((s) => s.current);
await json('DELETE', `/api/sessions/${newer.id}`, { token: bob.token });
const before3 = logged().length;
await msg(true);
await wait(500);
check('an ended session gets no notifications', logged().length === before3, logged());

r = await json('PUT', '/api/push/subscription', { token: eve.token, body: { kind: 'fcm', token: fcmToken } });
const before4 = logged().length;
await msg(true);
await wait(500);
check('a token taken over by another account is no longer bob’s', logged().length === before4, logged());

// Friend requests: a push to the person asked, and to the asker when accepted.
// Declines never notify. (eve now owns the test token.)
const before = logged().length;
r = await json('POST', '/api/friends/requests', { token: alice.token, body: { userId: eve.id } });
await wait(500);
let last = logged().at(-1);
check('a friend request notifies the person asked', logged().length === before + 1 && /طلب صداقة جديد من/.test(last?.body ?? ''), logged());
r = await json('POST', '/api/friends/requests', { token: alice.token, body: { userId: eve.id } });
await wait(400);
check('asking again does not notify again', logged().length === before + 1, logged());
r = await json('POST', '/api/friends/requests', { token: bob.token, body: { userId: eve.id } });
await wait(400);
const evReqs = (await json('GET', '/api/friends/requests', { token: eve.token })).body.incoming;
const fromBob = evReqs.find((x) => x.user.username === bob.username);
await json('POST', `/api/friends/requests/${fromBob.id}/decline`, { token: eve.token });
await wait(400);
check('a decline stays silent', logged().length === before + 2, logged());
// eve → alice is accepted by… alice has no phone here; move the token to alice and let eve accept.
await json('PUT', '/api/push/subscription', { token: alice.token, body: { kind: 'fcm', token: fcmToken } });
const fromAlice = evReqs.find((x) => x.user.username === alice.username);
await json('POST', `/api/friends/requests/${fromAlice.id}/accept`, { token: eve.token });
await wait(500);
last = logged().at(-1);
check('a request opens the requests screen, an acceptance doesn’t', logged().at(-2)?.open === 'requests' && !last?.open, logged().slice(-2));
check('acceptance notifies the asker («… قبل طلب صداقتك»)', logged().length === before + 3 && /قبل طلب صداقتك/.test(last?.body ?? ''), logged());

// Builds that draw calls themselves: a data push with a one-time decline secret.
{
  await json('PUT', '/api/push/subscription', { token: bob.token, body: { kind: 'fcm', token: fcmToken, nativeCalls: true } });
  const signal = (who, body) => json('POST', '/api/calls/signal', { token: who.token, body: { dev: 'devtest1', ...body } });
  const mark = logged().length;
  await signal(alice, { to: bob.id, callId: 'nativecall1', op: 'offer', sdp: 'v=0', video: true });
  await wait(500);
  const ring = logged().slice(mark).find((x) => x.ring?.kayf === 'call')?.ring;
  check('the call push names the call, never the SDP', ring?.kayf_id === 'nativecall1' && ring.kayf_video === '1' && !JSON.stringify(ring).includes('v=0'), ring);
  let g = await json('POST', '/api/calls/ringing', { body: { callId: 'nativecall1', token: `${bob.id}.AAAA` } });
  check('«it rings» needs the secret of this ring', g.status === 404, g);
  g = await json('POST', '/api/calls/ringing', { body: { callId: 'nativecall1', token: ring.kayf_decline } });
  check('the closed app says «it rings» without signing in', g.status === 200, g);
  let d = await json('POST', '/api/calls/decline', { body: { callId: 'nativecall1', token: `${bob.id}.AAAA` } });
  check('a wrong decline secret does nothing', d.status === 404, d);
  d = await json('GET', '/api/calls/pending', { token: bob.token });
  check('… the call still rings', d.body.calls.length === 1, d);
  d = await json('POST', '/api/calls/decline', { body: { callId: 'nativecall1', token: ring.kayf_decline } });
  check('«رفض» on the lock screen works without signing in', d.status === 200, d);
  d = await json('GET', '/api/calls/pending', { token: bob.token });
  check('… and the call stops ringing', d.body.calls.length === 0, d);
  d = await json('POST', '/api/calls/decline', { body: { callId: 'nativecall1', token: ring.kayf_decline } });
  check('the secret works once', d.status === 404, d);
  await wait(500);
  check('phones are told to stop ringing', logged().at(-1)?.ring?.kayf === 'call_end', logged().at(-1));
}

// Two accounts on one phone: both get their own notifications, each says for whom.
{
  const phone = 'fcm-token-' + 'z'.repeat(40);
  const put = (who, other) => json('PUT', '/api/push/subscription', { token: who.token, body: { kind: 'fcm', token: phone, ...(other ? { other: other.id } : {}) } });
  await put(bob);
  await msg(true);
  await wait(500);
  let x = logged().at(-1);
  check('one account: the title is the app’s name, the tap knows the account', x.token === phone && x.title === 'كيف' && x.to === bob.id && !x.account, x);
  await put(eve, bob);
  let m = logged().length;
  await msg(true);
  await wait(500);
  x = logged().at(-1);
  check('two accounts: bob still gets his, titled «alice ← bob»', logged().length === m + 1 && x.to === bob.id && x.title === 'alice ← bob' && x.tag === `chat-${alice.id}@${bob.id}`, x);
  const toEve = (id) => json('POST', `/api/c/chats/${eve.id}/messages`, { token: alice.token, body: { clientId: id, text: 'hi' } });
  let s1 = await toEve('two-accounts-1');
  await wait(500);
  check('… and eve hers on the same phone', logged().at(-1).to === eve.id && logged().at(-1).token === phone, [s1, logged().at(-1)]);
  await put(bob); // eve signed out of this phone
  m = logged().length;
  await toEve('two-accounts-2');
  await wait(500);
  check('bob alone again: nothing for eve on it', logged().length === m, logged().slice(m));
}

// «كتم»: messages from a muted friend arrive with no notification.
await json('PUT', '/api/push/subscription', { token: bob.token, body: { kind: 'fcm', token: fcmToken } });
let n0 = logged().length;
r = await json('PUT', `/api/friends/${alice.id}/mute`, { token: bob.token, body: { mute: '8h' } });
check('bob mutes alice for 8 hours', r.status === 200 && new Date(r.body.mutedUntil) > new Date(Date.now() + 7 * 3600_000), r);
const fb = (await json('GET', '/api/friends', { token: bob.token })).body.friends.find((f) => f.id === alice.id);
check('the friends list shows the mute', fb.mutedUntil === r.body.mutedUntil, fb);
await msg(true);
await wait(500);
check('a muted friend’s message gives no notification', logged().length === n0, logged());
r = await json('PUT', `/api/friends/${alice.id}/mute`, { token: bob.token, body: { mute: 'always' } });
check('mute «دائماً»', r.body.mutedUntil === 'always', r);
r = await json('PUT', `/api/friends/${alice.id}/mute`, { token: bob.token, body: { mute: 'off' } });
check('unmute', r.status === 200 && r.body.mutedUntil === null, r);
await msg(true);
await wait(500);
check('after unmuting, notifications come back', logged().length === n0 + 1, logged());
r = await json('PUT', `/api/friends/${eve.id}/mute`, { token: bob.token, body: { mute: '1h' } });
check('only friends can be muted', r.status === 404, r);

// Stories: «X نشر قصة جديدة» to each friend in the audience, not when muted.
async function postStory() {
  const res = await fetch(`${API}/api/stories?hours=24&audience=${bob.id}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${alice.token}`, 'content-type': 'application/octet-stream' },
    body: new Uint8Array(64),
  });
  return res.status;
}
n0 = logged().length;
check('alice posts a story for bob', (await postStory()) === 201);
await wait(500);
check('bob is told «… نشر قصة جديدة» (name only)', logged().length === n0 + 1 && /نشر قصة جديدة$/.test(logged().at(-1)?.body ?? ''), logged());
await json('PUT', `/api/friends/${alice.id}/mute`, { token: bob.token, body: { mute: 'always' } });
await postStory();
await wait(500);
check('no story notification from a muted friend', logged().length === n0 + 1, logged());
await json('PUT', `/api/friends/${alice.id}/mute`, { token: bob.token, body: { mute: 'off' } });

console.log(`\nAll ${passed} notification checks passed.`);
