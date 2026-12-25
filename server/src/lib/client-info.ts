import { Request } from "express";

/** What we record about a login (shown to the user in «الجلسات»). */
export interface ClientInfo {
  ip?: string;
  userAgent?: string;
  appVersion?: string;
  platform?: string;
  deviceName?: string;
  /** The same for one phone, whoever signs in on it. */
  deviceId?: string;
}

const clip = (v: string | undefined, n: number) =>
  v ? v.slice(0, n) : undefined;

/** The app sends its device name URI-encoded (headers are ASCII only). */
function headerName(v: string | undefined) {
  if (!v) return undefined;
  try {
    return (
      decodeURIComponent(v)
        .replace(/[\u0000-\u001f]/g, "")
        .trim() || undefined
    );
  } catch {
    return undefined;
  }
}

export function clientInfo(req: Request, deviceName?: string): ClientInfo {
  return {
    ip: req.ip,
    userAgent: clip(req.header("user-agent"), 300),
    appVersion: clip(
      req.header("x-app-version-name") ?? req.header("x-app-version"),
      32,
    ),
    platform: clip(req.header("x-platform"), 16),
    deviceName: clip(deviceName ?? headerName(req.header("x-device-name")), 64),
    deviceId: /^[A-Za-z0-9_-]{16,64}$/.test(req.header("x-device-id") ?? "")
      ? req.header("x-device-id")
      : undefined,
  };
}
