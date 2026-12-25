import { randomUUID } from "crypto";
import { query, queryOne } from "../../db/pool";
import { ClientInfo } from "../../lib/client-info";
import { locate } from "../../lib/geo";
import { HttpError, notFound } from "../../lib/http-error";
import { revokeFamily } from "../../lib/tokens";
import { closeSessionSockets } from "../chat/chat.realtime";

/** A new session for a login. Returns its id (also the refresh-token family). */
export async function createSession(
  userId: string,
  info: ClientInfo,
): Promise<string> {
  const id = randomUUID();
  const where = await locate(info.ip);
  await query(
    `INSERT INTO sessions (id, user_id, device_name, platform, app_version, user_agent, ip, country, city)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      userId,
      info.deviceName ?? null,
      info.platform ?? null,
      info.appVersion ?? null,
      info.userAgent ?? null,
      info.ip ?? null,
      where.country,
      where.city,
    ],
  );
  return id;
}

/** Refresh: the session is alive; update where it is now. */
export async function refreshSession(id: string, info: ClientInfo) {
  const where = await locate(info.ip);
  await query(
    `UPDATE sessions SET last_active_at = now(), ip = COALESCE($2, ip), country = COALESCE($3, country),
            city = COALESCE($4, city), app_version = COALESCE($5, app_version), user_agent = COALESCE($6, user_agent),
            device_name = COALESCE($7, device_name), platform = COALESCE($8, platform)
      WHERE id = $1`,
    [
      id,
      info.ip ?? null,
      where.country,
      where.city,
      info.appVersion ?? null,
      info.userAgent ?? null,
      info.deviceName ?? null,
      info.platform ?? null,
    ],
  );
}

export async function isSessionActive(id: string) {
  return !!(await queryOne(
    "SELECT 1 FROM sessions WHERE id = $1 AND revoked_at IS NULL",
    [id],
  ));
}

/**
 * Throttled update on API use (at most once a minute): last active, and where /
 * on what the session is now (IP, country, phone name, app version). Phones send
 * their name and version on every request, so sessions that started on an older
 * app version get filled in too.
 */
export function touchSession(id: string, info: ClientInfo) {
  void (async () => {
    const due = await queryOne<{ ip: string | null }>(
      `SELECT ip FROM sessions WHERE id = $1 AND last_active_at < now() - interval '1 minute'`,
      [id],
    );
    if (!due) return;
    // Look up the country only when the IP changed.
    const where =
      info.ip && info.ip !== due.ip
        ? await locate(info.ip)
        : { country: null, city: null };
    await query(
      `UPDATE sessions SET last_active_at = now(), ip = COALESCE($2, ip),
              country = COALESCE($3, country), city = COALESCE($4, city),
              device_name = COALESCE($5, device_name), platform = COALESCE($6, platform),
              app_version = COALESCE($7, app_version)
        WHERE id = $1`,
      [
        id,
        info.ip ?? null,
        where.country,
        where.city,
        info.deviceName ?? null,
        info.platform ?? null,
        info.appVersion ?? null,
      ],
    );
  })().catch(() => undefined);
}

export async function listSessions(userId: string, currentId?: string) {
  const rows = await query<{
    id: string;
    device_name: string | null;
    platform: string | null;
    app_version: string | null;
    user_agent: string | null;
    ip: string | null;
    country: string | null;
    city: string | null;
    created_at: string;
    last_active_at: string;
  }>(
    `SELECT id, device_name, platform, app_version, user_agent, ip, country, city, created_at, last_active_at
       FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY last_active_at DESC`,
    [userId],
  );
  return {
    sessions: rows.map((r) => ({
      id: r.id,
      current: r.id === currentId,
      deviceName: r.device_name,
      platform: r.platform,
      appVersion: r.app_version,
      userAgent: r.user_agent,
      ip: r.ip?.replace(/^::ffff:/, "") ?? null,
      country: r.country,
      city: r.city,
      createdAt: r.created_at,
      lastActiveAt: r.last_active_at,
    })),
  };
}

async function end(id: string) {
  await query(
    "UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL",
    [id],
  );
  await revokeFamily(id);
  closeSessionSockets(id);
}

/**
 * Like Telegram: a session younger than 24 hours can't end the account's other
 * sessions (so someone who just stole the password can't lock the owner out).
 */
export const NEW_SESSION_MS = 24 * 60 * 60 * 1000;
async function assertOldEnough(userId: string, currentId: string | undefined, targets: string[]) {
  if (!currentId || targets.length === 0) return;
  const cur = await queryOne<{ created_at: Date }>("SELECT created_at FROM sessions WHERE id = $1", [currentId]);
  if (!cur || Date.now() - cur.created_at.getTime() >= NEW_SESSION_MS) return;
  // A new session may still end sessions that are even newer than itself.
  const older = await queryOne(
    "SELECT 1 FROM sessions WHERE user_id = $1 AND id = ANY($2::uuid[]) AND created_at < $3 AND revoked_at IS NULL",
    [userId, targets, cur.created_at],
  );
  if (older)
    throw new HttpError(403, "SESSION_TOO_NEW", undefined, {
      allowedAt: cur.created_at.getTime() + NEW_SESSION_MS,
    });
}

export async function endSession(userId: string, id: string, currentId?: string) {
  const s = await queryOne(
    "SELECT 1 FROM sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
    [id, userId],
  );
  if (!s) throw notFound("SESSION_NOT_FOUND");
  if (id !== currentId) await assertOldEnough(userId, currentId, [id]);
  await end(id);
}

export async function endOtherSessions(userId: string, currentId?: string) {
  const others = await query<{ id: string }>(
    "SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND id <> COALESCE($2::uuid, gen_random_uuid())",
    [userId, currentId ?? null],
  );
  await assertOldEnough(userId, currentId, others.map((o) => o.id));
  for (const s of others) await end(s.id);
  return { ended: others.length };
}

/** Password change / suspension: every session ends. */
export async function endAllSessions(userId: string) {
  const all = await query<{ id: string }>(
    "SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL",
    [userId],
  );
  await query(
    "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    [userId],
  );
  for (const s of all) closeSessionSockets(s.id);
}
