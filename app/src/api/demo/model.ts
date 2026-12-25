import { accountFields, DemoAccountFields } from './account';

/** Demo backend: data model and helpers shared by the route files. */

export type Role = 'owner' | 'member';
export type Status = 'pending' | 'active' | 'rejected' | 'suspended';

export interface DemoUser extends DemoAccountFields {
  id: string;
  username: string;
  displayName: string;
  password: string;
  role: Role;
  status: Status;
  mustChangePassword: boolean;
  tempExpiresAt: number | null;
  tokenVersion: number;
  failed: number;
  lockedUntil: number | null;
  createdAt: string;
  approvedAt: string | null;
}

export interface DemoRequest {
  id: string;
  from: string;
  to: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

export interface Db {
  users: DemoUser[];
  refresh: { token: string; userId: string; family: string; revoked: boolean }[];
  requests: DemoRequest[];
  friendships: [string, string][];
  blocks: [string, string][];
  /** Names members gave their friends: `${ownerId}:${friendId}` → name. */
  names?: Record<string, string>;
}

export const DEMO_ACCOUNTS = {
  owner: { username: 'owner', password: 'owner-pass-123' }, // gitleaks:allow (made-up demo account)
  member: { username: 'Ahmed123', password: 'password-123' }, // gitleaks:allow (made-up demo account)
};

export const now = () => new Date().toISOString();
export const rid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
export const lower = (s: string) => s.toLowerCase();

// ---------- helpers ----------

export class Fail extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

export const selfDto = (u: DemoUser) => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  ...accountFields(u),
  role: u.role,
  mustChangePassword: u.mustChangePassword,
  createdAt: u.createdAt,
  photoVisibility: (u as { photoVisibility?: string }).photoVisibility ?? 'friends',
  color: (u as { color?: string }).color ?? null,
  avatarV: null,
  coverV: null,
});
export const publicDto = (u: DemoUser) => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  color: (u as { color?: string }).color ?? null,
});
export const adminDto = (u: DemoUser) => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  role: u.role,
  status: u.status,
  createdAt: u.createdAt,
  approvedAt: u.approvedAt,
  locked: !!u.lockedUntil && u.lockedUntil > Date.now(),
});

export const accessToken = (u: DemoUser) => `demo.${u.id}.${u.tokenVersion}`;

export function session(d: Db, u: DemoUser, family = rid()) {
  const token = rid() + rid();
  d.refresh.push({ token, userId: u.id, family, revoked: false });
  return { accessToken: accessToken(u), refreshToken: token, user: selfDto(u) };
}

export function authed(d: Db, header: string | undefined, allowTemp = false): DemoUser {
  const token = header?.replace(/^Bearer /, '') ?? '';
  const [, id, ver] = token.split('.');
  const u = d.users.find((x) => x.id === id);
  if (!u || String(u.tokenVersion) !== ver) throw new Fail(401, 'TOKEN_INVALID');
  if (u.status !== 'active') throw new Fail(403, `ACCOUNT_${u.status.toUpperCase()}`);
  if (u.mustChangePassword && !allowTemp) throw new Fail(403, 'PASSWORD_CHANGE_REQUIRED');
  return u;
}

export const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
export const areFriends = (d: Db, a: string, b: string) => {
  const [x, y] = pair(a, b);
  return d.friendships.some(([p, q]) => p === x && q === y);
};
export const blocked = (d: Db, by: string, who: string) => d.blocks.some(([p, q]) => p === by && q === who);
export const activeUser = (d: Db, id: string) => {
  const u = d.users.find((x) => x.id === id && x.status === 'active');
  if (!u) throw new Fail(404, 'USER_NOT_FOUND');
  return u;
};
export const member = (d: Db, id: string) => {
  const u = d.users.find((x) => x.id === id);
  if (!u) throw new Fail(404, 'USER_NOT_FOUND');
  if (u.role === 'owner') throw new Fail(403, 'CANNOT_MODIFY_OWNER');
  return u;
};

export function relation(d: Db, me: string, other: string) {
  if (blocked(d, me, other)) return 'blocked';
  if (areFriends(d, me, other)) return 'friend';
  const reqs = d.requests
    .filter((r) => (r.from === me && r.to === other) || (r.from === other && r.to === me))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const r = reqs[0];
  if (r?.from === me && r.status !== 'accepted') return 'outgoing';
  if (r?.from === other && r.status === 'pending') return 'incoming';
  return 'none';
}

export function tempPassword() {
  const a = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const g = () => Array.from({ length: 4 }, () => a[Math.floor(Math.random() * a.length)]).join('');
  return `${g()}-${g()}-${g()}`;
}

export const USERNAME = /^[A-Za-z0-9_.]{3,32}$/;
