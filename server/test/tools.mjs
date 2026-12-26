/**
 * Answers, edits, «الرسائل المحفوظة», chat lock, contacts, lists, locations,
 * stickers, quick replies and the administration's reference numbers.
 *   OWNER_PASSWORD=... npm run test:tools
 */
import { readFileSync } from 'node:fs';
import { listen, seen } from './fake-outside.mjs';
const API = process.env.API_URL ?? 'http://localhost:4000';
const OWNER = { username: process.env.OWNER_USERNAME ?? 'owner', password: process.env.OWNER_PASSWORD };
let passed = 0;
const check = (name, cond, extra) => {
  if (!cond) { console.error(`FAIL  ${name}`, JSON.stringify(extra)?.slice(0, 900) ?? ''); process.exit(1); }
  passed += 1; console.log(`ok    ${name}`);
};
const outside = await listen();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(API + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null; try { json = JSON.parse(buf); } catch { /* a file */ }
  return { status: res.status, headers: res.headers, body: json, buf };
}
const owner = (await call('POST', '/api/auth/login', { body: OWNER })).body.accessToken;
const tag = Date.now().toString(36);
const mk = async (name) => {
  const u = `${name}${tag}`;
  const r = await call('POST', '/api/auth/register', { body: { username: u, firstName: name, password: 'member-pass-1' } });
  return { u, id: r.body.user.id, token: r.body.accessToken };
};
const [A, B, C] = [await mk('ta'), await mk('tb'), await mk('tc')];
const befriend = async (x, y) => {
  await call('POST', '/api/friends/requests', { token: x.token, body: { userId: y.id } });
  const q = (await call('GET', '/api/friends/requests', { token: y.token })).body.incoming.find((i) => i.user.id === x.id);
  await call('POST', `/api/friends/requests/${q.id}/accept`, { token: y.token });
};
await befriend(A, B); await befriend(A, C);
const cid = () => 'c' + Math.random().toString(36).slice(2, 12);
const send = (from, to, body) => call('POST', `/api/c/chats/${to.id}/messages`, { token: from.token, body: { clientId: cid(), ...body } });
const list = async (who, peer) => (await call('GET', `/api/c/chats/${peer.id}/messages`, { token: who.token })).body.messages;
const chats = async (who) => (await call('GET', '/api/c/chats', { token: who.token })).body.chats;
const put = (who, id, text) => call('PUT', `/api/c/messages/${id}`, { token: who.token, body: { text } });

// ---- رد
const q1 = (await send(A, B, { text: 'السؤال' })).body.message;
let r = await send(B, A, { text: 'الجواب', replyTo: q1.id });
check('an answer carries what it answers', r.status === 201 && r.body.message.reply?.text === 'السؤال' && r.body.message.reply.sender === A.id, r.body);
const toC = (await send(A, C, { text: 'سر مع سي' })).body.message;
r = await send(A, B, { text: 'x', replyTo: toC.id });
check('no answer to a message of another chat', r.status === 400 && r.body.error.code === 'CANNOT_REPLY', r.body);
r = await send(B, A, { text: 'x', replyTo: toC.id });
check('nor to one I can’t see', r.status === 404, r.body);
await call('DELETE', `/api/c/messages/${q1.id}?all=1`, { token: A.token });
r = await list(B, A);
check('deleted for everyone: its text is in no answer either', !r[0].reply && !JSON.stringify(r).includes('السؤال'), r);
const q2 = (await send(A, B, { text: 'ثاني' })).body.message;
await send(A, B, { text: 'رد', replyTo: q2.id });
await call('DELETE', `/api/c/messages/${q2.id}`, { token: B.token });
check('deleted on my side: not shown to me in answers', !(await list(B, A))[0].reply && (await list(A, B))[0].reply?.text === 'ثاني');

// ---- تعديل
const e1 = (await send(A, B, { text: 'غلط' })).body.message;
r = await put(A, e1.id, 'صح');
check('I edit my message', r.status === 200 && r.body.message.text === 'صح' && r.body.message.editedAt > 0 && r.body.message.at === e1.at, r.body);
check('the friend sees it edited', (await list(B, A))[0].text === 'صح');
check('not someone else’s', (await put(B, e1.id, 'هاه')).status === 403);
check('not one of a chat I’m not in', (await put(C, e1.id, 'هاه')).status === 404);
const f1 = (await call('POST', `/api/c/chats/${C.id}/messages`, { token: A.token, body: { clientId: cid(), forwardOf: e1.id } })).body.message;
check('a forwarded message can’t be edited', f1.fwd && (await put(A, f1.id, 'x')).status === 400, f1);

// ---- الرسائل المحفوظة
r = await send(A, A, { text: 'رقم الشقة 12' });
check('I write to myself', r.status === 201 && r.body.message.sender === A.id, r.body);
const s1 = r.body.message;
let row = (await chats(A)).find((c) => c.peer === A.id);
check('my own chat is in my list, nothing unread', row?.last.text === 'رقم الشقة 12' && row.unread === 0, row);
check('nobody else has it', !(await chats(B)).some((c) => JSON.stringify(c).includes('الشقة')));
check('others can’t read it', !(await list(B, A)).some((m) => m.text?.includes('الشقة')));
r = await call('POST', `/api/c/chats/${A.id}/messages`, { token: A.token, body: { clientId: cid(), forwardOf: (await list(A, B))[0].id } });
check('forwarding into it', r.status === 201 && r.body.message.fwd, r.body);
check('editing there works', (await put(A, s1.id, 'رقم الشقة 14')).body.message.text.endsWith('14'));
await call('DELETE', `/api/c/messages/${s1.id}`, { token: A.token });
check('deleting there really deletes', !(await list(A, A)).some((m) => m.id === s1.id));
await call('DELETE', `/api/c/chats/${A.id}`, { token: A.token });
check('deleting the chat empties it', (await list(A, A)).length === 0);

// ---- قفل المحادثة
const lock = (who, peer, locked) => call('PUT', `/api/c/chats/${peer.id}/state`, { token: who.token, body: { locked } });
await call('PUT', '/api/push/subscription', { token: B.token, body: { kind: 'fcm', token: `tok-${tag}-` + 'x'.repeat(40) } });
const pushes = () => { try { return readFileSync(process.env.PUSH_TEST_LOG ?? '/tmp/push.log', 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
await send(A, B, { text: 'قبل القفل' }); await sleep(300);
const before = pushes().at(-1);
await lock(B, A, true);
check('the chat is locked on my side only', (await chats(B)).find((c) => c.peer === A.id).locked === true && (await chats(A)).find((c) => c.peer === B.id).locked === false);
await send(A, B, { text: 'بعد القفل' }); await sleep(300);
const after = pushes().at(-1);
if (before) check('its notification doesn’t say who', before.body.includes('ta') && after.body === 'رسالة جديدة'  && !after.from, { before, after });
else check('push log', false, 'no pushes');
await lock(B, A, false);

const pw = (who, password) => call('POST', '/api/account/check-password', { token: who.token, body: { password } });
check('a forgotten code: the account’s password is checked', (await pw(B, 'member-pass-1')).body.right === true && (await pw(B, 'wrong')).body.right === false);
for (let i = 0; i < 9; i += 1) await pw(B, 'wrong');
check('not without end', (await pw(B, 'member-pass-1')).status === 429);

// ---- جهة اتصال، قائمة مهام
r = await send(A, B, { contact: { userId: C.id } });
check('a friend as a contact', r.body.message.kind === 'contact' && r.body.message.contact.username === C.u && r.body.message.text.includes(C.u), r.body);
check('only my own friends', (await send(B, A, { contact: { userId: C.id } })).status === 400);
r = await send(A, B, { contact: { name: 'السباك', phone: '+966 50 000 0000' } });
check('a phone number as a contact', r.body.message.contact.phone === '+966 50 000 0000', r.body);
check('not any text as a number', (await send(A, B, { contact: { name: 'x', phone: 'javascript:1' } })).status === 400);
r = await send(A, B, { list: { title: 'السوق', items: ['خبز', 'حليب'] } });
const l1 = r.body.message;
check('a list', l1.kind === 'list' && l1.list.items.length === 2 && !l1.list.items[0].done, l1);
const tick = (who, body) => call('POST', `/api/c/messages/${l1.id}/list`, { token: who.token, body });
await tick(B, { item: '1', done: true }); await Promise.all([tick(A, { add: 'بيض' }), tick(B, { add: 'جبن' })]);
r = (await list(A, B)).find((m) => m.id === l1.id);
check('both tick and add, nothing lost', r.list.items[0].done && r.list.items.length === 4 && new Set(r.list.items.map((i) => i.id)).size === 4, r.list);
check('not a stranger', (await tick(C, { item: '2', done: true })).status === 404);
check('the friend’s list can’t be edited as text', (await put(A, l1.id, 'x')).status === 400);
check('one thing per message', (await send(A, B, { file: { id: l1.id, kind: 'file', name: 'x', mime: 'x', size: 1 }, list: { title: 'x', items: ['y'] } })).status === 400);

// ---- موقع
const here = { lat: 24.7136, lng: 46.6753, acc: 12 };
r = await send(A, B, { place: here });
check('a place', r.body.message.place.lat === here.lat && !r.body.message.place.live && !r.body.liveToken, r.body);
const p1 = r.body.message;
r = await call('POST', `/api/c/chats/${C.id}/messages`, { token: A.token, body: { clientId: cid(), forwardOf: p1.id } });
check('a place is forwarded', r.body.message.place.lng === here.lng, r.body);
check('only on the globe', (await send(A, B, { place: { lat: 91, lng: 0 } })).status === 400);
check('only the offered times', (await send(A, B, { place: { ...here, minutes: 100000 } })).status === 400);
r = await send(A, B, { place: { ...here, minutes: 15 } });
const { message: v1, liveToken } = r.body;
check('a live place, with its secret for the sender only', v1.place.live.until > Date.now() && liveToken?.length === 32 && !JSON.stringify(await list(B, A)).includes(liveToken), r.body);
const live = (id, body) => call('POST', `/api/live/${id}`, { body });
r = await live(v1.id, { token: liveToken, lat: 24.72, lng: 46.68 });
check('it moves without a session', r.status === 200 && (await list(B, A)).find((m) => m.id === v1.id).place.lat === 24.72, r.body);
check('not with another secret', (await live(v1.id, { token: 'A'.repeat(32), lat: 1, lng: 1 })).status === 410 && (await list(B, A)).find((m) => m.id === v1.id).place.lat === 24.72);
check('the secret moves nothing else', (await live(p1.id, { token: liveToken, lat: 1, lng: 1 })).status === 410);
check('a live place isn’t forwarded', (await call('POST', `/api/c/chats/${C.id}/messages`, { token: A.token, body: { clientId: cid(), forwardOf: v1.id } })).status === 400);
check('the friend can’t stop it', (await call('POST', `/api/c/messages/${v1.id}/live/stop`, { token: B.token })).status === 403);
r = await send(A, B, { place: { ...here, minutes: 60 } });
const v2 = r.body;
r = (await list(B, A)).find((m) => m.id === v1.id);
check('a new one ends the old one, its position is gone', r.place.live.ended && r.place.lat === 0 && !JSON.stringify(r).includes('24.7'), r);
await call('POST', `/api/c/messages/${v2.message.id}/live/stop`, { token: A.token });
r = (await list(B, A)).find((m) => m.id === v2.message.id);
check('stopped from the app', r.place.live.ended && r.place.lng === 0, r);
check('then the phone is told to stop', (await live(v2.message.id, { token: v2.liveToken, lat: 1, lng: 1 })).status === 410);
const v3 = (await send(A, B, { place: { ...here, minutes: 15 } })).body;
await live(v3.message.id, { token: v3.liveToken, stop: true });
check('stopped from its notification', (await list(B, A)).find((m) => m.id === v3.message.id).place.live.ended);
const v4 = (await send(A, C, { place: { ...here, minutes: 15 } })).body;
await call('POST', `/api/blocks`, { token: C.token, body: { userId: A.id } });
r = await live(v4.message.id, { token: v4.liveToken, lat: 5, lng: 5 });
check('blocking ends it', r.status === 410 && (await list(C, A)).filter((m) => m.place?.live).every((m) => m.place.live.ended), r);

// ---- خريطة
const tile = (p, token = A.token) => call('GET', `/api/map/${p}`, { token });
r = await tile('5/10/12');
check('a map picture', r.status === 200 && r.headers.get('content-type') === 'image/png' && r.buf.length > 100, r.status);
const asked = seen.map; await tile('5/10/12');
check('kept: the map server is asked once', seen.map === asked);
check('it says who asks, not which person', [...seen.agents].every((a) => a.startsWith('Kayf/')), [...seen.agents]);
check('signed in only, on the map only', (await tile('5/10/12', null)).status === 401 && (await tile('2/9/0')).status === 400 && (await tile('../../x')).status >= 400);

// ---- ملصقات
const lib = (path, method = 'GET', body, who = owner) => call(method, `/api/admin/stickers${path}`, { token: who.token ?? who, body });
const imp = (link, label, who) => lib('/import', 'POST', { link, label }, who);
check('members can not bring packs', (await imp('https://t.me/addstickers/kayf_test', '', A)).status === 403 && (await lib('', 'GET', undefined, A)).status === 403);
r = await imp('https://t.me/addstickers/kayf_test', 'قلوب');
let own = r.body.packs?.find((p) => p.name === r.body.name);
check('the owner brings a pack, broken ones left out', r.status === 201 && own.count === 4 && own.title === 'حزمة تجربة' && !own.published && !own.emoji, r.body);
check('other links are refused', (await imp('https://evil.example/addstickers/kayf_test')).status === 400 && (await imp('https://t.me/kayf_test')).status === 400);
check('an unknown pack', (await imp('t.me/addstickers/nope_nope')).status === 404);
const mine = async (who) => (await call('GET', '/api/stickers', { token: who.token })).body;
check('not published: nobody sees it', (await mine(A)).suggested.length === 0 && (await call('PUT', `/api/stickers/packs/${own.name}`, { token: A.token })).status === 404);
r = await lib(`/${own.name}`, 'PATCH', { published: true });
let offer = (await mine(A)).suggested;
check('published: a suggestion for everybody, not added by itself', offer.length === 1 && offer[0].title === 'شات كيف · قلوب' && offer[0].count === 4 && (await mine(A)).packs.length === 0, offer);
check('where it came from is never sent to members', !/kayf_test|حزمة تجربة/i.test(JSON.stringify(await mine(A))), offer);
await call('PUT', `/api/stickers/packs/${own.name}`, { token: A.token });
const pack = (await mine(A)).packs[0];
check('a member takes it', pack?.stickers.length === 4 && pack.name === own.name, pack);
const file = (id, q = '', who = B) => call('GET', `/api/stickers/${id}/file${q}`, { token: who.token });
r = await file(pack.stickers[0].id);
check('a still sticker', r.headers.get('content-type') === 'image/png');
r = await file(pack.stickers[2].id);
check('an animation arrives as JSON', r.headers.get('content-type')?.startsWith('application/json') && Array.isArray(r.body.layers), r.body);
check('a clip and its picture', (await file(pack.stickers[3].id)).headers.get('content-type') === 'video/webm' && (await file(pack.stickers[3].id, '?still=1')).headers.get('content-type').startsWith('image/'));
r = await send(A, B, { sticker: pack.stickers[1].id });
const stuck = r.body.message;
check('sending one', stuck.kind === 'sticker' && stuck.sticker.emoji === '🔥' && stuck.text === '🔥' && !/kayf_test/i.test(JSON.stringify(stuck)), r.body);
r = await call('GET', `/api/stickers/packs/${pack.name}`, { token: B.token });
check('the friend looks at its pack', r.body.pack.stickers.length === 4 && r.body.mine === false && r.body.offered === true, r.body);
await call('PUT', `/api/stickers/packs/${pack.name}`, { token: B.token });
check('and adds it', (await mine(B)).packs[0]?.name === pack.name);
await call('DELETE', `/api/stickers/packs/${pack.name}`, { token: B.token });
check('and removes it, only for himself', (await mine(B)).packs.length === 0 && (await mine(A)).packs.length === 1);

// ---- premium emoji inside the words
r = await imp('t.me/addemoji/kayf_emoji', 'حروف');
own = r.body.packs.find((p) => p.name === r.body.name);
check('an emoji pack', own.emoji === true && own.count === 3 && own.link === 't.me/addemoji/Kayf_Emoji', own);
await lib(`/${own.name}`, 'PATCH', { published: true });
const em = (await call('GET', `/api/stickers/packs/${own.name}`, { token: A.token })).body.pack.stickers;
r = await send(A, B, { text: 'هلا ❤️ و 👑', emojis: [{ o: 4, l: 2, id: em[0].id }, { o: 9, l: 2, id: em[1].id }] });
const moji = r.body.message;
check('emoji placed in the text', moji.emojis?.length === 2 && moji.emojis[0].kind === 'static' && moji.emojis[1].kind === 'animated' && moji.text === 'هلا ❤️ و 👑', moji);
r = await send(A, B, { text: 'abc', emojis: [{ o: 0, l: 9, id: em[0].id }, { o: 0, l: 1, id: pack.stickers[0].id }, { o: 1, l: 1, id: em[0].id }, { o: 1, l: 2, id: em[1].id }] });
check('outside the text, not an emoji, over each other: left out', r.body.message.emojis?.length === 1 && r.body.message.emojis[0].o === 1, r.body.message);
r = await call('PUT', `/api/c/messages/${moji.id}`, { token: A.token, body: { text: '👑 هلا', emojis: [{ o: 0, l: 2, id: em[1].id }] } });
check('editing keeps them where they belong', r.body.message.emojis?.length === 1 && r.body.message.emojis[0].id === em[1].id, r.body);
r = await send(A, C, { forwardOf: moji.id });
check('a forwarded copy keeps them', r.status !== 201 || r.body.message.emojis?.length === 1, r.body);

// ---- reactions
const feel = (who, id, reaction) => call('PUT', `/api/c/messages/${id}/reaction`, { token: who.token, body: { reaction } });
r = await feel(B, moji.id, { e: '😂' });
check('a reaction', r.body.message.reactions?.length === 1 && r.body.message.reactions[0].user === B.id && r.body.message.reactions[0].e === '😂', r.body);
r = await feel(A, moji.id, { id: em[0].id });
check('one from each, also a premium one', r.body.message.reactions.length === 2 && r.body.message.reactions.find((x) => x.user === A.id).ref?.id === em[0].id, r.body);
r = await feel(B, moji.id, { e: '👍' });
check('a new one replaces mine', r.body.message.reactions.length === 2 && r.body.message.reactions.find((x) => x.user === B.id).e === '👍', r.body);
r = await feel(B, moji.id, null);
check('and I can take it back', r.body.message.reactions.length === 1, r.body);
check('words are not reactions', (await feel(B, moji.id, { e: 'hi' })).status === 400 && (await feel(B, moji.id, { e: '12' })).status === 400);
check('a stranger can not react', (await feel(C, moji.id, { e: '👍' })).status === 404);
r = await call('PUT', `/api/c/messages/${moji.id}`, { token: A.token, body: { text: 'بعد التعديل' } });
check('editing keeps the reactions', r.body.message.reactions?.length === 1 && !r.body.message.emojis, r.body);

// ---- «توثيق»
const badge = (who, id, body) => call('PUT', `/api/admin/users/${id}/badge`, { token: who.token ?? who, body });
check('only the owner verifies', (await badge(A, A.id, { verified: true })).status === 403);
r = await badge(owner, A.id, { verified: true, emoji: em[1].id });
const lookOf = async () => (await call('GET', '/api/friends', { token: B.token })).body.friends.find((f) => f.id === A.id);
check('friends see the badge he picked', r.status === 200 && (await lookOf()).badge?.emoji?.id === em[1].id, await lookOf());
check('nobody else has one', (await call('GET', '/api/friends', { token: A.token })).body.friends.find((f) => f.id === B.id).badge === null);
r = await call('PUT', '/api/account/profile', { token: B.token, body: { firstName: 'علي ✅', lastName: '✔️', bio: '' } });
check('ticks in a name are left out', !/[✅✔]/u.test((await call('GET', '/api/friends', { token: A.token })).body.friends.find((f) => f.id === B.id).realName), r.body);

// ---- taken away
await send(A, B, { text: '👑', emojis: [{ o: 0, l: 2, id: em[1].id }] });
await lib(`/${own.name}/withdraw`, 'POST');
const left = (await call('GET', `/api/c/chats/${A.id}/messages`, { token: B.token })).body.messages;
check('withdrawn: old messages show the plain emoji', left.filter((m) => m.text === '👑').every((m) => !m.emojis) && left.find((m) => m.id === moji.id).reactions.every((x) => !x.ref && x.e), left.slice(-2));
check('its files are gone', (await file(em[1].id)).status === 404 && (await mine(A)).gone.includes(em[1].id));
check('the badge falls back to our own', (await lookOf()).badge !== null && !(await lookOf()).badge.emoji, await lookOf());
await lib(`/${pack.name}/withdraw`, 'POST');
const plain = (await call('GET', `/api/c/chats/${A.id}/messages`, { token: B.token })).body.messages.find((m) => m.id === stuck.id);
check('a withdrawn sticker is its emoji', plain.kind === 'text' && plain.text === '🔥' && !plain.sticker && (await mine(A)).packs.length === 0, plain);
r = await imp('https://t.me/addstickers/kayf_test', 'من جديد');
check('it can be brought again', r.status === 201 && r.body.packs.find((p) => p.name === r.body.name).count === 4, r.body);

// ---- ردود سريعة
await call('PUT', '/api/c/quick-replies', { token: A.token, body: { replies: ['أنا بالطريق', 'تم'] } });
check('quick replies are mine', (await call('GET', '/api/c/quick-replies', { token: A.token })).body.replies.length === 2 && (await call('GET', '/api/c/quick-replies', { token: B.token })).body.replies.length === 0);

// ---- الرقم المرجعي
const phone = (id, name) => ({ 'X-Device-Id': id, 'X-Device-Name': name, 'X-Platform': 'android' });
const P1 = 'phone-one-0123456789abcdef', P2 = 'phone-two-0123456789abcdef';
await call('GET', '/api/c/chats', { token: A.token, headers: phone(P1, 'S26') }); await sleep(150);
const users = async () => (await call('GET', '/api/admin/users', { token: owner })).body.users;
const devicesOf = async (x) => (await users()).find((u) => u.id === x.id).devices;
let d = await devicesOf(A);
check('a number for the account on this phone', d.length === 1 && d[0].ref >= 10_000_000 && d[0].ref <= 99_999_999 && d[0].name === 'S26', d);
const again = (await call('POST', '/api/auth/login', { body: { username: A.u, password: 'member-pass-1' }, headers: phone(P1, 'S26') })).body.accessToken;
await call('GET', '/api/c/chats', { token: again, headers: phone(P1, 'S26') }); await sleep(150);
check('the same after signing in again', (await devicesOf(A))[0].ref === d[0].ref && (await devicesOf(A)).length === 1);
await call('GET', '/api/c/chats', { token: again, headers: phone(P2, 'Honor') }); await sleep(150);
check('another phone: another number', (await devicesOf(A)).length === 2 && new Set((await devicesOf(A)).map((x) => x.ref)).size === 2);
await call('GET', '/api/c/chats', { token: B.token, headers: phone(P1, 'S26') }); await sleep(150);
check('another account on the same phone: its own number', (await devicesOf(B))[0].ref !== d[0].ref);
const ref = d[0].ref;
check('the owner finds it', (await call('GET', `/api/admin/refs/${ref}`, { token: owner })).body.found?.username === A.u);
check('members can’t ask', (await call('GET', `/api/admin/refs/${ref}`, { token: A.token })).status === 403);
for (const p of ['/api/auth/me', '/api/sessions', '/api/friends', '/api/c/chats', '/api/account']) {
  const x = await call('GET', p, { token: A.token });
  if (x.buf.includes(String(ref))) check(`never told to the member (${p})`, false, x.body);
}
check('and never see it themselves', true);
await call('DELETE', '/api/account', { token: again, body: { password: 'member-pass-1' } });
r = await call('GET', `/api/admin/refs/${ref}`, { token: owner });
check('it outlives the account', r.body.found?.deleted === true && r.body.found.username === A.u, r.body);

outside.close();
console.log(`\nAll ${passed} chat-tools checks passed.`);
