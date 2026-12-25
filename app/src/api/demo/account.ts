/**
 * Demo backend: «الحساب» and friend names (mirrors server/src/modules/account
 * and social's friend names). Kept apart so server.ts stays readable.
 */
export interface DemoAccountFields {
  firstName?: string;
  lastName?: string;
  bio?: string;
}

interface Person extends DemoAccountFields {
  id: string;
  username: string;
  displayName: string;
  password: string;
  role?: string;
}

const PUBLIC_USERNAME = /^(?=.*[A-Za-z])[A-Za-z0-9]{3,32}$/;
const lower = (s: string) => s.toLowerCase();

export function accountFields(u: Person) {
  return {
    firstName: u.firstName ?? u.displayName,
    lastName: u.lastName ?? '',
    bio: u.bio ?? '',
  };
}

type Fail = (status: number, code: string) => never;

/** Returns a response for /account/* routes, or null if not one of them. */
export function accountRoute(
  r: string,
  q: URLSearchParams,
  body: any,
  me: Person,
  users: Person[],
  fail: Fail,
): [number, unknown] | null {
  // Profile colour / photo privacy (demo: no photo uploads).
  if (r === 'PUT /profile/settings') {
    if (body?.color !== undefined) (me as any).color = body.color;
    if (body?.photoVisibility) (me as any).photoVisibility = body.photoVisibility;
    return [204, null];
  }
  if (r.startsWith('DELETE /profile/photo/')) return [204, null];
  if (r.startsWith('GET /profile/')) {
    const u = users.find((x) => x.id === r.split('/')[2]);
    if (!u) fail(404, 'USER_NOT_FOUND');
    return [200, { id: u!.id, color: (u as any).color ?? null, avatarV: null, coverV: null }];
  }
  if (r === 'DELETE /account') {
    if (body?.password !== me.password) fail(401, 'INVALID_CREDENTIALS');
    if (me.role === 'owner') fail(400, 'OWNER_CANNOT_DELETE');
    users.splice(users.indexOf(me), 1);
    return [204, null];
  }
  if (r === 'PUT /account/profile') {
    const first = String(body?.firstName ?? '').trim();
    const last = String(body?.lastName ?? '').trim();
    const bio = String(body?.bio ?? '').trim();
    if (!first || first.length > 40 || last.length > 40 || bio.length > 140) fail(400, 'VALIDATION_ERROR');
    Object.assign(me, { firstName: first, lastName: last, bio, displayName: `${first} ${last}`.trim() });
    return [200, { user: me }];
  }
  if (r === 'GET /account/username-status') {
    const u = q.get('u') ?? '';
    if (!PUBLIC_USERNAME.test(u)) return [200, { status: 'invalid' }];
    const owner = users.find((x) => lower(x.username) === lower(u));
    return [200, { status: !owner ? 'available' : owner.id === me.id ? 'mine' : 'taken' }];
  }
  if (r === 'PUT /account/username') {
    const u = String(body?.username ?? '');
    if (!PUBLIC_USERNAME.test(u)) fail(400, 'VALIDATION_ERROR');
    if (users.some((x) => x.id !== me.id && lower(x.username) === lower(u))) fail(409, 'USERNAME_TAKEN');
    me.username = u;
    return [200, { user: me }];
  }
  return null;
}
