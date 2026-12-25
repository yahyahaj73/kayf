import { accountRoute } from './account';
import {
  activeUser,
  areFriends,
  authed,
  blocked,
  type DemoRequest,
  Fail,
  lower,
  now,
  pair,
  publicDto,
  relation,
  rid,
  selfDto,
} from './model';
import type { Ctx } from './server';

/** Demo backend: account, search, friends, requests, blocks. */
export async function socialRoutes(ctx: Ctx): Promise<[number, unknown] | null> {
  const { d, method, seg, r, q, body, auth } = ctx;
  const me = authed(d, auth);

  const acc = accountRoute(r, q, body, me, d.users, (status, code) => {
    throw new Fail(status, code);
  });
  // Routes that return the account send it in the public self shape.
  if (acc) return (acc[1] as { user?: unknown } | null)?.user ? [200, { user: selfDto(me) }] : acc;

  // «كتم» (demo: nothing is pushed anyway).
  if (method === 'PUT' && seg[1] === 'friends' && seg[2] && seg[3] === 'mute') {
    const ms: Record<string, number> = { '1h': 3_600_000, '8h': 28_800_000, '2d': 172_800_000 };
    const m = String(body?.mute ?? 'off');
    return [
      200,
      {
        mutedUntil: m === 'off' ? null : m === 'always' ? 'always' : new Date(Date.now() + (ms[m] ?? 0)).toISOString(),
      },
    ];
  }
  if (method === 'PUT' && seg[1] === 'friends' && seg[2] && seg[3] === 'name') {
    if (!d.friendships.some(([a, b]) => (a === me.id && b === seg[2]) || (b === me.id && a === seg[2])))
      throw new Fail(404, 'NOT_FRIENDS');
    d.names ??= {};
    const name = String(body?.name ?? '').trim();
    if (name) d.names[`${me.id}:${seg[2]}`] = name.slice(0, 64);
    else delete d.names[`${me.id}:${seg[2]}`];
    return [204, null];
  }

  if (r === 'GET /users/search') {
    const name = q.get('username') ?? '';
    const u = d.users.find((x) => lower(x.username) === lower(name) && x.status === 'active' && x.id !== me.id);
    return [200, { user: u ? { ...publicDto(u), relation: relation(d, me.id, u.id) } : null }];
  }

  if (r === 'GET /friends/requests') {
    const map = (x: DemoRequest, other: string) => ({
      id: x.id,
      createdAt: x.createdAt,
      user: publicDto(d.users.find((u) => u.id === other)!),
    });
    const isActive = (id: string) => d.users.some((u) => u.id === id && u.status === 'active');
    return [
      200,
      {
        incoming: d.requests
          .filter((x) => x.to === me.id && x.status === 'pending' && isActive(x.from) && !blocked(d, me.id, x.from))
          .map((x) => map(x, x.from)),
        outgoing: d.requests
          .filter((x) => x.from === me.id && x.status !== 'accepted' && isActive(x.to))
          .map((x) => map(x, x.to)),
      },
    ];
  }

  if (r === 'POST /friends/requests') {
    const target = body?.userId as string;
    if (target === me.id) throw new Fail(400, 'CANNOT_ADD_SELF');
    activeUser(d, target);
    if (blocked(d, me.id, target)) throw new Fail(400, 'USER_BLOCKED_BY_YOU');
    if (blocked(d, target, me.id)) return [200, { relation: 'outgoing' }];
    if (areFriends(d, me.id, target)) return [200, { relation: 'friend' }];
    const reverse = d.requests.find((x) => x.from === target && x.to === me.id && x.status === 'pending');
    if (reverse) {
      reverse.status = 'accepted';
      d.friendships.push(pair(me.id, target));
      return [200, { relation: 'friend' }];
    }
    const mine = d.requests.find((x) => x.from === me.id && x.to === target);
    if (!mine) d.requests.push({ id: `r-${rid()}`, from: me.id, to: target, status: 'pending', createdAt: now() });
    else if (mine.status === 'accepted') {
      mine.status = 'pending';
      mine.createdAt = now();
    }
    return [200, { relation: 'outgoing' }];
  }

  if (method === 'POST' && seg[1] === 'friends' && seg[2] === 'requests' && seg[3]) {
    const x = d.requests.find((y) => y.id === seg[3] && y.to === me.id && y.status === 'pending');
    if (!x) throw new Fail(404, 'REQUEST_NOT_FOUND');
    const accept = seg[4] === 'accept';
    x.status = accept ? 'accepted' : 'declined';
    if (accept && !areFriends(d, me.id, x.from)) d.friendships.push(pair(me.id, x.from));
    return [200, { relation: accept ? 'friend' : 'none' }];
  }

  if (method === 'DELETE' && seg[1] === 'friends' && seg[2] === 'requests' && seg[3]) {
    d.requests = d.requests.filter((x) => !(x.id === seg[3] && x.from === me.id && x.status !== 'accepted'));
    return [204, null];
  }

  if (r === 'GET /friends') {
    const ids = d.friendships.filter(([a, b]) => a === me.id || b === me.id).map(([a, b]) => (a === me.id ? b : a));
    const list = d.users
      .filter((u) => ids.includes(u.id) && u.status === 'active')
      .map((u) => {
        const custom = d.names?.[`${me.id}:${u.id}`] ?? null;
        return {
          ...publicDto(u),
          displayName: custom ?? u.displayName,
          realName: u.displayName,
          customName: custom,
          bio: u.bio ?? '',
          since: u.createdAt,
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
    return [200, { friends: list }];
  }

  if (method === 'DELETE' && seg[1] === 'friends' && seg[2]) {
    const [x, y] = pair(me.id, seg[2]);
    d.friendships = d.friendships.filter(([a, b]) => !(a === x && b === y));
    return [204, null];
  }

  if (r === 'GET /blocks') {
    const ids = d.blocks.filter(([a]) => a === me.id).map(([, b]) => b);
    return [200, { users: d.users.filter((u) => ids.includes(u.id)).map(publicDto) }];
  }

  if (r === 'POST /blocks') {
    const other = body?.userId as string;
    if (other === me.id) throw new Fail(400, 'CANNOT_BLOCK_SELF');
    activeUser(d, other);
    if (!blocked(d, me.id, other)) d.blocks.push([me.id, other]);
    const [x, y] = pair(me.id, other);
    d.friendships = d.friendships.filter(([a, b]) => !(a === x && b === y));
    d.requests = d.requests.filter(
      (z) =>
        !(((z.from === me.id && z.to === other) || (z.from === other && z.to === me.id)) && z.status !== 'accepted'),
    );
    return [204, null];
  }

  if (method === 'DELETE' && seg[1] === 'blocks' && seg[2]) {
    d.blocks = d.blocks.filter(([a, b]) => !(a === me.id && b === seg[2]));
    return [204, null];
  }

  return null;
}
