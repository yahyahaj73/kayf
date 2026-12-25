import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * OFFLINE DEMO BACKEND — only used when EXPO_PUBLIC_DEMO=1.
 *
 * A small in-app copy of the real server's rules (approval, owner panel,
 * temp passwords, friend requests, blocking) so the app can be tried on one
 * phone with no internet and no server. Data stays on the device.
 * It is NOT secure and is never included in real builds.
 */

import { type Db, DEMO_ACCOUNTS, type DemoUser, Fail, member, now, type Role, type Status } from './model';
import { adminRoutes } from './routes-admin';
import { authRoutes } from './routes-auth';
import { socialRoutes } from './routes-social';

export { DEMO_ACCOUNTS };

const KEY = 'devchat.demo.db.v1';
let db: Db | null = null;

function seed(): Db {
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const user = (
    id: string,
    username: string,
    displayName: string,
    password: string,
    role: Role,
    status: Status,
    age: number,
  ): DemoUser => ({
    id,
    username,
    displayName,
    password,
    role,
    status,
    mustChangePassword: false,
    tempExpiresAt: null,
    tokenVersion: 0,
    failed: 0,
    lockedUntil: null,
    createdAt: day(age),
    approvedAt: status === 'active' ? day(age) : null,
  });
  return {
    users: [
      user('u-owner', 'owner', 'المالك', DEMO_ACCOUNTS.owner.password, 'owner', 'active', 10),
      user('u-ahmed', 'Ahmed123', 'أحمد محمد', 'password-123', 'member', 'active', 8),
      user('u-sara', 'sara.k', 'سارة', 'password-123', 'member', 'active', 7),
      user('u-faisal', 'faisal', 'فيصل', 'password-123', 'member', 'active', 5),
      user('u-khalid', 'khalid_99', 'خالد', 'password-123', 'member', 'pending', 1),
      user('u-noura', 'noura', 'نورة', 'password-123', 'member', 'pending', 0),
    ],
    refresh: [],
    requests: [
      { id: 'r-1', from: 'u-sara', to: 'u-ahmed', status: 'accepted', createdAt: day(6) },
      { id: 'r-2', from: 'u-faisal', to: 'u-ahmed', status: 'pending', createdAt: day(1) },
    ],
    friendships: [['u-ahmed', 'u-sara']],
    blocks: [],
  };
}

async function load(): Promise<Db> {
  if (db) return db;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    db = raw ? (JSON.parse(raw) as Db) : seed();
  } catch {
    db = seed();
  }
  return db;
}

async function save() {
  if (db) await AsyncStorage.setItem(KEY, JSON.stringify(db));
}

export async function resetDemo() {
  db = seed();
  await save();
}

// ---------- router ----------

export interface Ctx {
  d: Db;
  method: string;
  seg: string[];
  r: string;
  q: URLSearchParams;
  body: any;
  auth?: string;
}

async function route(method: string, path: string, body: any, auth?: string): Promise<[number, unknown]> {
  const d = await load();
  const [p, qs] = path.split('?');
  const q = new URLSearchParams(qs ?? '');
  const seg = (p ?? '').split('/').filter(Boolean); // ['api', ...]
  const r = `${method} /${seg.slice(1).join('/')}`;

  const ctx: Ctx = { d, method, seg, r, q, body, auth };
  for (const routes of [authRoutes, adminRoutes, socialRoutes]) {
    const res = await routes(ctx);
    if (res) return res;
  }
  throw new Fail(404, 'NOT_FOUND');
}

/** Drop-in replacement for fetch() that answers from the in-app demo backend. */
export async function demoFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = (init.headers ?? {}) as Record<string, string>;
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
  await new Promise((r) => setTimeout(r, 150)); // feel like a network call

  let status: number;
  let payload: unknown;
  try {
    [status, payload] = await route(method, path, body, headers.Authorization);
  } catch (e) {
    if (!(e instanceof Fail)) throw e;
    status = e.status;
    payload = { error: { code: e.code } };
  }
  await save();
  return new Response(status === 204 ? null : JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
