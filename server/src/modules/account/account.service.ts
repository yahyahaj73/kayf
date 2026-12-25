import { query, queryOne, transaction } from "../../db/pool";
import { audit } from "../../lib/audit";
import { badRequest, conflict, unauthorized } from "../../lib/http-error";
import { verifyPassword } from "../../lib/password";
import { UserRow, toSelfDto } from "../users/user.model";

/** «الحساب»: names, bio, the username (also the sign-in name) and «حذف حسابي». */

const fullName = (first: string, last: string) => `${first} ${last}`.trim();

async function me(userId: string) {
  const u = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [
    userId,
  ]);
  if (!u) throw unauthorized();
  return u;
}

export async function updateProfile(
  userId: string,
  p: { firstName: string; lastName: string; bio: string },
) {
  const rows = await query<UserRow>(
    `UPDATE users SET first_name = $2, last_name = NULLIF($3, ''), bio = NULLIF($4, ''), display_name = $5
      WHERE id = $1 RETURNING *`,
    [userId, p.firstName, p.lastName, p.bio, fullName(p.firstName, p.lastName)],
  );
  return toSelfDto(rows[0]!);
}

/** "available" | "taken" | "mine" — checked live while typing. */
export async function usernameStatus(userId: string, username: string) {
  const row = await queryOne<{ id: string }>(
    "SELECT id FROM users WHERE username = $1",
    [username],
  );
  if (!row) return "available" as const;
  return row.id === userId ? ("mine" as const) : ("taken" as const);
}

/** «نسيت رمز المحادثات؟»: proves it is the account's owner. */
export async function isMyPassword(userId: string, password: string) {
  return verifyPassword((await me(userId)).password_hash, password);
}

export async function changeUsername(userId: string, username: string) {
  // The username is also what the user signs in with from now on.
  try {
    const rows = await query<UserRow>(
      "UPDATE users SET username = $2 WHERE id = $1 RETURNING *",
      [userId, username],
    );
    await audit("user.username_changed", userId, userId);
    return toSelfDto(rows[0]!);
  } catch (err) {
    if ((err as { code?: string }).code === "23505")
      throw conflict("USERNAME_TAKEN");
    throw err;
  }
}

/** A new private login name (needs the password). */

/**
 * «حذف حسابي»: immediate and final, after the password. Everything tied to the
 * account goes (sessions, keys, mailbox, files, push, requests, names…) by
 * cascade; a tombstone keeps the display name for the people who were friends.
 * The owner can't delete his own account. Returns the former friends' ids.
 */
export async function deleteAccount(userId: string, password: string) {
  const u = await me(userId);
  if (!(await verifyPassword(u.password_hash, password)))
    throw unauthorized("INVALID_CREDENTIALS");
  if (u.role === "owner") throw badRequest("OWNER_CANNOT_DELETE");
  const friends = await transaction(async (db) => {
    const res = await db.query<{ id: string }>(
      `SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS id
         FROM friendships WHERE user_a = $1 OR user_b = $1`,
      [userId],
    );
    const ids = res.rows.map((r) => r.id);
    await db.query(
      `INSERT INTO deleted_accounts (id, display_name, friend_ids) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO NOTHING`,
      [userId, u.display_name, ids],
    );
    // Cloud chats: friends keep the old chat (and the files in it); every other
    // chat, and my stories / memories / unsent files, go now.
    await db.query(
      `DELETE FROM messages WHERE (user_a = $1 AND NOT (user_b = ANY ($2::uuid[])))
                               OR (user_b = $1 AND NOT (user_a = ANY ($2::uuid[])))`,
      [userId, ids],
    );
    await db.query(
      `DELETE FROM cloud_files f WHERE f.owner_id = $1 AND (
          f.id IN (SELECT file_id FROM stories WHERE owner_id = $1 AND file_id IS NOT NULL)
          OR f.id IN (SELECT file_id FROM memories WHERE user_id = $1 AND file_id IS NOT NULL)
          OR NOT EXISTS (SELECT 1 FROM cloud_file_access a WHERE a.file_id = f.id AND a.user_id <> $1))`,
      [userId],
    );
    await db.query("DELETE FROM users WHERE id = $1", [userId]);
    return ids;
  });
  await audit("user.account_deleted", null, null);
  return friends;
}
