import { authed, Fail, lower, member, now, rid, selfDto, session, DemoUser, USERNAME } from './model';
import type { Ctx } from './server';

/** Demo backend: register, login, refresh, password. */
export async function authRoutes(ctx: Ctx): Promise<[number, unknown] | null> {
  const { d, method, seg, r, q, body, auth } = ctx;
  if (r === 'POST /auth/register') {
    const { username, password } = body ?? {};
    const first: string = (body?.firstName ?? body?.displayName ?? '').trim();
    const last: string = (body?.lastName ?? '').trim();
    if (!USERNAME.test(username ?? '') || !first || (password ?? '').length < 8)
      throw new Fail(400, 'VALIDATION_ERROR');
    if (d.users.some((u) => lower(u.username) === lower(username))) throw new Fail(409, 'USERNAME_TAKEN');
    const u: DemoUser = {
      id: `u-${rid()}`,
      username,
      firstName: first,
      lastName: last || undefined,
      displayName: `${first} ${last}`.trim(),
      password,
      role: 'member',
      status: 'active',
      mustChangePassword: false,
      tempExpiresAt: null,
      tokenVersion: 0,
      failed: 0,
      lockedUntil: null,
      createdAt: now(),
      approvedAt: now(),
    };
    d.users.push(u);
    return [201, session(d, u)];
  }

  if (r === 'POST /auth/login') {
    const u = d.users.find((x) => lower(x.username) === lower(body?.username ?? ''));
    if (!u) throw new Fail(401, 'INVALID_CREDENTIALS');
    if (u.lockedUntil && u.lockedUntil > Date.now()) throw new Fail(423, 'ACCOUNT_LOCKED');
    if (u.password !== body?.password) {
      u.failed += 1;
      if (u.failed >= 5) {
        u.failed = 0;
        u.lockedUntil = Date.now() + 15 * 60_000;
      }
      throw new Fail(401, 'INVALID_CREDENTIALS');
    }
    if (u.status !== 'active') throw new Fail(403, `ACCOUNT_${u.status.toUpperCase()}`);
    if (u.mustChangePassword && u.tempExpiresAt && u.tempExpiresAt < Date.now())
      throw new Fail(403, 'TEMP_PASSWORD_EXPIRED');
    u.failed = 0;
    u.lockedUntil = null;
    return [200, session(d, u)];
  }

  if (r === 'POST /auth/refresh') {
    const t = d.refresh.find((x) => x.token === body?.refreshToken);
    if (!t) throw new Fail(401, 'TOKEN_INVALID');
    if (t.revoked) {
      d.refresh.forEach((x) => x.family === t.family && (x.revoked = true));
      throw new Fail(401, 'TOKEN_REUSED');
    }
    const u = d.users.find((x) => x.id === t.userId);
    if (!u || u.status !== 'active') throw new Fail(401, 'TOKEN_INVALID');
    t.revoked = true;
    return [200, session(d, u, t.family)];
  }

  if (r === 'POST /auth/logout') {
    const t = d.refresh.find((x) => x.token === body?.refreshToken);
    if (t) d.refresh.forEach((x) => x.family === t.family && (x.revoked = true));
    return [204, null];
  }

  if (r === 'GET /auth/me') return [200, { user: selfDto(authed(d, auth, true)) }];

  if (r === 'POST /auth/change-password') {
    const u = authed(d, auth, true);
    if (u.password !== body?.currentPassword) throw new Fail(401, 'INVALID_CREDENTIALS');
    if ((body?.newPassword ?? '').length < 8) throw new Fail(400, 'VALIDATION_ERROR');
    if (body.newPassword === u.password) throw new Fail(400, 'PASSWORD_UNCHANGED');
    u.password = body.newPassword;
    u.mustChangePassword = false;
    u.tempExpiresAt = null;
    u.tokenVersion += 1;
    d.refresh.forEach((x) => x.userId === u.id && (x.revoked = true));
    return [200, session(d, u)];
  }

  return null;
}
