/**
 * End-to-end test of the encrypted chat server against a running server.
 *   API_URL=... OWNER_USERNAME=... OWNER_PASSWORD=... npm run test:chat
 * The server only sees public keys and ciphertext; here "ciphertext" is random
 * bytes and keys are real Ed25519 keys so signatures are checked for real.
 */
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'crypto';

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
const reg = (d, token, n = 3, takeover) =>
  json('PUT', '/api/chat/device', {
    token,
    body: {
      identityKey: d.identityKey, signingKey: d.signingKey, identitySignature: d.identitySignature,
      fallbackKey: d.k('fb'), oneTimeKeys: Array.from({ length: n }, (_, i) => d.k(`k${i}`)),
      ...(takeover === undefined ? {} : { takeover }),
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

r = await json('POST', '/api/chat/keys/claim', { token: eve.token, body: { userId: bob.id } });
check('a non-friend cannot get bob’s keys', r.status === 403 && r.body.error.code === 'NOT_FRIENDS', r);
r = await json('POST', '/api/chat/keys/claim', { token: alice.token, body: { userId: bob.id } });
check('a friend gets bob’s keys with a one-time key', r.body.identityKey === B.identityKey && r.body.oneTimeKey.fallback === false, r);
await json('POST', '/api/chat/keys/claim', { token: alice.token, body: { userId: bob.id } });
r = await json('POST', '/api/chat/keys/claim', { token: alice.token, body: { userId: bob.id } });
check('when one-time keys run out the fallback key is used', r.body.oneTimeKey.fallback === true && r.body.oneTimeKey.id === 'fb', r);
r = await json('GET', '/api/chat/keys/count', { token: bob.token });
check('bob sees he has no one-time keys left', r.body.oneTimeKeys === 0, r);
r = await json('POST', '/api/chat/keys', { token: bob.token, body: { deviceId: bDev, oneTimeKeys: [B.k('n1'), B.k('n2')] } });
check('bob tops up his keys', r.body.oneTimeKeys === 2, r);
r = await json('POST', '/api/chat/keys', { token: bob.token, body: { deviceId: bDev, oneTimeKeys: [{ ...B.k('n3'), signature: A.s('x') }] } });
check('a key with a bad signature is rejected', r.status === 400, r);

// ---- live channel ----
const events = [];
const ws = new WebSocket(API.replace(/^http/, 'ws') + '/api/chat/ws');
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => events.push(JSON.parse(e.data));
ws.send(JSON.stringify({ type: 'auth', token: bob.token }));
await new Promise((res) => setTimeout(res, 300));
check('bob’s app connects to the live channel', events.some((e) => e.type === 'ready'), events);
const bad = new WebSocket(API.replace(/^http/, 'ws') + '/api/chat/ws');
const badClosed = new Promise((res) => (bad.onclose = (e) => res(e.code)));
bad.onopen = () => bad.send(JSON.stringify({ type: 'auth', token: 'nope' }));
check('a bad token is disconnected', (await badClosed) === 4001);

// ---- mailbox ----
const msg = (over = {}) => ({ to: bob.id, deviceId: bDev, clientId: randomUUID().replace(/-/g, ''), kind: 0, body: unpadded(randomBytes(120)), ...over });
const m1 = msg();
r = await json('POST', '/api/chat/messages', { token: alice.token, body: m1 });
check('alice sends bob an encrypted message', r.status === 200 && r.body.duplicate === false, r);
r = await json('POST', '/api/chat/messages', { token: alice.token, body: m1 });
check('a retry of the same message is not stored twice', r.body.duplicate === true, r);
r = await json('POST', '/api/chat/messages', { token: alice.token, body: msg({ deviceId: randomUUID() }) });
check('a message for bob’s old phone is refused (DEVICE_CHANGED)', r.status === 409 && r.body.error.code === 'DEVICE_CHANGED', r);
r = await json('POST', '/api/chat/messages', { token: eve.token, body: msg() });
check('a non-friend cannot send', r.status === 403, r);
await new Promise((res) => setTimeout(res, 200));
check('bob is told live that a message arrived', events.some((e) => e.type === 'message'), events);

r = await json('GET', '/api/chat/inbox', { token: bob.token });
const got = r.body.messages;
check('bob’s inbox has the ciphertext once, with the sender’s identity key',
  got.length === 1 && got[0].body === m1.body && got[0].from === alice.id && got[0].fromIdentityKey === A.identityKey && got[0].clientId === m1.clientId, got);
r = await json('GET', '/api/chat/inbox', { token: alice.token });
check('alice’s inbox is empty', r.body.messages.length === 0, r);
r = await json('POST', '/api/chat/inbox/ack', { token: alice.token, body: { ids: [got[0].id] } });
check('alice cannot acknowledge bob’s message', r.body.acked === 0, r);
r = await json('POST', '/api/chat/inbox/ack', { token: bob.token, body: { ids: [got[0].id] } });
check('bob acknowledges: the server deletes it', r.body.acked === 1 && (await json('GET', '/api/chat/inbox', { token: bob.token })).body.messages.length === 0, r);
r = await json('GET', '/api/chat/receipts', { token: alice.token });
check('alice gets a “delivered” receipt for her message', r.body.receipts.length === 1 && r.body.receipts[0].clientId === m1.clientId && r.body.receipts[0].peer === bob.id, r);
await json('POST', '/api/chat/receipts/ack', { token: alice.token, body: { upTo: r.body.receipts[0].id } });
r = await json('GET', '/api/chat/receipts', { token: alice.token });
check('acknowledged receipts are removed', r.body.receipts.length === 0, r);

// ---- typing ----
events.length = 0;
r = await json('POST', '/api/chat/typing', { token: alice.token, body: { to: bob.id } });
await new Promise((res) => setTimeout(res, 200));
check('“typing…” reaches bob live', events.some((e) => e.type === 'typing' && e.from === alice.id), events);
r = await json('POST', '/api/chat/typing', { token: eve.token, body: { to: bob.id } });
check('a non-friend cannot send “typing…”', r.status === 403, r);

// ---- encrypted attachments ----
const upload = (token, to, bytes) =>
  fetch(`${API}/api/chat/files?to=${to}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, body: bytes })
    .then(async (x) => ({ status: x.status, body: await x.json().catch(() => null) }));
const blob = randomBytes(300_000);
r = await upload(alice.token, bob.id, blob);
check('alice uploads an encrypted file for bob', r.status === 201 && r.body.id, r);
const fid = r.body.id;
r = await upload(eve.token, bob.id, blob);
check('a non-friend cannot upload to bob', r.status === 403, r);
let f = await fetch(`${API}/api/chat/files/${fid}`, { headers: { Authorization: `Bearer ${bob.token}` } });
check('bob downloads exactly the same bytes', f.status === 200 && Buffer.from(await f.arrayBuffer()).equals(blob));
f = await fetch(`${API}/api/chat/files/${fid}`, { headers: { Authorization: `Bearer ${eve.token}` } });
check('nobody else can download it', f.status === 404);
await fetch(`${API}/api/chat/files/${fid}`, { method: 'DELETE', headers: { Authorization: `Bearer ${bob.token}` } });
f = await fetch(`${API}/api/chat/files/${fid}`, { headers: { Authorization: `Bearer ${bob.token}` } });
check('after bob saves it, the server deletes it', f.status === 404);
r = await upload(alice.token, bob.id, randomBytes(26 * 1024 * 1024));
check('files over 25 MB are refused', r.status === 413, r);

const r2dev = (x) => x.body.deviceId;
// ---- a new phone ----
await json('POST', '/api/chat/messages', { token: alice.token, body: msg() });
const B2 = device();
r = await reg(B2, bob.token);
check('a second phone can not take the chats silently (DEVICE_IN_USE)', r.status === 409 && r.body.error.code === 'DEVICE_IN_USE', r);
r = await json('GET', '/api/chat/inbox', { token: bob.token, headers: { 'X-Chat-Device': bDev } });
check('the chat phone still gets its messages', r.status === 200 && r.body.messages.length === 1, r);
r = await reg(B2, bob.token, 3, true);
check('bob moves the chats to the new phone (takeover)', r.body.changed === true && r.body.deviceId !== bDev, r);
r = await json('GET', '/api/chat/inbox', { token: bob.token, headers: { 'X-Chat-Device': bDev } });
check('the old phone can no longer read the inbox (NOT_THIS_DEVICE)', r.status === 409 && r.body.error.code === 'NOT_THIS_DEVICE', r);
r = await json('GET', '/api/chat/keys/count', { token: bob.token, headers: { 'X-Chat-Device': bDev } });
check('…nor count keys', r.status === 409 && r.body.error.code === 'NOT_THIS_DEVICE', r);
r = await json('GET', '/api/chat/inbox', { token: bob.token, headers: { 'X-Chat-Device': r2dev(await json('GET', `/api/chat/devices/${bob.id}`, { token: alice.token })) } });
check('ciphertext for the old phone is dropped', r.status === 200 && r.body.messages.length === 0, r);
r = await json('GET', `/api/chat/devices/${bob.id}`, { token: alice.token });
check('alice sees bob’s new identity key (safety code changed)', r.body.identityKey === B2.identityKey, r);

// ---- blocking ----
await json('POST', '/api/blocks', { token: bob.token, body: { userId: alice.id } });
r = await json('POST', '/api/chat/messages', { token: alice.token, body: msg({ deviceId: r.body.deviceId }) });
check('after bob blocks alice she cannot send', r.status === 403, r);
r = await json('POST', '/api/chat/keys/claim', { token: alice.token, body: { userId: bob.id } });
check('…nor get his keys', r.status === 403, r);

ws.close();
console.log(`\nAll ${passed} chat checks passed.`);
