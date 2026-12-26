import type { Badge } from '@/api/endpoints';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import { API_URL } from '@/config';
import { appVersionName, deviceId, deviceNameHeader, platformName } from '@/lib/device-info';
import { openSlot, otherSlot, refreshKey, userKey } from '@/accounts/slots';
import * as storage from '@/security/secure-storage';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    /** Extra details some errors carry (e.g. the two-step hint). */
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  user: SelfUser;
}

export interface SelfUser {
  badge?: Badge | null;
  id: string;
  username: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  bio?: string;
  role: 'owner' | 'member';
  mustChangePassword: boolean;
  createdAt: string;
  photoVisibility?: PhotoVisibility;
  color?: string | null;
  avatarV?: number | null;
  coverV?: number | null;
}

export type PhotoVisibility = 'everyone' | 'friends' | 'nobody' | 'selected';

/** The access token lives only in memory; it is gone when the app closes. */
let accessToken: string | null = null;
let refreshInFlight: Promise<Session | null> | null = null;
let onSessionLost: (() => void) | null = null;
let onUpgradeRequired: (() => void) | null = null;

export function setSessionLostHandler(fn: () => void) {
  onSessionLost = fn;
}

/** Called when the server refuses this (too old) app version with 426. */
export function setUpgradeRequiredHandler(fn: () => void) {
  onUpgradeRequired = fn;
}

export const getAccessToken = () => accessToken;

// Android tells the server its versionCode so forced updates are enforced
// server-side. The web always runs the newest code and sends nothing.
const APP_VERSION = Platform.OS === 'android' ? (Application.nativeBuildVersion ?? '') : '';

export async function saveSession(session: Session) {
  accessToken = session.accessToken;
  const { slot } = await openSlot();
  await storage.setItem(refreshKey(slot), session.refreshToken);
  await saveUser(session.user);
}

export async function saveUser(user: SelfUser) {
  await storage.setItem(userKey((await openSlot()).slot), JSON.stringify(user));
}

/** Who is signed in (null = nobody), read without internet; `other` = my second account on this phone. */
export async function getStoredUser(other = false): Promise<SelfUser | null> {
  try {
    const open = (await openSlot()).slot;
    const slot = other ? otherSlot(open) : open;
    if (!(await storage.getItem(refreshKey(slot)))) return null;
    const saved = await storage.getItem(userKey(slot));
    return saved ? (JSON.parse(saved) as SelfUser) : null;
  } catch {
    return null;
  }
}

export async function clearSession() {
  accessToken = null;
  const { slot } = await openSlot();
  await storage.removeItem(refreshKey(slot));
  await storage.removeItem(userKey(slot));
}

export async function getStoredRefreshToken(): Promise<string | null> {
  return storage.getItem(refreshKey((await openSlot()).slot));
}

/** The app is about to restart for the other account. */
let leaving = false;
/**
 * A refresh token works once: a restart in the middle of an exchange would lose
 * the answer and end the session. Waits for it, and lets no new one begin.
 */
export async function settle() {
  leaving = true;
  await Promise.race([refreshInFlight?.catch(() => undefined), new Promise((r) => setTimeout(r, 10_000))]);
}

// In demo builds requests are answered inside the app. The env var is inlined
// at build time, so in real builds this branch and the demo code are removed.
const transport: typeof fetch =
  process.env.EXPO_PUBLIC_DEMO === '1'
    ? (require('./demo/server').demoFetch as typeof fetch)
    : (...args) => fetch(...args);

async function rawRequest(path: string, init: RequestInit): Promise<Response> {
  try {
    return await transport(`${API_URL}${path}`, init);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let code = 'UNKNOWN';
  let extra: Record<string, unknown> = {};
  try {
    const body = (await res.json()) as { error?: { code?: string } & Record<string, unknown> };
    code = body.error?.code ?? code;
    extra = body.error ?? {};
  } catch {
    /* empty body */
  }
  return new ApiError(res.status, code, extra);
}

/**
 * Exchanges the stored refresh token for a new pair. Concurrent callers share
 * one request, because each refresh token can only be used once.
 * Null = really signed out; throws when the server can't be reached.
 */
export function refreshSession(): Promise<Session | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      if (leaving) throw new ApiError(0, 'NETWORK_ERROR');
      const refreshToken = await getStoredRefreshToken();
      if (!refreshToken) return null;
      const res = await rawRequest('/api/auth/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Platform': platformName,
          'X-App-Version-Name': appVersionName,
          'X-Device-Name': deviceNameHeader,
          ...(deviceId ? { 'X-Device-Id': deviceId } : {}),
        },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        // Only a real refusal ends the session. A server hiccup (5xx, 429…) is
        // like being offline: stay signed in and try again later.
        if (res.status === 401 || res.status === 403) {
          await clearSession();
          return null;
        }
        const err = await parseError(res);
        if (err.code === 'UPGRADE_REQUIRED') onUpgradeRequired?.();
        throw err;
      }
      const session = (await res.json()) as Session;
      await saveSession(session);
      return session;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
}

/** This phone's chat device (sent as X-Chat-Device so the server can tell the account's two phones apart). */
let chatDevice: string | null = null;
export const setChatDevice = (id: string | null) => {
  chatDevice = id;
};

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true } = opts;

  const send = () => {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (APP_VERSION) headers['X-App-Version'] = APP_VERSION;
    headers['X-Platform'] = platformName;
    headers['X-App-Version-Name'] = appVersionName;
    headers['X-Device-Name'] = deviceNameHeader;
    if (deviceId) headers['X-Device-Id'] = deviceId;
    if (chatDevice && path.startsWith('/api/chat/')) headers['X-Chat-Device'] = chatDevice;
    if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
    return rawRequest(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };

  // Just opened: get an access token first (one shared request).
  if (auth && !accessToken && !(await refreshSession())) {
    onSessionLost?.();
    throw new ApiError(401, 'SESSION_EXPIRED');
  }
  let res = await send();

  // Access token expired: refresh once and retry.
  if (res.status === 401 && auth) {
    const session = await refreshSession();
    if (!session) {
      onSessionLost?.();
      throw new ApiError(401, 'SESSION_EXPIRED');
    }
    res = await send();
  }

  if (!res.ok) {
    const err = await parseError(res);
    if (err.code === 'ACCOUNT_SUSPENDED') onSessionLost?.();
    if (err.code === 'UPGRADE_REQUIRED') onUpgradeRequired?.();
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
