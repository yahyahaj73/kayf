/**
 * End-to-end test of the in-app update system against a running server.
 *   API_URL=... OWNER_USERNAME=... OWNER_PASSWORD=... CI_UPLOAD_TOKEN=... npm run test:releases
 * Uses version codes from 900000 up so it never collides with real builds.
 * Run only against a test database.
 */
import { createHash, createPrivateKey, randomBytes, sign } from 'crypto';

const API = process.env.API_URL ?? 'http://localhost:4000';
const TOKEN = process.env.CI_UPLOAD_TOKEN;
const OWNER = { username: process.env.OWNER_USERNAME ?? 'owner', password: process.env.OWNER_PASSWORD };
const SIGNER = '68:9C:37:8F:61:4D:42:C6:B9:B7:06:D6:B5:19:1D:15:97:20:4B:67:64:34:F7:72:F7:F1:3A:0A:8F:C2:24:8F';
const BASE = 900000 + Math.floor(Math.random() * 1000) * 10;

// A key made here for the test, NOT trusted by a real server. Run the server with
// UPDATE_SIGNING_PUBLIC_KEY=58a84b3424de31a04ae2c3ef410b795d0d22453a947a22304a784d9809a83e20
const SIGNING_KEY = createPrivateKey({
  key: Buffer.concat([
    Buffer.from('302e020100300506032b657004220420', 'hex'),
    createHash('sha256').update('kayf update test key, never trusted by a real server').digest(),
  ]),
  format: 'der',
  type: 'pkcs8',
});
const PKG = process.env.APP_PACKAGE ?? 'com.kayfchat.app';
const signUpdate = (versionCode, size, shaHex) =>
  sign(null, Buffer.from(`kayf-update-v1\n${PKG}\n${versionCode}\n${size}\n${shaHex}`), SIGNING_KEY).toString('base64');

let passed = 0;
const check = (name, cond, extra) => {
  if (!cond) { console.error(`FAIL  ${name}`, extra ?? ''); process.exit(1); }
  passed += 1; console.log(`ok    ${name}`);
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const fakeApk = (n = 200_000) => Buffer.concat([Buffer.from('504b0304', 'hex'), randomBytes(n)]);

async function json(method, path, { token, body, appVersion } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(appVersion ? { 'X-App-Version': String(appVersion) } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function upload(apk, versionCode, { token = TOKEN, shaOverride, signer = SIGNER, signature } = {}) {
  const res = await fetch(`${API}/api/ci/releases`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/vnd.android.package-archive',
      'X-Version-Code': String(versionCode),
      'X-Version-Name': `0.1.0-test${versionCode}`,
      'X-Sha256': shaOverride ?? sha(apk),
      'X-Signer-Sha256': signer,
      'X-Update-Signature': signature ?? signUpdate(versionCode, apk.length, sha(apk)),
    },
    body: apk,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

// ---- CI upload ----
const apk1 = fakeApk();
let r = await upload(apk1, BASE + 1, { token: 'x'.repeat(40) });
check('upload with a wrong token → 401', r.status === 401, r);
r = await upload(apk1, BASE + 1, { shaOverride: '0'.repeat(64) });
check('upload with a wrong sha256 → 400', r.status === 400 && r.body.error.code === 'SHA256_MISMATCH', r);
r = await upload(apk1, BASE + 1, { signer: 'AA'.repeat(32) });
check('upload signed with another key → 400', r.status === 400 && r.body.error.code === 'WRONG_SIGNING_KEY', r);
r = await upload(Buffer.from('not an apk at all'), BASE + 1);
check('upload that is not an APK → 400', r.status === 400 && r.body.error.code === 'NOT_AN_APK', r);
r = await upload(apk1, BASE + 1, { signature: randomBytes(64).toString('base64') });
check('upload with a forged Ed25519 signature → 400', r.status === 400 && r.body.error.code === 'BAD_UPDATE_SIGNATURE', r);
r = await upload(apk1, BASE + 1, { signature: signUpdate(BASE + 99, apk1.length, sha(apk1)) });
check('signature made for another version (replay) → 400', r.status === 400 && r.body.error.code === 'BAD_UPDATE_SIGNATURE', r);
r = await upload(apk1, BASE + 1);
check('CI uploads a build → draft', r.status === 201 && r.body.release.status === 'draft', r);
const rel1 = r.body.release;
r = await upload(apk1, BASE + 1);
check('same version again → 409', r.status === 409, r);

// ---- nothing reaches phones until the owner publishes ----
r = await json('GET', `/api/app/latest?versionCode=${BASE}`);
check('draft is NOT offered to phones', r.body.updateAvailable === false, r);
const dl = await fetch(`${API}/api/app/releases/${rel1.id}/apk`);
check('draft APK cannot be downloaded', dl.status === 404);

// ---- owner ----
const login = await json('POST', '/api/auth/login', { body: OWNER });
const owner = login.body.accessToken;
r = await json('GET', '/api/admin/releases', { token: owner });
check('owner sees the draft', r.body.releases.some((x) => x.id === rel1.id && x.status === 'draft'), r);

// ---- owner-only test channel ----
r = await json('POST', `/api/admin/releases/${rel1.id}/test`, { token: owner });
check('owner publishes to his own phone only (testing)', r.body.release.status === 'testing', r);
r = await json('GET', `/api/app/latest?versionCode=${BASE}`);
check('anonymous phones do not see the test release', r.body.updateAvailable === false, r);
r = await json('GET', `/api/app/latest?versionCode=${BASE}`, { token: owner });
check("the owner's phone gets the test release with its signature", r.body.updateAvailable && r.body.testing && r.body.release.signature?.length === 88, r);
let t = await fetch(`${API}/api/app/releases/${rel1.id}/apk`);
check('test APK cannot be downloaded without the owner token', t.status === 404);
t = await fetch(`${API}/api/app/releases/${rel1.id}/apk`, { headers: { Authorization: `Bearer ${owner}` } });
check('…the owner can download it', t.status === 200 && sha(Buffer.from(await t.arrayBuffer())) === sha(apk1));

r = await json('POST', `/api/admin/releases/${rel1.id}/publish`, { token: owner, body: { mandatory: true } });
check('forced publish is refused before the owner installed it', r.status === 400 && r.body.error.code === 'TEST_ON_OWNER_PHONE_FIRST', r);
r = await json('POST', '/api/app/installed', { body: { versionCode: BASE + 1 } });
check('an anonymous install report verifies nothing', r.body.verified === false, r);
r = await json('POST', '/api/app/installed', { token: owner, body: { versionCode: BASE + 1 } });
check("the owner's phone confirms it runs the test version", r.body.verified === true, r);

r = await json('POST', `/api/admin/releases/${rel1.id}/publish`, { token: owner, body: { mandatory: false, notes: 'تحسينات' } });
check('owner publishes as optional', r.body.release.status === 'published' && !r.body.release.mandatory, r);

r = await json('GET', `/api/app/latest?versionCode=${BASE}`);
check('older phone sees an optional update', r.body.updateAvailable && !r.body.mandatory && r.body.release.sha256 === sha(apk1), r);
r = await json('GET', `/api/app/latest?versionCode=${BASE + 1}`);
check('up-to-date phone sees no update', r.body.updateAvailable === false, r);

// ---- download, full and resumed ----
let res = await fetch(`${API}/api/app/releases/${rel1.id}/apk`);
let buf = Buffer.from(await res.arrayBuffer());
check('full download matches sha256', res.status === 200 && sha(buf) === sha(apk1) && res.headers.get('accept-ranges') === 'bytes');
const cut = 77_777;
const part1 = Buffer.from(await (await fetch(`${API}/api/app/releases/${rel1.id}/apk`, { headers: { Range: `bytes=0-${cut - 1}` } })).arrayBuffer());
res = await fetch(`${API}/api/app/releases/${rel1.id}/apk`, { headers: { Range: `bytes=${cut}-` } });
const part2 = Buffer.from(await res.arrayBuffer());
check('interrupted download resumes from the same byte (206)', res.status === 206 && sha(Buffer.concat([part1, part2])) === sha(apk1), res.status);
res = await fetch(`${API}/api/app/releases/${rel1.id}/apk`, { headers: { Range: `bytes=${apk1.length + 10}-` } });
check('range past the end → 416', res.status === 416);

// ---- mandatory ----
r = await upload(fakeApk(), BASE + 2);
const rel2 = r.body.release;
await json('POST', '/api/app/installed', { token: owner, body: { versionCode: BASE + 2 } });
r = await json('POST', `/api/admin/releases/${rel2.id}/publish`, { token: owner, body: { mandatory: true } });
check('owner publishes a forced update', r.body.release.mandatory === true, r);
r = await json('GET', `/api/app/latest?versionCode=${BASE + 1}`);
check('older phone must update', r.body.updateAvailable && r.body.mandatory === true, r);
r = await json('GET', '/api/admin/releases', { token: owner });
check('previous release moved to archive', r.body.releases.find((x) => x.id === rel1.id).status === 'archived', r);

r = await upload(fakeApk(), BASE + 3);
const rel3 = r.body.release;
await json('POST', `/api/admin/releases/${rel3.id}/publish`, { token: owner, body: { mandatory: false } });
r = await json('GET', `/api/app/latest?versionCode=${BASE + 1}`);
check('a later optional release keeps forcing phones older than the forced one', r.body.mandatory === true, r);
r = await json('GET', `/api/app/latest?versionCode=${BASE + 2}`);
check('…but is optional for phones that already have the forced one', r.body.updateAvailable && r.body.mandatory === false, r);

r = await json('POST', `/api/admin/releases/${rel3.id}/mandatory`, { token: owner, body: { mandatory: true } });
check('switching to forced is refused before the owner tested it', r.status === 400, r);
await json('POST', '/api/app/installed', { token: owner, body: { versionCode: BASE + 3 } });
r = await json('POST', `/api/admin/releases/${rel3.id}/mandatory`, { token: owner, body: { mandatory: true } });
check('owner can switch the published release to forced', r.body.release.mandatory === true, r);
r = await json('GET', `/api/app/latest?versionCode=${BASE + 2}`);
check('…and then it is forced for everyone older', r.body.mandatory === true, r);

// ---- forced updates are enforced by the server ----
r = await json('GET', '/api/admin/releases', { token: owner, appVersion: BASE + 1 });
check('the owner is never locked out, even on an old version', r.status === 200, r.status);
r = await json('GET', `/api/app/latest?versionCode=${BASE + 2}`, { token: owner });
check('…and the forced update is optional for the owner', r.body.updateAvailable && r.body.mandatory === false, r);

// ---- withdraw ----
r = await json('POST', `/api/admin/releases/${rel3.id}/withdraw`, { token: owner });
check('owner withdraws (stops) the release', r.body.release.status === 'withdrawn', r);
r = await json('GET', `/api/app/latest?versionCode=${BASE + 2}`);
check('withdrawn release is no longer offered', r.body.updateAvailable === false, r);

// ---- keep only the newest files ----
for (let i = 4; i <= 6; i += 1) await upload(fakeApk(50_000), BASE + i);
r = await json('GET', '/api/admin/releases', { token: owner });
const mine = r.body.releases.filter((x) => x.versionCode > BASE && x.versionCode <= BASE + 6);
const withFile = mine.filter((x) => x.hasFile).map((x) => x.versionCode).sort();
check('server keeps only the newest 2 APK files', JSON.stringify(withFile) === JSON.stringify([BASE + 5, BASE + 6]), withFile);
check('history of old releases is kept', mine.length === 6, mine.length);
r = await json('POST', `/api/admin/releases/${rel1.id}/publish`, { token: owner, body: { mandatory: false } });
check('a release whose file was pruned cannot be published', r.status === 400, r);

// ---- delete ----
r = await json('DELETE', `/api/admin/releases/${rel1.id}`, { token: owner });
check('owner deletes an old release', r.status === 204, r);

// ---- auto-archive, restore ----
const byVc = async (vc) =>
  (await json('GET', '/api/admin/releases', { token: owner })).body.releases.find((x) => x.versionCode === vc);
const r4 = await byVc(BASE + 4), r5 = await byVc(BASE + 5), r6 = await byVc(BASE + 6);
await json('POST', `/api/admin/releases/${r6.id}/test`, { token: owner });
check('test-publishing a build archives older drafts', (await byVc(BASE + 4)).status === 'archived' && (await byVc(BASE + 5)).status === 'archived');
r = await json('POST', `/api/admin/releases/${r5.id}/restore`, { token: owner });
check('owner restores an archived build (file still on the server)', r.body.release?.status === 'draft', r);
r = await json('POST', `/api/admin/releases/${r4.id}/restore`, { token: owner });
check('a build whose file was deleted cannot be restored', r.status === 400 && r.body.error.code === 'RELEASE_FILE_DELETED', r);
r = await json('POST', `/api/admin/releases/${r6.id}/publish`, { token: owner, body: { mandatory: false } });
check('publishing archives older drafts again', r.body.release.status === 'published' && (await byVc(BASE + 5)).status === 'archived', r);
r = await json('POST', `/api/admin/releases/${r5.id}/restore`, { token: owner });
check('a build older than the published one cannot be restored', r.status === 400 && r.body.error.code === 'OLDER_THAN_PUBLISHED', r);
r = await json('POST', `/api/admin/releases/${r6.id}/restore`, { token: owner });
check('a published build is not "restored"', r.status === 400 && r.body.error.code === 'NOT_ARCHIVED', r);
r = await json('DELETE', `/api/admin/releases/${r5.id}`, { token: owner });
check('owner deletes an archived build', r.status === 204 && !(await byVc(BASE + 5)), r);
await json('POST', `/api/admin/releases/${r6.id}/withdraw`, { token: owner });

// ---- permissions ----
const reg = `m_${Date.now().toString(36)}`;
await json('POST', '/api/auth/register', { body: { username: reg, displayName: 'م', password: 'member-pass-1' } });
r = await json('GET', '/api/admin/users?status=active', { token: owner });
const m = r.body.users.find((u) => u.username === reg);
await json('POST', `/api/admin/users/${m.id}/approve`, { token: owner });
const member = (await json('POST', '/api/auth/login', { body: { username: reg, password: 'member-pass-1' } })).body.accessToken;
r = await json('GET', '/api/friends', { token: member, appVersion: BASE + 2 });
// rel3 (forced) was withdrawn above, so the newest forced release is rel2.
check('a member app at the forced version can use the API', r.status === 200, r.status);
r = await json('GET', '/api/friends', { token: member, appVersion: BASE + 1 });
check('a member app older than the forced version gets 426 from the server', r.status === 426 && r.body.error.code === 'UPGRADE_REQUIRED', r);
r = await json('GET', '/api/friends', { token: member });
check('web (no version header) is not blocked', r.status === 200, r.status);
r = await json('GET', '/api/admin/releases', { token: member });
check('members cannot see or manage releases', r.status === 403, r);
r = await json('POST', `/api/admin/releases/${rel2.id}/publish`, { token: member, body: { mandatory: true } });
check('members cannot publish', r.status === 403, r);

console.log(`\nAll ${passed} update-system checks passed.`);
