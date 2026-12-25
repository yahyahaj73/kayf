import { NextFunction, Request, Response } from "express";
import { queryOne } from "../db/pool";
import { forbidden, unauthorized } from "../lib/http-error";
import { verifyAccessToken } from "../lib/tokens";
import { asyncHandler } from "../lib/async-handler";
import { HttpError } from "../lib/http-error";
import { minVersionCode } from "../modules/releases/releases.service";
import { clientInfo } from "../lib/client-info";
import {
  isSessionActive,
  touchSession,
} from "../modules/sessions/sessions.service";
import { query } from "../db/pool";
import { noteDevice } from "../modules/admin/refs";

interface UserAuthRow {
  id: string;
  role: "owner" | "member";
  status: "pending" | "active" | "rejected" | "suspended";
  token_version: number;
  must_change_password: boolean;
}

/**
 * Verifies the access token AND re-checks the account in the database on every
 * request, so a suspension or password change takes effect immediately rather
 * than when the token expires.
 */
export const requireAuth = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header("authorization") ?? "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) throw unauthorized();

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw unauthorized("TOKEN_INVALID");
    }

    const user = await queryOne<UserAuthRow>(
      "SELECT id, role, status, token_version, must_change_password FROM users WHERE id = $1",
      [payload.sub],
    );
    if (!user || user.token_version !== payload.ver)
      throw unauthorized("TOKEN_INVALID");
    if (user.status !== "active")
      throw forbidden(`ACCOUNT_${user.status.toUpperCase()}`);
    // A session ended from «الجلسات» stops working at once, not when the token expires.
    if (payload.sid && !(await isSessionActive(payload.sid)))
      throw unauthorized("SESSION_ENDED");

    // Forced updates are enforced here, not only in the app: an Android app
    // older than the newest forced release gets 426 for every API call.
    // The owner is exempt so he can always withdraw a bad release.
    // (Web/PWA sends no version header; it always runs the latest code.)
    const appVersion = Number(req.header("x-app-version") ?? NaN);
    if (
      user.role !== "owner" &&
      Number.isFinite(appVersion) &&
      appVersion < (await minVersionCode())
    ) {
      throw new HttpError(426, "UPGRADE_REQUIRED");
    }

    req.user = {
      id: user.id,
      role: user.role,
      mustChangePassword: user.must_change_password,
      sessionId: payload.sid,
    };
    const info = clientInfo(req);
    if (payload.sid) touchSession(payload.sid, info);
    noteDevice(user.id, info);
    touchLastSeen(user.id);
    next();
  },
);

/** "Last seen": at most one write a minute per user. */
function touchLastSeen(userId: string) {
  query(
    `UPDATE users SET last_seen_at = now()
      WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '1 minute')`,
    [userId],
  ).catch(() => undefined);
}

/** Like requireAuth but never fails: sets req.user only for a valid active session. */
export const optionalAuth = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const [scheme, token] = (req.header("authorization") ?? "").split(" ");
    if (scheme === "Bearer" && token) {
      try {
        const payload = verifyAccessToken(token);
        const user = await queryOne<UserAuthRow>(
          "SELECT id, role, status, token_version, must_change_password FROM users WHERE id = $1",
          [payload.sub],
        );
        if (
          user &&
          user.status === "active" &&
          user.token_version === payload.ver &&
          (!payload.sid || (await isSessionActive(payload.sid)))
        ) {
          req.user = {
            id: user.id,
            role: user.role,
            mustChangePassword: user.must_change_password,
          };
        }
      } catch {
        /* anonymous */
      }
    }
    next();
  },
);

/**
 * Users holding a temporary password may only change it. Everything else is
 * blocked until they pick a new one.
 */
export function requirePasswordSet(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  if (req.user?.mustChangePassword)
    return next(forbidden("PASSWORD_CHANGE_REQUIRED"));
  next();
}

export function requireOwner(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== "owner") return next(forbidden("OWNER_ONLY"));
  next();
}
