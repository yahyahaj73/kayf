import jwt from "jsonwebtoken";
import { createHash, randomBytes, randomUUID } from "crypto";
import { PoolClient } from "pg";
import { config } from "../config";
import { pool } from "../db/pool";

export interface AccessTokenPayload {
  sub: string; // user id
  role: "owner" | "member";
  ver: number; // users.token_version at issue time
  sid?: string; // session id (= refresh-token family)
}

/** Short-lived (15 min) signed token sent with every API request. */
export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, config.jwt.accessSecret, {
    algorithm: "HS256",
    expiresIn: config.jwt.accessTtl as jwt.SignOptions["expiresIn"],
    issuer: "devchat",
    audience: "devchat-app",
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, config.jwt.accessSecret, {
    algorithms: ["HS256"],
    issuer: "devchat",
    audience: "devchat-app",
  }) as AccessTokenPayload;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

type Db = Pick<PoolClient, "query">;

/**
 * Long-lived opaque refresh token. Only its hash is stored, and each use
 * rotates it. Presenting an already-used token means it was stolen, so the
 * whole family (that login session) is revoked.
 */
export async function issueRefreshToken(
  db: Db,
  userId: string,
  familyId: string = randomUUID(),
  deviceName?: string,
): Promise<string> {
  const raw = randomBytes(48).toString("base64url");
  const expiresAt = new Date(
    Date.now() + config.refreshTokenTtlDays * 86_400_000,
  );
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, family_id, device_name, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, sha256(raw), familyId, deviceName ?? null, expiresAt],
  );
  return raw;
}

export async function revokeAllRefreshTokens(
  db: Db,
  userId: string,
): Promise<void> {
  await db.query(
    "UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    [userId],
  );
  await db.query(
    "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    [userId],
  );
}

export async function revokeFamily(familyId: string): Promise<void> {
  await pool.query(
    "UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL",
    [familyId],
  );
  await pool.query(
    "UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL",
    [familyId],
  );
}
