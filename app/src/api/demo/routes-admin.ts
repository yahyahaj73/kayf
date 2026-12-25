import { adminDto, authed, Fail, member, now, type Status, tempPassword } from './model';
import type { Ctx } from './server';

/** Demo backend: the owner's control panel. */
export async function adminRoutes(ctx: Ctx): Promise<[number, unknown] | null> {
  const { d, method, seg, r, q, body, auth } = ctx;
  if (seg[1] === 'admin') {
    const owner = authed(d, auth);
    if (owner.role !== 'owner') throw new Fail(403, 'OWNER_ONLY');
    const members = d.users.filter((u) => u.role === 'member');

    if (r === 'GET /admin/stats') {
      const count = (s: Status) => members.filter((u) => u.status === s).length;
      return [200, { pending: count('pending'), active: count('active'), suspended: count('suspended') }];
    }
    if (r === 'GET /admin/users') {
      const status = q.get('status');
      const list = members
        .filter((u) => !status || u.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return [200, { users: list.map(adminDto) }];
    }
    const id = seg[3] ?? '';
    const action = seg[4];
    if (method === 'DELETE' && seg[2] === 'users') {
      member(d, id);
      d.users = d.users.filter((u) => u.id !== id);
      d.requests = d.requests.filter((x) => x.from !== id && x.to !== id);
      d.friendships = d.friendships.filter(([a, b]) => a !== id && b !== id);
      d.blocks = d.blocks.filter(([a, b]) => a !== id && b !== id);
      return [204, null];
    }
    const u = member(d, id);
    const move = (from: Status[], to: Status) => {
      if (!from.includes(u.status)) throw new Fail(400, 'INVALID_STATUS_CHANGE');
      u.status = to;
      if (to === 'active' && !u.approvedAt) u.approvedAt = now();
      if (to === 'suspended') {
        u.tokenVersion += 1;
        d.refresh.forEach((x) => x.userId === u.id && (x.revoked = true));
      }
      return [200, { user: adminDto(u) }] as [number, unknown];
    };
    if (action === 'approve') return move(['pending', 'rejected'], 'active');
    if (action === 'reject') return move(['pending'], 'rejected');
    if (action === 'suspend') return move(['active'], 'suspended');
    if (action === 'unsuspend') return move(['suspended'], 'active');
    if (action === 'temp-password') {
      if (u.status !== 'active') throw new Fail(400, 'USER_NOT_ACTIVE');
      const typed = (body as { password?: string } | undefined)?.password;
      const temp = typed && typed.length >= 8 ? typed : tempPassword();
      u.password = temp;
      u.mustChangePassword = true;
      u.tempExpiresAt = Date.now() + 24 * 3_600_000;
      u.tokenVersion += 1;
      u.failed = 0;
      u.lockedUntil = null;
      d.refresh.forEach((x) => x.userId === u.id && (x.revoked = true));
      return [200, { tempPassword: temp, expiresAt: new Date(u.tempExpiresAt).toISOString() }];
    }
  }

  return null;
}
