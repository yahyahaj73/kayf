import { config } from "../../config";
import { query, queryOne, transaction } from "../../db/pool";
import { audit } from "../../lib/audit";
import { badRequest, forbidden, notFound } from "../../lib/http-error";
import { generateTempPassword, hashPassword } from "../../lib/password";
import { revokeAllRefreshTokens } from "../../lib/tokens";
import { closeUserSockets } from "../chat/chat.realtime";
import { refsOf } from "./refs";
import { UserRow, toAdminDto } from "../users/user.model";

type Status = UserRow["status"];

async function getMember(id: string): Promise<UserRow> {
  const user = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [
    id,
  ]);
  if (!user) throw notFound("USER_NOT_FOUND");
  // The owner account can never be changed from the panel.
  if (user.role === "owner") throw forbidden("CANNOT_MODIFY_OWNER");
  return user;
}

export async function stats() {
  const row = await queryOne<{
    pending: string;
    active: string;
    suspended: string;
  }>(
    `SELECT count(*) FILTER (WHERE status = 'pending')   AS pending,
            count(*) FILTER (WHERE status = 'active')    AS active,
            count(*) FILTER (WHERE status = 'suspended') AS suspended
       FROM users WHERE role = 'member'`,
  );
  return {
    pending: Number(row?.pending ?? 0),
    active: Number(row?.active ?? 0),
    suspended: Number(row?.suspended ?? 0),
  };
}

export async function listUsers(status?: Status) {
  const rows = status
    ? await query<UserRow>(
        "SELECT * FROM users WHERE role = 'member' AND status = $1 ORDER BY created_at DESC LIMIT 500",
        [status],
      )
    : await query<UserRow>(
        "SELECT * FROM users WHERE role = 'member' ORDER BY created_at DESC LIMIT 500",
      );
  const devices = await refsOf(rows.map((r) => r.id));
  return rows.map((r) => ({
    ...toAdminDto(r),
    devices: devices.get(r.id) ?? [],
  }));
}

async function setStatus(
  ownerId: string,
  userId: string,
  allowedFrom: Status[],
  to: Status,
  action:
    "user.approved" | "user.rejected" | "user.suspended" | "user.unsuspended",
) {
  const user = await getMember(userId);
  if (!allowedFrom.includes(user.status))
    throw badRequest("INVALID_STATUS_CHANGE");

  const updated = await transaction(async (db) => {
    const res = await db.query<UserRow>(
      `UPDATE users
          SET status = $2::user_status,
              approved_at = CASE WHEN $2::user_status = 'active' AND approved_at IS NULL THEN now() ELSE approved_at END,
              approved_by = CASE WHEN $2::user_status = 'active' AND approved_by IS NULL THEN $3::uuid ELSE approved_by END,
              token_version = token_version + CASE WHEN $2::user_status = 'suspended' THEN 1 ELSE 0 END
        WHERE id = $1
        RETURNING *`,
      [userId, to, ownerId],
    );
    if (to === "suspended") await revokeAllRefreshTokens(db, userId); // sign out immediately
    return res.rows[0]!;
  });
  if (to === "suspended") closeUserSockets(userId);
  await audit(action, ownerId, userId);
  return toAdminDto(updated);
}

export const approve = (ownerId: string, userId: string) =>
  setStatus(
    ownerId,
    userId,
    ["pending", "rejected"],
    "active",
    "user.approved",
  );

export const reject = (ownerId: string, userId: string) =>
  setStatus(ownerId, userId, ["pending"], "rejected", "user.rejected");

export const suspend = (ownerId: string, userId: string) =>
  setStatus(ownerId, userId, ["active"], "suspended", "user.suspended");

export const unsuspend = (ownerId: string, userId: string) =>
  setStatus(ownerId, userId, ["suspended"], "active", "user.unsuspended");

export async function remove(ownerId: string, userId: string) {
  await getMember(userId);
  await audit("user.deleted", ownerId, userId);
  await transaction(async (db) => {
    await db.query("DELETE FROM messages WHERE user_a = $1 OR user_b = $1", [
      userId,
    ]);
    await db.query("DELETE FROM chat_state WHERE peer_id = $1", [userId]);
    await db.query("DELETE FROM cloud_files WHERE owner_id = $1", [userId]);
    await db.query("DELETE FROM users WHERE id = $1", [userId]);
  });
  closeUserSockets(userId);
}

/**
 * Issues a one-time temporary password for a member who forgot theirs.
 * The owner sees it once, here, and must pass it on. It expires in 24h and
 * the member is forced to choose a new password on first login.
 */
export async function issueTempPassword(
  ownerId: string,
  userId: string,
  chosen?: string,
) {
  const user = await getMember(userId);
  if (user.status !== "active") throw badRequest("USER_NOT_ACTIVE");

  const tempPassword = chosen ?? generateTempPassword();
  const hash = await hashPassword(tempPassword);
  const expiresAt = new Date(
    Date.now() + config.security.tempPasswordHours * 3_600_000,
  );

  await transaction(async (db) => {
    await db.query(
      `UPDATE users
          SET password_hash = $2,
              must_change_password = TRUE,
              temp_password_expires_at = $3,
              token_version = token_version + 1,
              failed_login_count = 0,
              locked_until = NULL
        WHERE id = $1`,
      [userId, hash, expiresAt],
    );
    await revokeAllRefreshTokens(db, userId);
  });
  closeUserSockets(userId);
  await audit("user.temp_password_issued", ownerId, userId);
  return { tempPassword, expiresAt };
}
