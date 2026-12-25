import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { Request } from "express";
import { config } from "../config";

const tooMany = { error: { code: "RATE_LIMITED" } };

/** Login / register / refresh: 10 attempts per 15 minutes per IP (AUTH_RATE_LIMIT). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.authRateLimit,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany,
});

/** Keyed by the signed-in user, so one account can't probe from many IPs. */
const byUser = (req: Request) => req.user?.id ?? ipKeyGenerator(req.ip ?? "");

/**
 * Username search: 30 per hour per user. Stops anyone from guessing names
 * to find out who uses the app.
 */
export const searchLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 30,
  keyGenerator: byUser,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany,
});

/** Checking my own password while signed in: 10 per 15 minutes per user. */
export const passwordCheckLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  keyGenerator: byUser,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany,
});

/** Friend requests: 20 per hour per user. */
export const friendRequestLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 20,
  keyGenerator: byUser,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany,
});

/** Anti-flood: 120 messages a minute per user. */
export const sendLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  keyGenerator: byUser,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany,
});

/** General ceiling for every API call. */
export const globalLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany,
});
