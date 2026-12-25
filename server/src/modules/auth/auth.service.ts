import { config } from "../../config";
import { pool, queryOne, transaction } from "../../db/pool";
import { audit } from "../../lib/audit";
import {
  HttpError,
  badRequest,
  conflict,
  forbidden,
  unauthorized,
} from "../../lib/http-error";
import { getDummyHash, hashPassword, verifyPassword } from "../../lib/password";
import {
  issueRefreshToken,
  revokeAllRefreshTokens,
  revokeFamily,
  sha256,
  signAccessToken,
} from "../../lib/tokens";
import { ClientInfo } from "../../lib/client-info";
import { closeUserSockets } from "../chat/chat.realtime";
import { createSession, refreshSession } from "../sessions/sessions.service";
import { UserRow, toSelfDto } from "../users/user.model";
import { notifyNewLogin } from "../push/push.service";

export interface NewAccount {
  /** What friends search for, and what the user signs in with. */
  username: string;
  firstName: string;
  lastName?: string;
  password: string;
}

/** «إنشاء حساب»: active and signed in at once (the owner can suspend later). */
export async function register(a: NewAccount, info: ClientInfo = {}) {
  const passwordHash = await hashPassword(a.password);
  const lastName = a.lastName?.trim() || null;
  try {
    const user = await queryOne<UserRow>(
      `INSERT INTO users (username, first_name, last_name, display_name, password_hash, role, status, approved_at)
       VALUES ($1, $2, $3, $4, $5, 'member', 'active', now()) RETURNING *`,
      [
        a.username,
        a.firstName,
        lastName,
        `${a.firstName} ${lastName ?? ""}`.trim(),
        passwordHash,
      ],
    );
    return { status: "active" as const, ...(await issueSession(user!, info)) };
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw conflict("USERNAME_TAKEN");
    }
    throw err;
  }
}

async function issueSession(user: UserRow, info: ClientInfo) {
  // One session per login; the refresh-token family id is the session id.
  const sid = await createSession(user.id, info);
  const refreshToken = await issueRefreshToken(
    pool,
    user.id,
    sid,
    info.deviceName,
  );
  return {
    accessToken: signAccessToken({
      sub: user.id,
      role: user.role,
      ver: user.token_version,
      sid,
    }),
    refreshToken,
    user: toSelfDto(user),
  };
}

/** Counted by the database, so guesses sent all at once are all counted. */
function countFailure(userId: string) {
  return pool.query(
    `UPDATE users
        SET locked_until = CASE WHEN failed_login_count + 1 >= $2::int
                                THEN now() + make_interval(mins => $3::int) ELSE locked_until END,
            failed_login_count = CASE WHEN failed_login_count + 1 >= $2::int THEN 0 ELSE failed_login_count + 1 END
      WHERE id = $1`,
    [userId, config.security.maxFailedLogins, config.security.lockMinutes],
  );
}

/** Sign in with the private login name (older apps call the field "username"). */
export async function login(
  username: string,
  password: string,
  info: ClientInfo = {},
  secondPassword?: string,
) {
  const user = await queryOne<UserRow>(
    "SELECT * FROM users WHERE username = $1",
    [username],
  );

  if (!user) {
    // Spend the same time as a real check so attackers can't detect valid usernames.
    await verifyPassword(await getDummyHash(), password);
    throw unauthorized("INVALID_CREDENTIALS");
  }

  if (user.locked_until && user.locked_until > new Date()) {
    throw new HttpError(423, "ACCOUNT_LOCKED");
  }

  const ok = await verifyPassword(user.password_hash, password);
  if (!ok) {
    await countFailure(user.id);
    throw unauthorized("INVALID_CREDENTIALS");
  }

  // Correct password from here on — it's safe to reveal the account state.
  if (user.status === "pending") throw forbidden("ACCOUNT_PENDING");
  if (user.status === "rejected") throw forbidden("ACCOUNT_REJECTED");
  if (user.status === "suspended") throw forbidden("ACCOUNT_SUSPENDED");

  if (
    user.must_change_password &&
    user.temp_password_expires_at &&
    user.temp_password_expires_at < new Date()
  ) {
    throw forbidden("TEMP_PASSWORD_EXPIRED");
  }

  // «التحقق بخطوتين»: every new sign-in also needs the second password.
  if (user.second_password_hash) {
    const hint = user.second_password_hint
      ? { hint: user.second_password_hint }
      : {};
    if (!secondPassword)
      throw new HttpError(401, "TWO_STEP_REQUIRED", undefined, hint);
    if (!(await verifyPassword(user.second_password_hash, secondPassword))) {
      await countFailure(user.id);
      throw new HttpError(401, "WRONG_SECOND_PASSWORD", undefined, hint);
    }
  }

  await pool.query(
    "UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1",
    [user.id],
  );
  const session = await issueSession(user, info);
  // «تسجيل دخول جديد»: the account's other devices are told.
  void notifyNewLogin(user.id, info).catch(() => undefined);
  return session;
}

export async function refresh(rawToken: string, info: ClientInfo = {}) {
  const row = await queryOne<{
    id: string;
    user_id: string;
    family_id: string;
    device_name: string | null;
    expires_at: Date;
    revoked_at: Date | null;
  }>("SELECT * FROM refresh_tokens WHERE token_hash = $1", [sha256(rawToken)]);

  if (!row) throw unauthorized("TOKEN_INVALID");

  if (row.revoked_at) {
    // A rotated token was used again: someone copied it. Kill that whole session.
    await revokeFamily(row.family_id);
    await audit("auth.refresh_token_reuse", row.user_id, row.user_id);
    throw unauthorized("TOKEN_REUSED");
  }
  if (row.expires_at < new Date()) throw unauthorized("TOKEN_EXPIRED");

  return transaction(async (db) => {
    const user = (
      await db.query<UserRow>("SELECT * FROM users WHERE id = $1", [
        row.user_id,
      ])
    ).rows[0];
    if (!user || user.status !== "active") throw unauthorized("TOKEN_INVALID");

    // Rotate: revoke this token and hand out a new one in the same family.
    const revoked = await db.query(
      "UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL",
      [row.id],
    );
    if (revoked.rowCount === 0) throw unauthorized("TOKEN_REUSED"); // lost a race with another refresh

    const refreshToken = await issueRefreshToken(
      db,
      user.id,
      row.family_id,
      row.device_name ?? undefined,
    );
    await refreshSession(row.family_id, info);
    return {
      accessToken: signAccessToken({
        sub: user.id,
        role: user.role,
        ver: user.token_version,
        sid: row.family_id,
      }),
      refreshToken,
      user: toSelfDto(user),
    };
  });
}

export async function logout(rawToken: string) {
  const row = await queryOne<{ family_id: string }>(
    "SELECT family_id FROM refresh_tokens WHERE token_hash = $1",
    [sha256(rawToken)],
  );
  if (row) await revokeFamily(row.family_id);
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  info: ClientInfo = {},
  sessionId?: string,
) {
  const user = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [
    userId,
  ]);
  if (!user) throw unauthorized();
  if (!(await verifyPassword(user.password_hash, currentPassword))) {
    throw unauthorized("INVALID_CREDENTIALS");
  }
  if (currentPassword === newPassword)
    throw new HttpError(400, "PASSWORD_UNCHANGED");

  const newHash = await hashPassword(newPassword);
  const updated = await transaction(async (db) => {
    const res = await db.query<UserRow>(
      `UPDATE users
          SET password_hash = $2,
              must_change_password = FALSE,
              temp_password_expires_at = NULL,
              token_version = token_version + 1
        WHERE id = $1
        RETURNING *`,
      [userId, newHash],
    );
    // Sign out every other device.
    await revokeAllRefreshTokens(db, userId);
    return res.rows[0]!;
  });
  closeUserSockets(userId, sessionId);
  await audit("user.password_changed", userId, userId);
  return issueSession(updated, info);
}

export async function getSelf(userId: string) {
  const user = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [
    userId,
  ]);
  if (!user) throw unauthorized();
  return toSelfDto(user);
}
