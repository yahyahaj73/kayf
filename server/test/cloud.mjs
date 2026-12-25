/**
 * Cloud chats: messages on the server, every device sees them, delete / read /
 * pin / archive / settings / forwarding / timer.
 *   OWNER_PASSWORD=... npm run test:cloud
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
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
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
  return { u, id, token: (await login(u)).body.accessToken };
};

const A = await mk('ca'), B = await mk('cb'), C = await mk('cc');
const befriend = async (x, y) => {
  await json('POST', '/api/friends/requests', { token: x.token, body: { userId: y.id } });
  const req = (await json('GET', '/api/friends/requests', { token: y.token })).body.incoming.find((q) => q.user.id === x.id);
  return json('POST', `/api/friends/requests/${req.id}/accept`, { token: y.token });
};
await befriend(A, B); await befriend(A, C);
const A2 = { ...A, token: (await login(A.u)).body.accessToken }; // A on a second device
const cid = () => 'c' + Math.random().toString(36).slice(2, 12);
const send = (from, to, body) => json('POST', `/api/c/chats/${to.id}/messages`, { token: from.token, body: { clientId: cid(), ...body } });
const msgs = (who, peer, q = '') => json('GET', `/api/c/chats/${peer.id}/messages${q}`, { token: who.token });

let r = await send(A, B, { text: 'hello' });
check('A sends a text', r.status === 201 && r.body.message.text === 'hello' && r.body.message.sender === A.id, r);
const m1 = r.body.message;
r = await msgs(B, A);
check('B reads it from the server', r.body.messages.length === 1 && r.body.messages[0].text === 'hello', r.body);
r = await msgs(A2, B);
check('A sees it on a second device too', r.body.messages[0]?.id === m1.id, r.body);
r = await json('GET', '/api/c/chats', { token: B.token });
check('B’s chats list: A with 1 unread', r.body.chats[0]?.peer === A.id && r.body.chats[0].unread === 1 && r.body.chats[0].last.text === 'hello', r.body);
r = await send(C, B, { text: 'x' });
check('not friends → refused', r.status === 403, r);
r = await send(A, B, { text: 'hello' });
const same = await json('POST', `/api/c/chats/${B.id}/messages`, { token: A.token, body: { clientId: 'retry0000001', text: 'once' } });
const again = await json('POST', `/api/c/chats/${B.id}/messages`, { token: A.token, body: { clientId: 'retry0000001', text: 'once' } });
check('a retry with the same clientId is stored once', same.body.message.id === again.body.message.id);

await json('POST', `/api/c/chats/${A.id}/read`, { token: B.token, body: {} });
r = await json('GET', '/api/c/chats', { token: B.token });
check('read → 0 unread', r.body.chats[0].unread === 0, r.body);
r = await msgs(A, B);
check('A sees B’s read mark (✓✓)', r.body.peerReadAt >= m1.at, r.body);

// delete for me / for everyone
r = await json('DELETE', `/api/c/messages/${m1.id}`, { token: B.token });
r = await msgs(B, A);
check('delete for me hides it only for B', !r.body.messages.some((m) => m.id === m1.id) && (await msgs(A, B)).body.messages.some((m) => m.id === m1.id));
r = await json('DELETE', `/api/c/messages/${m1.id}?all=1`, { token: B.token });
check('B can’t delete A’s message for everyone', r.status === 403, r);
r = await json('DELETE', `/api/c/messages/${m1.id}?all=1`, { token: A.token });
check('A deletes for everyone: gone with no trace', r.status === 200 && !(await msgs(A, B)).body.messages.some((m) => m.id === m1.id));

// editor extras: only https links, 3–60 s, a named sound
for (const [bad, why] of [[{ link: 'http://a.com' }, 'plain http link'], [{ link: 'javascript:alert(1)' }, 'script link'], [{ seconds: 2 }, '2 seconds'], [{ seconds: 61 }, '61 seconds'], [{ sound: { title: '' } }, 'nameless sound']]) {
  r = await json('POST', '/api/c/stories', { token: A.token, body: { kind: 'text', text: 'x', hours: 12, audience: [B.id], ...bad } });
  check(`refused in a story: ${why}`, r.status === 400, r);
}
r = await json('POST', '/api/c/stories', { token: A.token, body: { kind: 'text', text: 'x', hours: 12, audience: [B.id], link: 'https://example.com/a', seconds: 9, sound: { title: 'صوت' } } });
check('link, timer and sound name accepted', r.status === 201, r);
r = await json('GET', '/api/c/stories', { token: B.token });
check('… and the friend gets them', r.body.stories.some((x) => x.link === 'https://example.com/a' && x.seconds === 9 && x.sound.title === 'صوت'), r.body);

// «مكتبة الأصوات»
{
  const wav = Buffer.concat([Buffer.from('RIFF0000WAVEfmt '), Buffer.alloc(400)]);
  const up = (token, body, type = 'audio/wav', q = 'title=%D9%85%D8%B7%D8%B1&seconds=5') => fetch(`${API}/api/sounds?${q}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': type }, body }).then(async (x) => ({ status: x.status, body: await x.json().catch(() => null) }));
  r = await up(A.token, wav);
  check('a member can’t add sounds', r.status === 403, r);
  r = await up(owner, Buffer.from('<html>'.repeat(50)));
  check('only real audio is accepted', r.status === 400, r);
  r = await up(owner, wav, 'audio/wav', 'title=x&seconds=90');
  check('long clips are refused', r.status === 400, r);
  r = await up(owner, wav);
  check('the owner adds a sound', r.status === 201 && r.body.sound.title === 'مطر', r);
  const id = r.body.sound.id;
  r = await json('GET', '/api/sounds', { token: A.token });
  check('members see the library', r.body.sounds.some((x) => x.id === id), r);
  const f = await fetch(`${API}/api/sounds/${id}/file`, { headers: { authorization: `Bearer ${A.token}` } });
  check('… and can play it', f.status === 200 && (await f.arrayBuffer()).byteLength === wav.length);
  check('… only signed in', (await fetch(`${API}/api/sounds/${id}/file`)).status === 401);
  r = await json('DELETE', `/api/sounds/${id}`, { token: A.token });
  check('a member can’t delete a sound', r.status === 403, r);
  r = await json('DELETE', `/api/sounds/${id}`, { token: owner });
  check('the owner deletes it', r.status === 204, r);
}

// pin / archive / mark unread
r = await json('PUT', `/api/c/chats/${B.id}/state`, { token: A.token, body: { pinned: true } });
const rowOf = async () => (await json('GET', '/api/c/chats', { token: A2.token })).body.chats.find((c) => c.peer === B.id);
let rowB = await rowOf();
check('a pinned chat shows on the other device', rowB.pinnedAt > 0 && !rowB.archived, rowB);
r = await json('PUT', `/api/c/chats/${B.id}/state`, { token: A.token, body: { archived: true } });
rowB = await rowOf();
check('archiving shows there too, and unpins', rowB.pinnedAt === null && rowB.archived === true, rowB);

// settings + timer
r = await json('PUT', `/api/c/chats/${B.id}/settings`, { token: A.token, body: { timer: 3600000 } });
check('timer set', r.body.timer === 3600000, r);
r = await send(A, B, { text: 'temp' });
check('new message gets an expiry', r.body.message.expiresAt > Date.now() + 3500000, r.body);
r = await msgs(B, A);
check('both see the line «فعّل مؤقت المحادثة: ساعة»', r.body.messages.some((m) => m.system === 'فعّل مؤقت المحادثة: ساعة') && r.body.settings.timer === 3600000, r.body);
await json('PUT', `/api/c/chats/${B.id}/settings`, { token: A.token, body: { timer: null, noShare: true } });

// forwarding with privacy
r = await send(A, B, { text: 'fwd me' });
const fm = r.body.message;
r = await json('POST', `/api/c/chats/${C.id}/messages`, { token: A.token, body: { clientId: cid(), forwardOf: fm.id } });
check('no forwarding out of a chat with «تعطيل المشاركة»', r.status === 403, r);
// only the one who turned «تعطيل المشاركة» on can turn it off
r = await json('PUT', `/api/c/chats/${A.id}/settings`, { token: B.token, body: { noShare: false } });
check('the friend can’t turn off what A turned on', r.status === 200 && r.body.noShare === true && r.body.noShareMine === false && r.body.noShareTheirs === true, r);
r = await json('POST', `/api/c/chats/${C.id}/messages`, { token: A.token, body: { clientId: cid(), forwardOf: fm.id } });
check('still no forwarding after the friend tried', r.status === 403, r);
r = await msgs(A, B);
check('no line for a try that changed nothing', !r.body.messages.some((m) => m.system?.startsWith('أوقف تعطيل')), r.body);
r = await json('PUT', `/api/c/chats/${A.id}/settings`, { token: B.token, body: { noShare: true } });
check('the friend can turn on his own', r.body.noShareMine === true && r.body.noShareTheirs === true, r);
r = await json('PUT', `/api/c/chats/${B.id}/settings`, { token: A.token, body: { noShare: false } });
check('A turned his off: still on because of B', r.body.noShare === true && r.body.noShareMine === false && r.body.noShareTheirs === true, r);
r = await json('PUT', `/api/c/chats/${B.id}/settings`, { token: A.token, body: { timer: null } });
check('the timer doesn’t touch it', r.body.noShare === true, r);
r = await json('PUT', `/api/c/chats/${A.id}/settings`, { token: B.token, body: { noShare: false } });
check('both off: sharing works again', r.body.noShare === false, r);
await befriend(B, C);
r = await json('POST', `/api/c/chats/${C.id}/messages`, { token: B.token, body: { clientId: cid(), forwardOf: fm.id } });
check('B forwards A’s message to C: name + link (default)', r.status === 201 && r.body.message.text === 'fwd me' && r.body.message.fwd?.userId === A.id && r.body.message.fwd.name && r.body.message.fwd.username, r.body);

// a screenshot of a friend's story: the owner always hears about it
r = await json('POST', `/api/c/chats/${A.id}/capture`, { token: C.token, body: { what: 'screenshot', story: true } });
r = await msgs(A, C);
check('story screenshot notice «التقط شاشة قصتك» (without «تعطيل المشاركة»)', r.body.messages.some((m) => m.system === 'التقط شاشة قصتك' && m.sender === C.id), r.body);

// delete chat for both: my messages go, theirs stay
await send(B, A, { text: 'from B' });
r = await json('DELETE', `/api/c/chats/${B.id}?both=1`, { token: A.token });
r = await msgs(B, A);
check('delete chat for both: A’s messages gone on B’s side, B’s own stay', !r.body.messages.some((m) => m.sender === A.id && m.kind !== 'system') && r.body.messages.some((m) => m.text === 'from B'), r.body);
r = await msgs(A, B);
check('…and the chat is empty for A', r.body.messages.length === 0, r.body);
r = await json('GET', '/api/c/chats', { token: A.token });
check('…and gone from A’s list until a new message', !r.body.chats.some((c) => c.peer === B.id), r.body);

// ---- media: pieces, ranged download, access, view-once, owner storage ----
const big = Buffer.alloc(3 * 1024 * 1024 + 123);
for (let i = 0; i < big.length; i += 1) big[i] = (i * 31) & 255;
r = await json('POST', '/api/files', { token: A.token, body: { size: big.length, mime: 'video/mp4' } });
check('start an upload (2 pieces of 2 MB)', r.status === 201 && r.body.chunks === 2 && r.body.chunkSize === 2097152, r);
const fid = r.body.id;
const putChunk = (tok, idx, data) => fetch(`${API}/api/files/${fid}/chunks/${idx}`, { method: 'PUT', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/octet-stream' }, body: data });
check('a piece of the wrong size is refused', (await putChunk(A.token, 0, big.subarray(0, 100))).status === 400);
check('only the uploader adds pieces', (await putChunk(B.token, 0, big.subarray(0, 2097152))).status === 404);
await putChunk(A.token, 0, big.subarray(0, 2097152));
r = await json('POST', `/api/files/${fid}/complete`, { token: A.token });
check('can’t finish with a piece missing', r.status === 400, r);
r = await json('GET', `/api/files/${fid}/chunks`, { token: A.token });
check('resume: the server says which pieces it has', JSON.stringify(r.body.have) === '[0]', r.body);
await putChunk(A.token, 1, big.subarray(2097152));
r = await json('POST', `/api/files/${fid}/complete`, { token: A.token });
check('upload finished', r.status === 200, r);
const getFile = (tok, headers = {}) => fetch(`${API}/api/files/${fid}`, { headers: { Authorization: `Bearer ${tok}`, ...headers } });
check('B can’t download before it is sent to him', (await getFile(B.token)).status === 404);
r = await send(A, B, { file: { id: fid, kind: 'video', name: 'v.mp4', mime: 'video/mp4', size: big.length, duration: 3 } });
check('A sends the video to B', r.status === 201 && r.body.message.file.id === fid, r);
let f = await getFile(B.token);
check('B downloads the same bytes', f.status === 200 && Buffer.from(await f.arrayBuffer()).equals(big));
f = await getFile(B.token, { Range: 'bytes=2097100-2097199' });
check('ranged download across two pieces (video seeking)', f.status === 206 && Buffer.from(await f.arrayBuffer()).equals(big.subarray(2097100, 2097200)) && f.headers.get('content-range') === `bytes 2097100-2097199/${big.length}`);
check('C (not in the chat) can’t download', (await getFile(C.token)).status === 404);

// view-once
r = await json('POST', '/api/files', { token: A.token, body: { size: 10, mime: 'image/jpeg' } });
const oid = r.body.id;
await fetch(`${API}/api/files/${oid}/chunks/0`, { method: 'PUT', headers: { Authorization: `Bearer ${A.token}`, 'Content-Type': 'application/octet-stream' }, body: Buffer.alloc(10, 7) });
await json('POST', `/api/files/${oid}/complete`, { token: A.token });
r = await send(A, B, { file: { id: oid, kind: 'image', name: 'p.jpg', mime: 'image/jpeg', size: 10, once: true } });
const once = r.body.message;
r = await json('POST', `/api/c/chats/${C.id}/messages`, { token: B.token, body: { clientId: cid(), forwardOf: once.id } });
check('view-once can’t be forwarded', r.status === 400, r);
await json('POST', `/api/c/messages/${once.id}/viewed`, { token: B.token });
r = await msgs(A, B);
const vm = r.body.messages.find((m) => m.id === once.id);
check('after B opens it: «viewed» for both and the file is gone', vm.viewed === true && (await fetch(`${API}/api/files/${oid}`, { headers: { Authorization: `Bearer ${A.token}` } })).status === 404, vm);

// owner storage + «تفضية الوسائط»
r = await json('GET', '/api/admin/storage', { token: A.token });
check('members can’t see the storage panel', r.status === 403, r);
r = await json('GET', '/api/admin/storage', { token: owner });
check('owner sees database + media size', r.body.databaseBytes > 0 && r.body.mediaBytes >= big.length && r.body.limitBytes === 1073741824, r.body);
r = await json('POST', '/api/admin/storage/purge-media', { token: owner, body: {} });
check('purge needs the confirmation word', r.status === 400, r);
r = await json('POST', '/api/admin/storage/purge-media', { token: owner, body: { confirm: 'DELETE_ALL_MEDIA' } });
check('«تفضية الوسائط» deletes the files, the messages stay', r.body.deleted >= 1 && (await getFile(B.token)).status === 404 && (await msgs(B, A)).body.messages.length > 0, r.body);

// ---- privacy & security ----
const { writeFileSync, readFileSync, existsSync } = await import('fs');
const LOG = process.env.PUSH_TEST_LOG ?? '/tmp/push.log';
r = await json('GET', '/api/account/privacy', { token: B.token });
check('privacy defaults: photo friends, calls friends, forwards link, no timer, no two-step', r.body.photo.visibility === 'friends' && r.body.calls.mode === 'friends' && r.body.forwards === 'link' && r.body.defaultTimer === null && r.body.twoStep.enabled === false, r.body);

// two-step
r = await json('PUT', '/api/account/privacy/two-step', { token: B.token, body: { password: 'wrong-pass', secondPassword: 'second-pass-1' } });
check('two-step needs the account password', r.status === 403, r);
r = await json('PUT', '/api/account/privacy/two-step', { token: B.token, body: { password: PASS, secondPassword: 'second-pass-1', hint: 'اسم القطة' } });
check('B turns on two-step', r.status === 200, r);
await json('PUT', '/api/push/subscription', { token: B.token, body: { kind: 'fcm', token: 'fcm-b-' + 'y'.repeat(40) } });
writeFileSync(LOG, '');
r = await login(B.u);
check('sign-in without the second password → TWO_STEP_REQUIRED + hint', r.status === 401 && r.body.error.code === 'TWO_STEP_REQUIRED' && r.body.error.hint === 'اسم القطة', r);
r = await json('POST', '/api/auth/login', { body: { username: B.u, password: PASS, secondPassword: 'nope' } });
check('wrong second password refused', r.status === 401 && r.body.error.code === 'WRONG_SECOND_PASSWORD', r);
r = await json('POST', '/api/auth/login', { body: { username: B.u, password: PASS, secondPassword: 'second-pass-1', deviceName: 'Galaxy S26' } });
check('right second password → signed in', r.status === 200 && r.body.accessToken, r);
const B2 = { ...B, token: r.body.accessToken };
await new Promise((ok) => setTimeout(ok, 400));
const logs = existsSync(LOG) ? readFileSync(LOG, 'utf8') : '';
check('B’s devices are told «تسجيل دخول جديد…: Galaxy S26»', logs.includes('تسجيل دخول جديد إلى حسابك: Galaxy S26'), logs);
r = await json('POST', `/api/admin/users/${B.id}/two-step`, { token: owner, body: { secondPassword: 'from-owner-9' } });
check('owner sets a replacement second password', r.status === 200, r);
r = await json('POST', '/api/auth/login', { body: { username: B.u, password: PASS, secondPassword: 'from-owner-9' } });
check('…and it works', r.status === 200, r);
r = await json('DELETE', '/api/account/privacy/two-step', { token: B.token, body: { secondPassword: 'from-owner-9' } });
check('B turns two-step off', r.status === 200 && (await login(B.u)).status === 200, r);

// 24 hours rule
r = await json('POST', '/api/sessions/end-others', { token: B2.token });
check('a session younger than 24 h can’t end the others (SESSION_TOO_NEW)', r.status === 403 && r.body.error.code === 'SESSION_TOO_NEW' && r.body.error.allowedAt > Date.now(), r);

// calls privacy + signalling to every device
const sig = (from, to, op, extra = {}) => json('POST', '/api/calls/signal', { token: from.token, body: { to: to.id, callId: 'callAB0001', op, dev: 'dev1', ...extra } });
await json('PUT', '/api/account/privacy', { token: C.token, body: { calls: 'selected', callsAllow: [] } });
r = await json('POST', '/api/calls/signal', { token: A.token, body: { to: C.id, callId: 'callAC0001', op: 'offer', sdp: 'v=0', dev: 'dev1' } });
check('C allows calls only from people he picks → A gets CALLS_PRIVACY', r.status === 403 && r.body.error.code === 'CALLS_PRIVACY', r);
await json('PUT', '/api/account/privacy', { token: C.token, body: { callsAllow: [A.id] } });
r = await json('POST', '/api/calls/signal', { token: A.token, body: { to: C.id, callId: 'callAC0002', op: 'offer', sdp: 'v=0', dev: 'dev1' } });
check('…after C picks A, the call goes through', r.status === 200, r);
r = await sig(A, B, 'offer', { sdp: 'v=0 offer', video: false });
r = await json('GET', '/api/calls/pending', { token: B2.token });
check('B’s other device sees the ringing call (opened from the push)', r.body.calls.some((c) => c.callId === 'callAB0001' && c.sdp === 'v=0 offer'), r.body);
r = await sig(B, A, 'answer', { sdp: 'v=0 answer' });
r = await json('GET', '/api/calls/pending', { token: B2.token });
check('once answered on one device it stops ringing on the others', !r.body.calls.some((c) => c.callId === 'callAB0001'), r.body);
r = await json('POST', '/api/calls/log', { token: A.token, body: { peer: B.id, callId: 'callAB0001', video: false, outcome: 'done', dur: 42 } });
check('the call line is in the chat for both', r.status === 200 && (await msgs(B, A)).body.messages.some((m) => m.kind === 'call' && m.call.dur === 42), r);

// photo «أشخاص أختارهم»
await json('PUT', '/api/account/privacy', { token: A.token, body: { photo: 'selected', photoAllow: [C.id] } });
check('photo «selected»: the field shows for the picked friend only', (await json('GET', '/api/account/privacy', { token: A.token })).body.photo.allow[0] === C.id);

// default timer for new chats
const D = await mk('cd');
await befriend(C, D);
await json('PUT', '/api/account/privacy', { token: C.token, body: { defaultTimer: 86400000 } });
r = await send(C, D, { text: 'first' });
check('a new chat takes C’s default timer (1 day)', r.body.message.expiresAt > Date.now() + 86000000 && (await msgs(D, C)).body.settings.timer === 86400000, r.body);

// ---- cloud stories + «ذكرياتي» ----
r = await json('POST', '/api/files', { token: A.token, body: { size: 5, mime: 'image/jpeg' } });
const sfid = r.body.id;
await fetch(`${API}/api/files/${sfid}/chunks/0`, { method: 'PUT', headers: { Authorization: `Bearer ${A.token}`, 'Content-Type': 'application/octet-stream' }, body: Buffer.from('story') });
await json('POST', `/api/files/${sfid}/complete`, { token: A.token });
r = await json('POST', '/api/c/stories', { token: A.token, body: { kind: 'image', fileId: sfid, gallery: true, width: 9, height: 16, hours: 24, audience: [B.id, D.id] } });
check('A posts a story to B (D isn’t a friend → dropped)', r.status === 201 && r.body.audience.length === 1 && r.body.audience[0] === B.id, r);
const sid = r.body.id;
r = await json('GET', '/api/c/stories', { token: B2.token });
const st = r.body.stories.find((x) => x.id === sid);
check('B sees it on his other device with its details', st && st.owner === A.id && st.gallery === true && st.fileId === sfid && st.seen === false, r.body);
check('…and can download its picture', (await fetch(`${API}/api/files/${sfid}`, { headers: { Authorization: `Bearer ${B.token}` } })).status === 200);
check('C (not in the audience) doesn’t see it', !(await json('GET', '/api/c/stories', { token: C.token })).body.stories.some((x) => x.id === sid));
await json('POST', `/api/stories/${sid}/view`, { token: B.token });
r = await json('GET', '/api/c/stories', { token: A.token });
check('A sees 1 view', r.body.stories.find((x) => x.id === sid).views === 1, r.body);
r = await json('POST', '/api/c/memories', { token: A.token, body: { kind: 'image', fileId: sfid } });
check('A saves it to «ذكرياتي»', r.status === 201, r);
const mid = r.body.id;
r = await json('GET', '/api/c/memories', { token: A2.token });
check('«ذكرياتي» on A’s other device', r.body.memories.some((m) => m.id === mid && m.fileId === sfid), r.body);
check('B can’t see A’s memories', !(await json('GET', '/api/c/memories', { token: B.token })).body.memories.some((m) => m.id === mid));
r = await json('DELETE', `/api/c/memories/${mid}`, { token: A.token });
check('delete a memory', r.status === 200 && (await json('GET', '/api/c/memories', { token: A.token })).body.memories.length === 0, r);

// ---- «حذف حسابي»: friends keep the old chat and its files; stories and other chats go ----
const upload = async (who, text, mime = 'image/jpeg') => {
  const f = (await json('POST', '/api/files', { token: who.token, body: { size: Buffer.byteLength(text), mime } })).body.id;
  await fetch(`${API}/api/files/${f}/chunks/0`, { method: 'PUT', headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/octet-stream' }, body: Buffer.from(text) });
  await json('POST', `/api/files/${f}/complete`, { token: who.token });
  return f;
};
const fileStatus = async (who, f) => (await fetch(`${API}/api/files/${f}`, { headers: { Authorization: `Bearer ${who.token}` } })).status;
const E = await mk('ce'), F = await mk('cf');
await befriend(E, F);
await send(E, F, { text: 'keep me' });
const keepF = await upload(E, 'photo'), storyF = await upload(E, 'story2');
r = await send(E, F, { file: { id: keepF, kind: 'image', name: 'p.jpg', mime: 'image/jpeg', size: 5 } });
check('E sends F a photo', r.status === 201, r);
await json('POST', '/api/c/stories', { token: E.token, body: { kind: 'image', fileId: storyF, hours: 24, audience: [F.id] } });
check('F can open E’s story picture', (await fileStatus(F, storyF)) === 200);
r = await json('DELETE', '/api/account', { token: E.token, body: { password: PASS } });
check('E deletes the account', r.status === 204, r);
r = await msgs(F, E);
check('F keeps the whole chat with E', r.status === 200 && r.body.messages.some((m) => m.text === 'keep me') && r.body.messages.some((m) => m.file?.id === keepF), r);
check('…with the photo in it', (await fileStatus(F, keepF)) === 200);
check('…but E’s story picture is gone', (await fileStatus(F, storyF)) === 404);
r = await json('POST', `/api/c/chats/${E.id}/read`, { token: F.token, body: {} });
check('F can still open (mark read) the old chat', r.status === 200, r);
check('F can’t send to a deleted account', (await send(F, E, { text: 'x' })).status >= 400);
r = await json('DELETE', `/api/c/chats/${E.id}?both=0`, { token: F.token });
check('F can delete the old chat', r.status === 200 && (await msgs(F, E)).body.messages.length === 0, r);
// the owner removes a member: everything of theirs goes
const G = await mk('cg');
await befriend(G, F);
await send(G, F, { text: 'bye' });
r = await json('DELETE', `/api/admin/users/${G.id}`, { token: owner });
check('owner removes a member → their chats go', r.status < 300 && (await msgs(F, G)).body.messages.length === 0, r);

// ---- a file goes with the last message that uses it ----
const H = await mk('ch'), I = await mk('ci'), J = await mk('cj');
await befriend(H, I); await befriend(I, J);
const pic = await upload(H, 'shared');
r = await send(H, I, { file: { id: pic, kind: 'image', name: 'p.jpg', mime: 'image/jpeg', size: 6 } });
const pm = r.body.message;
r = await json('POST', `/api/c/chats/${J.id}/messages`, { token: I.token, body: { clientId: cid(), forwardOf: pm.id } });
const copy = r.body.message;
await json('DELETE', `/api/c/messages/${pm.id}?all=1`, { token: H.token });
check('H deletes the photo message: the forwarded copy still opens for I and J', (await fileStatus(I, pic)) === 200 && (await fileStatus(J, pic)) === 200);
await json('DELETE', `/api/c/messages/${copy.id}?all=1`, { token: I.token });
check('the last copy deleted → the file is gone from the server', (await fileStatus(H, pic)) === 404 && (await fileStatus(J, pic)) === 404);
const pic2 = await upload(H, 'chat-file');
await send(H, I, { file: { id: pic2, kind: 'image', name: 'p.jpg', mime: 'image/jpeg', size: 9 } });
await json('DELETE', `/api/c/chats/${I.id}?both=1`, { token: H.token });
check('deleting the chat for both deletes its files too', (await fileStatus(H, pic2)) === 404);

// ---- a wallpaper for both sides ----
const wall = (who, peer, body) => json('PUT', `/api/c/chats/${peer.id}/wall`, { token: who.token, body });
const walls = async (who) => (await json('GET', '/api/c/walls', { token: who.token })).body.walls;
r = await wall(H, I, { kind: 'gradient', colors: ['#112233', '#445566'] });
check('H puts a wallpaper on I’s side', r.status === 200, r);
let w = await walls(I);
check('I sees it, not answered yet; H’s own side is untouched', w.length === 1 && w[0].peer === H.id && w[0].wall.kind === 'gradient' && w[0].kept === false && (await walls(H)).length === 0, w);
check('…and a line in the chat says so', (await msgs(I, H)).body.messages.some((m) => m.system === 'غيّر خلفية المحادثة'));
r = await json('POST', `/api/c/chats/${H.id}/wall/keep`, { token: I.token, body: { id: w[0].id } });
check('I keeps it', r.status === 200 && (await walls(I))[0].kept === true, r);
const wf = await upload(H, 'wallpaper');
r = await wall(H, I, { kind: 'photo', fileId: wf, dim: 0.2 });
w = await walls(I);
check('a photo replaces it and asks again', r.status === 200 && w.length === 1 && w[0].wall.fileId === wf && w[0].kept === false, w);
check('I may open the photo, a stranger may not', (await fileStatus(I, wf)) === 200 && (await fileStatus(J, wf)) === 404);
r = await wall(I, J, { kind: 'photo', fileId: wf, dim: 0.2 });
check('someone else’s photo can’t be used', r.status === 400, r);
r = await wall(H, I, { kind: 'gradient', colors: ['red;x', '#445566'] });
check('a made-up colour is refused', r.status === 400, r);
r = await wall(H, J, { kind: 'design', key: 'stars' });
check('no wallpaper for someone who isn’t a friend', r.status >= 400 && (await walls(J)).length === 0, r);
r = await json('DELETE', `/api/c/chats/${H.id}/wall`, { token: I.token });
check('I removes it: gone, with its photo', r.status === 200 && (await walls(I)).length === 0 && (await fileStatus(I, wf)) === 404, r);

console.log(`\nAll ${passed} cloud chat checks passed.`);
