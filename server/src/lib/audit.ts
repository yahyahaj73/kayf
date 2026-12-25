import { pool } from "../db/pool";

export type AuditAction =
  | "user.approved"
  | "user.rejected"
  | "user.suspended"
  | "user.unsuspended"
  | "user.deleted"
  | "user.temp_password_issued"
  | "user.password_changed"
  | "user.username_changed"
  | "user.account_deleted"
  | "user.login_name_changed"
  | "server.backup"
  | "auth.refresh_token_reuse";

export async function audit(
  action: AuditAction,
  actorId: string | null,
  targetId: string | null,
) {
  await pool.query(
    "INSERT INTO audit_log (actor_id, target_id, action) VALUES ($1, $2, $3)",
    [actorId, targetId, action],
  );
}
